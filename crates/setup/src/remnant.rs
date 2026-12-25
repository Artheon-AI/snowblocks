//! What a power cut leaves behind for the database of one person.
//!
//! PostgreSQL writes its number into two files while it runs, and does not start while a program
//! with that number runs that it could end. After a power cut the number can be that of anything
//! the same person has open since. An account of its own has no other programs, so this is only
//! for a server that belongs to a person.
//!
//! Two servers must never have one database. So this takes nothing away. It writes the number of
//! the program that starts now into such a file, which PostgreSQL takes for one that is left over.
//! It then still looks for itself whether anything uses the memory of the server before.
use std::io;
use std::os::unix::fs::MetadataExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::thread::sleep;
use std::time::Duration;
use std::{env, fs};

use rustix::fs::{FlockOperation, flock};
use rustix::io::{FdFlags, fcntl_setfd};
use rustix::process::{Pid, test_kill_process};

use crate::launchd::tool;
use crate::mac::SOCKET;

/// The word with which launchd starts it. It is for no person, so no help names it.
const WORD: &str = "start-own-database";

/// How launchd starts the database: this program first, which becomes PostgreSQL.
pub(crate) fn command(ours: &Path, data: &Path, socket: &Path, postgres: &[String]) -> Vec<String> {
    let [ours, data, socket] = [ours, data, socket].map(|path| path.display().to_string());
    [&[ours, WORD.to_owned(), data, socket], postgres].concat()
}

/// Become PostgreSQL, if this is how launchd starts it. None if somebody typed another command.
pub fn started_by_launchd() -> Option<ExitCode> {
    let mut words = env::args_os().skip(1);
    if words.next()? != WORD {
        return None;
    }
    let (data, socket) = (PathBuf::from(words.next()?), PathBuf::from(words.next()?));
    let program = words.next()?;
    // PostgreSQL decides itself about whatever this cannot tell.
    let holds = settle(&data, &socket);
    let error = Command::new(program).args(words).exec();
    drop(holds);
    // Launchd writes it into the log of the database.
    let _ = io::Write::write_all(
        &mut io::stderr(),
        format!("PostgreSQL does not start: {error}\n").as_bytes(),
    );
    Some(ExitCode::FAILURE)
}

/// Mark both files as left over, if they are. What comes back holds the database for whoever
/// starts next in this process, and for everything that it starts.
fn settle(data: &Path, socket: &Path) -> Option<fs::File> {
    let folder = fs::File::open(data).ok()?;
    // Every server that this started holds it, and so does each of its processes until it ends.
    flock(&folder, FlockOperation::NonBlockingLockExclusive).ok()?;
    fcntl_setfd(&folder, FdFlags::empty()).ok()?;
    let files = [
        data.join("postmaster.pid"),
        socket.join(format!("{SOCKET}.lock")),
    ];
    let found = files.map(|file| read(&file).map(|text| (file, text)));
    let found: Vec<_> = found.into_iter().flatten().collect();
    let has_server = found.iter().any(|(_, text)| {
        named(text).is_some_and(|pid| is_alive(pid) && !works_elsewhere(pid, data))
    });
    if !has_server {
        for (file, text) in &found {
            // The rest stays, because it says which memory the server before had.
            let rest = text.split_once('\n').map_or("", |(_, rest)| rest);
            let _ = fs::write(file, format!("{}\n{rest}", std::process::id()));
        }
    }
    Some(folder)
}

/// What one of the files says. A server that starts right now fills it a moment after it made it.
fn read(file: &Path) -> Option<String> {
    let text = || fs::read(file).map(|text| String::from_utf8_lossy(&text).into_owned());
    let before = text().ok()?;
    if named(&before).is_some() {
        return Some(before);
    }
    sleep(Duration::from_secs(1));
    text().ok()
}

/// The program that wrote it.
fn named(text: &str) -> Option<Pid> {
    Pid::from_raw(text.lines().next()?.trim().parse().ok()?)
}

/// Whether PostgreSQL would take it for a server that runs.
fn is_alive(pid: Pid) -> bool {
    test_kill_process(pid).is_ok()
}

