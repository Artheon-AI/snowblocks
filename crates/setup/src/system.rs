//! What the steps need from a system.
use std::os::unix::fs::MetadataExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{fs, io};

use serde::Deserialize;
use snowblocks_release::Version;

use crate::Problem;

/// The three programs that run. Each does it as an account of its own, if the system has such.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Who {
    /// PostgreSQL.
    Database,
    /// Snowblocks itself.
    Server,
    /// Caddy.
    Web,
}

impl Who {
    /// In the order in which they start. Each needs the ones before it.
    pub(crate) const ALL: [Self; 3] = [Self::Database, Self::Server, Self::Web];

    /// What a person types and a program reads.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Database => "database",
            Self::Server => "snowblocks",
            Self::Web => "web",
        }
    }
}

/// How one of them is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Runs,
    /// Not yet, and nobody has to do anything.
    Starts,
    /// Nothing tries to start it.
    Stopped,
    /// The system starts it again and again, and it ends each time.
    Fails,
    /// The system does not know it.
    Missing,
}

/// What a machine is used for, as far as it can tell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// It has a battery, so it goes away and sleeps.
    Laptop,
    /// It stays where it is, such as a Mac mini at home.
    Desktop,
    /// Somebody rents it, or it stands with others.
    Server,
}

/// A program that runs all the time and starts with the machine.
#[derive(Debug, Clone)]
pub struct Service {
    pub who: Who,
    pub program: PathBuf,
    pub arguments: Vec<String>,
    pub environment: Vec<(&'static str, String)>,
    /// Settings that it reads only when it starts.
    pub reads: Vec<PathBuf>,
}

/// The service that updates. It has all rights, because it replaces programs, and nobody can tell
/// it anything but to look for a newer version. The server may do that too.
#[derive(Debug, Clone)]
pub struct Updater {
    pub program: PathBuf,
    pub arguments: Vec<String>,
    pub environment: Vec<(&'static str, String)>,
    /// It starts whenever there is something in one of these.
    pub requests: [PathBuf; 2],
}

/// Where everything is.
#[derive(Debug, Clone)]
pub struct Layout {
    /// The programs of each version, which only an administrator changes.
    pub programs: PathBuf,
    pub data: PathBuf,
    /// Holds no secrets, so that everybody can see how the server is set up.
    pub settings: PathBuf,
    /// Where PostgreSQL has its socket.
    pub socket: PathBuf,
    /// The folder around all of these, if they have one that is only ours.
    pub whole: Option<PathBuf>,
}

/// What a package of the server says about itself, as far as it matters here.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Installed {
    pub(crate) version: Version,
    pub(crate) postgres: String,
}

impl Installed {
    /// The major version of its PostgreSQL, such as 17. Another one cannot read the same database.
    pub(crate) fn major(&self) -> &str {
        self.postgres.split('.').next().unwrap_or_default()
    }
}

impl Layout {
    pub fn versions(&self) -> PathBuf {
        self.programs.join("versions")
    }

    /// A link to the version that runs. Services use only paths through it.
    pub fn current(&self) -> PathBuf {
        self.programs.join("current")
    }

    /// A program of the version that runs, such as `bin/snowblocks`.
    pub fn program(&self, name: &str) -> PathBuf {
        self.current().join(name)
    }

    /// A link to the version that looks after this server. It is the one that runs, until an
    /// update is over: the version before leads the update, because the new one may not work.
    pub fn keeper(&self) -> PathBuf {
        self.programs.join("updater")
    }

    /// The command line of that version, and which one it is.
    pub fn looks_after(&self) -> (PathBuf, Option<Version>) {
        let program = "bin/snowblocks";
        match installed(&self.keeper()) {
            Some(keeper) => (self.keeper().join(program), Some(keeper.version)),
            None => (self.program(program), self.version()),
        }
    }

    pub fn database(&self) -> PathBuf {
        self.data.join("postgres")
    }

    pub fn files(&self) -> PathBuf {
        self.data.join("files")
    }

    /// Where the server and an administrator ask for an update. The first one belongs to the
    /// server, so whatever is in there says no more than that somebody asked.
    pub fn requests(&self) -> [PathBuf; 2] {
        [&self.data, &self.settings].map(|folder| folder.join("requests"))
    }

    /// The certificates, which should outlive everything but the data.
    pub fn web(&self) -> PathBuf {
        self.data.join("web")
    }

    pub fn setting(&self, name: &str) -> PathBuf {
        self.settings.join(name)
    }

    /// What was decided. While it is there, this machine has a server of ours.
    pub fn record(&self) -> PathBuf {
        self.setting("setup.json")
    }

    /// The version that runs here, if there is one.
    pub fn version(&self) -> Option<Version> {
        self.installed().map(|installed| installed.version)
    }

    pub(crate) fn installed(&self) -> Option<Installed> {
        installed(&self.current())
    }

    /// Whether every program is where the services look for it.
    pub(crate) fn has_programs(&self) -> bool {
        self.installed().is_some()
            && [
                SERVER,
                "bin/snowblocks",
                "web/index.html",
                "postgres/bin/postgres",
                "caddy/caddy",
            ]
            .iter()
            .all(|name| self.program(name).is_file())
    }
}

/// What the package in this folder says about itself.
pub(crate) fn installed(folder: &Path) -> Option<Installed> {
    let text = fs::read_to_string(folder.join("release.json")).ok()?;
    serde_json::from_str(&text).ok()
}

pub(crate) const SERVER: &str = "bin/snowblocks-server";

/// What differs between systems.
pub trait System {
    fn layout(&self) -> &Layout;

    fn kind(&self) -> Kind;

    /// Whether only an administrator can change what is ours here. Not if all of it belongs to the
    /// person who runs this.
    fn needs_administrator(&self) -> bool {
        true
    }

    /// Whether a server can run here at all, whatever it needs. Changes nothing.
    ///
    /// # Errors
    /// Says what is missing or in the way.
    fn check(&self) -> Result<(), Problem>;

    /// Whether the system is new enough for the programs. Changes nothing.
    ///
    /// # Errors
    /// Says how old it is.
    fn check_age(&self, needs: &snowblocks_release::Needs) -> Result<(), Problem>;

    /// Whether something listens at this port, and its name if this program may know it.
    fn holds_port(&self, port: u16) -> Option<Option<String>>;

    /// The account that it runs as.
    fn account(&self, who: Who) -> String;

    /// Make the accounts, and give each its folder in the data. Whoever did this before may have
    /// been stopped at any moment, also in the middle of one account.
    ///
    /// # Errors
    /// Says what the system refused.
    fn prepare(&self) -> Result<(), Problem>;

    /// A command that runs as this account.
    fn run_as(&self, who: Who, program: &Path) -> Command;

    /// Give a folder and all in it to this account, and nobody else.
    ///
    /// # Errors
    /// Says what the system refused.
    fn hand_over(&self, folder: &Path, who: Who) -> io::Result<()>;

    /// A command that copies everything in a folder into another one, as the account of the
    /// database. It takes no time and no space where the disk can share what both have.
    fn copy(&self, from: &Path, to: &Path) -> Command;

    /// Let this look for requests from now on, with the machine and once a day. With `within` it
    /// is this very program that goes on, and what changed holds from its next start.
    ///
    /// # Errors
    /// Says what the system refused.
    fn let_update(&self, updater: &Updater, within: bool) -> Result<(), Problem>;

    /// End the service that updates and forget it. There may be none.
    ///
    /// # Errors
    /// Says what the system refused.
    fn end_updates(&self) -> Result<(), Problem>;

    /// Make this service what it should be, and start it with the machine from now on. It runs
    /// afterwards. One that ran as it should goes on, unless `anew` says that something it reads
    /// is another, or it runs since before that was written.
    ///
    /// # Errors
    /// Says what the system refused.
    fn serve(&self, service: &Service, anew: bool) -> Result<(), Problem>;