/// Whether this program is certainly no server of this database. Each of them works in its folder.
fn works_elsewhere(pid: Pid, data: &Path) -> bool {
    let pid = pid.as_raw_nonzero().to_string();
    let mut asks = tool("lsof");
    asks.args(["-a", "-d", "cwd", "-p", &pid, "-FDi"]);
    let said = asks.output().map_or_default(|output| output.stdout);
    let said = String::from_utf8_lossy(&said);
    let number = |mark| said.lines().find_map(|line| line.strip_prefix(mark));
    let device = number('D').and_then(|text| {
        let text = text.strip_prefix("0x")?;
        u64::from_str_radix(text, 16).ok()
    });
    let file = number('i').and_then(|text| text.parse::<u64>().ok());
    let (Some(device), Some(file), Ok(ours)) = (device, file, fs::metadata(data)) else {
        return false;
    };
    (device, file) != (ours.dev(), ours.ino())
}

#[cfg(test)]
#[cfg(target_os = "macos")]
mod tests {
    use std::process::Child;

    use super::*;

    /// A database with the two files, and a program that has the number in them.
    struct Case {
        top: PathBuf,
        program: Child,
    }

    impl Case {
        fn new(name: &str, works_in: &str) -> Self {
            let name = format!("snowblocks-remnant-{name}-{}", std::process::id());
            let top = env::temp_dir().join(name);
            fs::create_dir_all(top.join("data")).unwrap();
            fs::create_dir(top.join("run")).unwrap();
            let mut sleeps = Command::new("/bin/sleep");
            let program = sleeps.arg("60").current_dir(top.join(works_in)).spawn();
            let program = program.unwrap();
            let case = Self { top, program };
            for file in case.files() {
                fs::write(file, format!("{}\n/data\n9 9\n", case.program.id())).unwrap();
            }
            case
        }

        fn files(&self) -> [PathBuf; 2] {
            ["data/postmaster.pid", "run/.s.PGSQL.5432.lock"].map(|name| self.top.join(name))
        }

        fn settle(&self) -> Option<fs::File> {
            settle(&self.top.join("data"), &self.top.join("run"))
        }

        fn says(&self) -> [String; 2] {
            self.files().map(|file| fs::read_to_string(file).unwrap())
        }
    }

    impl Drop for Case {
        fn drop(&mut self) {
            let _ = self.program.kill();
            let _ = self.program.wait();
            let _ = fs::remove_dir_all(&self.top);
        }
    }

    fn by(pid: u32) -> [String; 2] {
        [(); 2].map(|()| format!("{pid}\n/data\n9 9\n"))
    }

    #[test]
    fn a_number_that_another_program_has_now_counts_as_left_over() {
        let case = Case::new("other", "run");
        let _holds = case.settle().unwrap();
        assert_eq!(case.says(), by(std::process::id()));
    }

    #[test]
    fn a_server_of_this_database_keeps_its_files() {
        let case = Case::new("server", "data");
        let _holds = case.settle();
        assert_eq!(case.says(), by(case.program.id()));
    }

    /// One of the files alone is enough.
    #[test]
    fn a_server_with_one_of_the_files_keeps_both() {
        let case = Case::new("half", "data");
        let [first, _] = case.files();
        fs::write(&first, "").unwrap();
        let _holds = case.settle();
        assert_eq!(
            case.says(),
            [String::new(), by(case.program.id())[1].clone()]
        );
    }

    #[test]
    fn nothing_changes_while_a_server_of_ours_has_the_database() {
        let case = Case::new("held", "run");
        let holds = case.settle();
        assert!(holds.is_some());
        for (file, text) in case.files().iter().zip(by(case.program.id())) {
            fs::write(file, text).unwrap();
        }
        assert!(case.settle().is_none());
        assert_eq!(case.says(), by(case.program.id()));
    }

    #[test]
    fn an_empty_file_counts_as_left_over() {
        let case = Case::new("empty", "run");
        for file in case.files() {
            fs::write(file, "").unwrap();
        }
        let _holds = case.settle();
        let ours = format!("{}\n", std::process::id());
        assert_eq!(case.says(), [ours.clone(), ours]);
    }
}