    /// End this service and forget it. There may be none.
    ///
    /// # Errors
    /// Says what the system refused.
    fn end(&self, who: Who) -> Result<(), Problem>;

    fn state(&self, who: Who) -> State;

    fn runs(&self, who: Who) -> bool {
        self.state(who) == State::Runs
    }

    /// Start a service that is there. One that runs goes on, unless it should start `anew`.
    ///
    /// # Errors
    /// Says what the system refused. It says nothing about one that ends right afterwards.
    fn start(&self, who: Who, anew: bool) -> Result<(), Problem>;

    /// Stop it until somebody starts it, or the machine does. It may be stopped already.
    ///
    /// # Errors
    /// Says what the system refused.
    fn stop(&self, who: Who) -> Result<(), Problem>;

    /// Whether it starts with the machine.
    fn starts_by_itself(&self, who: Who) -> bool;

    /// Let it start with the machine from now on, or not. It runs or rests as before.
    ///
    /// # Errors
    /// Says what the system refused.
    fn let_start(&self, who: Who, by_itself: bool) -> Result<(), Problem>;

    /// A command that prints the last lines of what the service says, as text with the time in
    /// each. With `follow` it goes on until somebody ends it.
    fn log(&self, who: Who, lines: u32, follow: bool) -> Command;

    /// Undo `prepare`: remove the accounts, and leave what is still in the data to the
    /// administrator alone. The services have ended before. Files that somebody else put beside
    /// ours stay as they are.
    ///
    /// # Errors
    /// Says what the system refused.
    fn forget(&self) -> Result<(), Problem>;

    /// The command line of Tailscale, if it is installed.
    fn tailscale(&self) -> Option<PathBuf>;

    /// Whether Tailscale is an app here, which starts only once somebody logs in.
    fn tailscale_is_an_app(&self) -> bool {
        false
    }

    /// What people wrote about our services in places of the system, which stays when the services
    /// go.
    fn additions(&self) -> Vec<PathBuf>;
}

/// Whether something was there. It is no failure if not.
pub(crate) fn gone(removed: io::Result<()>) -> io::Result<bool> {
    match removed {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

/// Give a folder and all in it to this user and group, unless they have it. `chown` is
/// the program of this system.
pub(crate) fn give(
    chown: impl Fn() -> Command,
    folder: &Path,
    (user, group): (u32, u32),
) -> io::Result<()> {
    let found = fs::metadata(folder)?;
    if (found.uid(), found.gid()) == (user, group) {
        return Ok(());
    }
    let change = |mut chown: Command| {
        let output = chown.output()?;
        if output.status.success() {
            return Ok(());
        }
        Err(io::Error::other(String::from_utf8_lossy(&output.stderr)))
    };
    let owner = format!("{user}:{group}");
    // It does not go into a link, and somebody may have moved the data and left one here.
    let folder = folder.canonicalize()?;
    let within = fs::read_dir(&folder)?.map(|entry| entry.map(|entry| entry.path()));
    let within = within.collect::<io::Result<Vec<_>>>()?;
    if !within.is_empty() {
        let mut chown = chown();
        // The two dashes come first, because a Mac takes them for a file after the owner.
        chown.args(["-R", "-h", "--", &owner]).args(within);
        change(chown)?;
    }
    // Last, and only if all in it worked. Whoever has the folder says that nothing is left to do.
    let mut chown = chown();
    chown.args(["-h", "--", &owner]).arg(folder);
    change(chown)
}

/// The numbers of a version, such as 2.36.
pub(crate) fn parts(version: &str) -> Vec<u32> {
    let numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
    numbers.collect()
}

/// Waits for a program and ends as it did, also if a signal reaches both.
const SAYS_HOW_IT_ENDED: &str = r#"trap : HUP INT TERM; "$0" "$@"; exit $?"#;

/// This program as somebody else, for an administrator. It gets all groups of their account and what
/// is set in its environment. sudo would decide by its own settings what of that stays.
pub(crate) fn as_account(name: &str, program: &Path) -> Command {
    let mut command;
    if cfg!(target_os = "macos") {
        command = Command::new("/usr/bin/su");
        // `-m` takes the shell of whoever asks, because the accounts of services have none.
        command.env("SHELL", "/bin/sh");
        // su itself ends well when a signal ends what it started, such as a copy that is cut
        // short. So the shell stays and says it.
        command.args(["-m", name, "-c", SAYS_HOW_IT_ENDED]);
    } else {
        command = Command::new("runuser");
        command.args(["-u", name, "--"]);
    }
    command.arg(program);
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    /// su says that all is well if a signal ended the shell, so the shell has to outlive it.
    #[test]
    fn a_program_that_a_signal_ended_did_not_work() {
        let ends = |script: &str| {
            let mut command = Command::new("/bin/sh");
            command.args(["-c", SAYS_HOW_IT_ENDED, "/bin/sh", "-c", script]);
            command.status().unwrap().code()
        };
        assert_eq!(ends("exit 0"), Some(0));
        assert_eq!(ends("exit 3"), Some(3));
        assert_eq!(ends("kill -KILL $$"), Some(128 + 9));
        assert_eq!(ends("kill -TERM $PPID $$"), Some(128 + 15));
    }

    /// A person moved the data to a larger disk and left a link at its place.
    #[test]
    fn what_a_link_leads_to_changes_hands_too() {
        use std::os::unix::fs::{MetadataExt, symlink};
        let place = std::env::temp_dir().join(format!("snowblocks-give-{}", std::process::id()));
        let moved = place.join("moved");
        fs::create_dir_all(&moved).unwrap();
        fs::write(moved.join("data"), "").unwrap();
        let link = place.join("link");
        symlink(&moved, &link).unwrap();
        let before = fs::metadata(&moved).unwrap();
        // The only other owner that somebody who is no administrator can give something to.
        let groups = rustix::process::getgroups().unwrap();
        let mut groups = groups.into_iter().map(rustix::fs::Gid::as_raw);
        if let Some(other) = groups.find(|group| *group != before.gid()) {
            give(|| Command::new("chown"), &link, (before.uid(), other)).unwrap();
            let gid = |path: &Path| fs::metadata(path).unwrap().gid();
            assert_eq!([gid(&moved), gid(&moved.join("data"))], [other, other]);
        }
        fs::remove_dir_all(&place).unwrap();
    }

    /// A file that is locked against changes, or on a disk that somebody else mounted there.
    #[test]
    fn a_folder_changes_hands_only_with_all_in_it() {
        let place = std::env::temp_dir().join(format!("snowblocks-part-{}", std::process::id()));
        fs::create_dir_all(place.join("base")).unwrap();
        let before = fs::metadata(&place).unwrap();
        let groups = rustix::process::getgroups().unwrap();
        let mut groups = groups.into_iter().map(rustix::fs::Gid::as_raw);
        if let Some(other) = groups.find(|group| *group != before.gid()) {
            // Like the real one, it goes on after what it could not change, and says so at the end.
            let chown = || {
                let mut chown = Command::new("sh");
                chown.args(["-c", "chown \"$@\"; exit 1", "chown"]);
                chown
            };
            assert!(give(chown, &place, (before.uid(), other)).is_err());
            // Whoever repeats setup tries the rest again.
            assert_eq!(fs::metadata(&place).unwrap().gid(), before.gid());
            give(|| Command::new("chown"), &place, (before.uid(), other)).unwrap();
            assert_eq!(fs::metadata(&place).unwrap().gid(), other);
        }
        fs::remove_dir_all(&place).unwrap();
    }

    #[test]
    fn versions_are_numbers() {
        assert!(parts("2.36") > parts("2.9"));
        assert!(parts("2.36") >= parts("2.36"));
        assert!(parts("2.35") < parts("2.36"));
    }
}
