//! `update`: replaces this program with the newest version, if the script installed it. Homebrew
//! updates what it installed itself, because it would undo what somebody else changes. It also
//! says once a day that there is a newer version, and only to a person.
use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fs::{self, File, TryLockError};
use std::io::{self, IsTerminal, Read, Write};
use std::os::unix::fs::{MetadataExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command as Process, Stdio};
use std::time::{Duration, SystemTime};

use clap::{Arg, ArgAction, ArgMatches, Command};
use rustix::fs::{Access, access};
use serde_json::{Value, json};
use snowblocks_release::{ADDRESS, Part, Refusal, Release, Releases, Version};

use crate::app::{Call, quoted};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::store::{self, Store};
use crate::text::Text;
use crate::{api, server, setup};

pub(crate) const NAME: &str = "update";
/// What the old program runs of the new one, so that macOS does not ask for the sessions. Programs
/// of other versions say it too, so it has to keep its name and its meaning.
const TAKE_OVER: &str = "take-over";

const BREW: &str = "brew upgrade snowblocks";
/// In the folder of the versions, for one update at a time.
const TURN: &str = ".turn";
/// In the folder of the settings: when this program last asked for a newer version.
const ASKED: &str = "updates.json";
const A_DAY: u64 = 24 * 60 * 60;
/// The answer to the command is there already, so nobody waits longer for this.
const PATIENCE: Duration = Duration::from_secs(2);
/// Whoever sets one of these is no person, also in a terminal.
const PROGRAMS: [&str; 9] = [
    "AI_AGENT",
    "AGENT",
    "CLAUDECODE",
    "CODEX_SANDBOX",
    "CODEX_THREAD_ID",
    "CURSOR_AGENT",
    "GEMINI_CLI",
    "OPENCODE",
    "CI",
];

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Replaces this program with the newest version of it.")
        .after_help(
            "It gets the new one from GitHub, checks that it is ours and starts, and only then \
             puts it in place of this one. If something fails, this one stays. Where you are \
             signed in stays too.\n\n\
             It updates only this program. snowblocks version update updates the instance that you \
             work in, and snowblocks server update a server on this machine. If Homebrew installed \
             the program, brew upgrade snowblocks updates it.\n\n\
             In a terminal, other commands say once a day that there is a newer version, for \
             which they ask GitHub. SNOWBLOCKS_UPDATES=off turns that off.",
        )
        .arg(
            Arg::new(TAKE_OVER)
                .long(TAKE_OVER)
                .hide(true)
                .action(ArgAction::SetTrue),
        )
}

/// How this copy got here, and so who may replace it.
enum Copy {
    /// `scripts/release/install.sh` put it there.
    Script {
        versions: PathBuf,
        link: PathBuf,
    },
    Homebrew,
    /// It belongs to the server on this machine, which updates both together.
    Server,
    Unknown,
}

impl Copy {
    fn this() -> Self {
        let own = std::env::current_exe().and_then(fs::canonicalize);
        own.map_or(Self::Unknown, |own| {
            Self::of(&own, std::env::home_dir().as_deref())
        })
    }

    fn of(own: &Path, home: Option<&Path>) -> Self {
        let mut names: Vec<_> = own.iter().rev().take(5).map(OsStr::to_str).collect();
        names.resize(5, None);
        if let [_, Some("bin"), Some(_), Some("snowblocks"), Some("Cellar")] = names[..] {
            return Self::Homebrew;
        }
        if own.with_file_name("snowblocks-server").exists() && names[3] == Some("versions") {
            return Self::Server;
        }
        let Some(home) = home else {
            return Self::Unknown;
        };
        // The same names as in the script, which looks at the link in the same way.
        let versions = home.join(".local/share/snowblocks/versions");
        let link = home.join(".local/bin/snowblocks");
        let leads = fs::read_link(&link).is_ok_and(|to| to.starts_with(&versions));
        if leads && fs::canonicalize(&link).is_ok_and(|to| to == own) {
            Self::Script { versions, link }
        } else {
            Self::Unknown
        }
    }

    const fn command(&self) -> Option<&'static str> {
        match self {
            Self::Script { .. } => Some("snowblocks update"),
            Self::Homebrew => Some(BREW),
            Self::Server => Some("snowblocks server update"),
            Self::Unknown => None,
        }
    }
}

/// The command that removes this program, if it is known how it got here.
pub(crate) fn removes_it() -> Option<String> {
    let own = std::env::current_exe().and_then(fs::canonicalize).ok()?;
    removes(&own, |name| std::env::var_os(name).map(PathBuf::from))
}

/// By its place alone, because an administrator who removes the server has another home folder.
fn removes(own: &Path, set: impl Fn(&str) -> Option<PathBuf>) -> Option<String> {
    if matches!(Copy::of(own, None), Copy::Homebrew) {
        return Some("brew uninstall snowblocks".to_owned());
    }
    let folder = own.ancestors().nth(3)?;
    if !folder.ends_with(".local/share/snowblocks") || !own.starts_with(folder.join("versions")) {
        return None;
    }
    let home = folder.ancestors().nth(3)?;
    let link = home.join(".local/bin/snowblocks");
    // What someone signed in to. Without any there may be none.
    // The same as in `Store::of_this_user`.
    let own = set("SNOWBLOCKS_CONFIG_DIR").filter(|folder| !folder.as_os_str().is_empty());
    let all = set("XDG_CONFIG_HOME").filter(|folder| folder.is_absolute());
    let settings = match (own, all) {
        // Something else can be in a folder that they named, so only our file goes.
        (Some(own), _) => std::path::absolute(own).ok()?.join(store::FILE),
        (None, Some(all)) => all.join("snowblocks"),
        (None, None) => home.join(".config/snowblocks"),
    };
    let all = [link.as_path(), folder, &settings].map(|one| quoted(&one.display().to_string()));
    Some(format!("rm -rf {}", all.join(" ")))
}

/// Tell whoever needs a newer version how this copy gets it. `then` is what to do afterwards.
pub(crate) fn needed(problem: Problem, then: &str) -> Problem {
    needed_by(problem, &Copy::this(), then)
}

fn needed_by(mut problem: Problem, copy: &Copy, then: &str) -> Problem {
    problem.next = format!("Update the snowblocks program on this machine, then {then}.");
    let command = copy.command().map_or_else(by_script, ToOwned::to_owned);
    problem.with("next_command", command.into())
}

/// Good for every copy, because the script says when another one comes first in the PATH.
fn by_script() -> String {
    format!("curl -fsSL {ADDRESS}/latest/download/install.sh | sh")
}

pub(crate) async fn run(
    program: &dyn Program,
    typed: &ArgMatches,
    call: &Call,
) -> Result<Outcome, Problem> {
    if typed.get_flag(TAKE_OVER) {
        return take_over(&program.store()?);
    }
    let copy = Copy::this();
    let (error, message, next) = match &copy {
        Copy::Script { versions, link } => {
            return replace(program, versions, link, call).await;
        }
        Copy::Homebrew => (
            "from_homebrew",
            "Homebrew installed this program, so Homebrew updates it. Nothing was changed.",
            "Let Homebrew update it.",
        ),
        Copy::Server => (
            "from_server",
            "This program belongs to the Snowblocks on this machine, and both are updated \
             together. Nothing was changed.",
            "Update both.",
        ),
        Copy::Unknown => (
            "unknown_copy",
            "Neither the script nor Homebrew put this program here, so it does not replace \
             itself. Nothing was changed.",
            "Get it in the way in which you got this one, or with the script.",
        ),
    };
    let command = copy.command().map_or_else(by_script, ToOwned::to_owned);
    Err(Problem::new(error, message, next).with("next_command", command.into()))
}

async fn replace(
    program: &dyn Program,
    versions: &Path,
    link: &Path,
    call: &Call,
) -> Result<Outcome, Problem> {
    let running = running()?;
    may_change(versions)?;
    may_change(link.parent().unwrap_or(link))?;
    // Held until the end of this function.
    let _turn = turn(&versions.join(TURN))?;
    let said = |what: &str| {
        if !call.json {
            output::went_on();
            output::going_on(what);
        }
    };
    said("Looking for a newer version");
    let done = async {
        let releases = Releases::known()?;
        let Some(release) = releases.newer(&running).await? else {
            return Ok(None);
        };
        said(&format!("Downloading snowblocks {}", release.version));
        let new = releases.take(&release, Part::Cli, versions, "snowblocks");
        let new = new.await?.join("snowblocks");
        // The only step that anybody can notice. The script does the same.
        let beside = link.with_file_name(".snowblocks.new");
        let _ = fs::remove_file(&beside);
        symlink(&new, &beside)?;
        fs::rename(&beside, link)?;
        Ok(Some((release, new)))
    };
    let done: Result<Option<(Release, PathBuf)>, Refusal> = done.await;
    if !call.json {
        output::went_on();
    }
    let answer = |to: Option<&Version>| {
        json!({
            "updated": to.is_some(),
            "from": running,
            "to": to,
            "version": to.unwrap_or(&running),
        })
    };
    let Some((release, new)) = done.map_err(|why| refused(&why))? else {
        return Ok(Outcome::Done(answer(None)));
    };
    if let Ok(store) = program.store() {
        hand_over(&store, &new);
    }
    remove_others(versions, &release.version);
    Ok(Outcome::Done(answer(Some(&release.version))))
}

fn running() -> Result<Version, Problem> {
    Version::parse(env!("CARGO_PKG_VERSION"))
        .map_err(|error| Problem::new("no_version", error.to_string(), ""))
}

/// Find out before anything is downloaded.
fn may_change(folder: &Path) -> Result<(), Problem> {
    let own =
        fs::metadata(folder).is_ok_and(|found| found.uid() == rustix::process::geteuid().as_raw());
    if own && access(folder, Access::WRITE_OK).is_ok() {
        return Ok(());
    }
    let (why, next) = if own {
        ("cannot be changed", "Make it writable, then run it again.")
    } else {
        (
            "belongs to somebody else",
            "Run it as whoever installed the program, without sudo.",
        )
    };
    let message = format!("{} {why}, so nothing was changed.", folder.display());
    Err(Problem::new("not_writable", message, next))
}

fn turn(file: &Path) -> Result<File, Problem> {
    let opened = File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(file);
    match opened.map(|file| (file.try_lock(), file)) {
        Ok((Ok(()), file)) => Ok(file),
        Ok((Err(TryLockError::WouldBlock), _)) => Err(Problem::new(
            "update_runs",
            "Another update of this program runs already.",
            "Wait until it is done.",
        )),
        Ok((Err(TryLockError::Error(error)), _)) | Err(error) => Err(refused(&error.into())),
    }
}

/// What the script leaves behind is the same: only the version that the link leads to. Something
/// that stays there harms nobody, and the next update tries again.
fn remove_others(versions: &Path, new: &Version) {
    let new = new.to_string();
    for entry in fs::read_dir(versions).into_iter().flatten().flatten() {
        let name = entry.file_name();
        if name == *new || name == TURN {
            continue;
        }
        let _ = match entry.file_type() {
            Ok(kind) if kind.is_dir() => fs::remove_dir_all(entry.path()),
            _ => fs::remove_file(entry.path()),
        };
    }
}

fn refused(why: &Refusal) -> Problem {
    let (error, next) = match why {
        Refusal::NoAnswer(_) => (
            "no_releases",
            "Check that this machine can open github.com, then try again.",
        ),
        Refusal::NoPackage { .. } => (
            "unsupported_system",
            "This system gets no newer version. The one that you have goes on working.",
        ),
        Refusal::SystemTooOld { .. } => (
            "system_too_old",
            "The version that you have goes on working. Update macOS to get the new one.",
        ),
        Refusal::DoesNotStart(_) => (
            "does_not_start",
            "The version that you have goes on working. Report this, and try again when there is a \
             newer one.",
        ),
        Refusal::Disk(_) => ("no_download", "Make room, then try again."),
        _ => (
            "release_refused",
            "Do not use it. Try again later, and report it if it stays like this.",
        ),
    };
    // Some reasons end with what another program said, such as a status.
    let why = why.to_string();
    let why = why.trim_end_matches('.');
    Problem::new(error, format!("{why}. Nothing was changed."), next)
}

/// macOS lets only the program that saved a session read it without a question, and the new one is
/// another. So this one reads them for the last time, and the new one saves them as its own. If
/// that fails, macOS asks.
fn hand_over(store: &Store, new: &Path) {
    let sessions = store.for_the_next();
    if !cfg!(target_os = "macos") || sessions.is_empty() {
        return;
    }
    let mut next = Process::new(new);
    next.args([NAME, &format!("--{TAKE_OVER}"), "--json"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let Ok(mut next) = next.spawn() else {
        return;
    };
    // Never as an argument or a setting, which others can read.
    if let Some(mut input) = next.stdin.take() {
        let _ = input.write_all(json!({ "sessions": sessions }).to_string().as_bytes());
    }
    let _ = next.wait();
}

fn take_over(store: &Store) -> Result<Outcome, Problem> {
    let mut input = String::new();
    let read = io::stdin().read_to_string(&mut input).ok();
    let given = read.and_then(|_| serde_json::from_str::<Value>(&input).ok());
    let sessions = given.and_then(|mut given| {
        serde_json::from_value::<BTreeMap<String, String>>(given["sessions"].take()).ok()
    });
    let Some(sessions) = sessions else {
        return Err(Problem::new(
            "usage",
            "Only the version before this one runs this.",
            "Run snowblocks update.",
        ));
    };
    store.take_over(&sessions)?;
    Ok(Outcome::Done(json!({ "done": true })))
}

/// How the answer looks.
pub(crate) fn text(answer: &Value, _: &Here) -> Text {
    let version = answer["version"].as_str().unwrap_or_default();
    if answer["updated"] == true {
        return Text::done(&format!("snowblocks {version} is installed."));
    }
    Text::done(&format!("snowblocks {version} is the newest version."))
}

/// Tell a person in a terminal that there is a newer version, at most once a day. Everybody else
/// hears nothing, and nothing asks for them.
pub async fn tell_of_newer(call: &Call) {
    if is_wanted(call)
        && let Some(command) = Copy::this().command()
        && let Ok(running) = running()
        && let Ok(store) = Store::of_this_user()
        && is_due(store.folder())
        && let Ok(Ok(Some(newer))) = tokio::time::timeout(PATIENCE, newer(&running)).await
    {
        let version = &newer.version;
        let text = Text::default()
            .line(&format!(
                "snowblocks {version} is out, and this is {running}. To update it:"
            ))
            .command(command);
        output::ask(&text);
    }
}

async fn newer(running: &Version) -> Result<Option<Release>, Refusal> {
    Releases::known()?.newer(running).await
}

fn is_wanted(call: &Call) -> bool {
    let name = call.command.as_deref().unwrap_or_default();
    let group = name.split(' ').next().unwrap_or_default();
    let set = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
    // An operation by its name answers with JSON. The others say it themselves, or are about
    // another version.
    ![api::NAME, NAME, setup::NAME, server::NAME].contains(&group)
        && !call.json
        && !output::is_for_programs()
        && io::stderr().is_terminal()
        && !PROGRAMS.into_iter().any(set)
        && std::env::var_os("SNOWBLOCKS_UPDATES").is_none_or(|value| value != "off")
}

/// Whether nobody asked today. It counts from now on, also if there is no answer. Where nothing
/// can be saved it would be each time, so it is never.
fn is_due(folder: &Path) -> bool {
    let file = folder.join(ASKED);
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    let now = now.map_or(0, |now| now.as_secs());
    let asked = fs::read_to_string(&file).ok();
    let asked = asked.and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let asked = asked.and_then(|asked| asked["asked"].as_u64()).unwrap_or(0);
    // A clock that was wrong does not silence it for years.
    let is_due = now.saturating_sub(asked) >= A_DAY || asked > now;
    is_due
        && fs::create_dir_all(folder).is_ok()
        && fs::write(&file, json!({ "asked": now }).to_string()).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_ends_each_sentence_once() {
        let said = |why| refused(&why).message;
        let status = Refusal::NoAnswer("https://example.com says 404 Not Found".to_owned());
        assert_eq!(
            said(status),
            "Nothing answered where the releases are: https://example.com says 404 Not Found. \
             Nothing was changed."
        );
        assert_eq!(
            said(Refusal::Unsigned),
            "The list of versions is not signed, so nothing in it can be trusted. \
             Nothing was changed."
        );
    }

    #[test]
    fn a_program_knows_what_removes_it() {
        let removes = |own: &str| removes(Path::new(own), |_| None);
        assert_eq!(
            removes("/home/nora/.local/share/snowblocks/versions/1.2.0/snowblocks").as_deref(),
            Some(
                "rm -rf /home/nora/.local/bin/snowblocks /home/nora/.local/share/snowblocks \
                 /home/nora/.config/snowblocks"
            )
        );
        assert_eq!(
            removes("/opt/homebrew/Cellar/snowblocks/1.2.0/bin/snowblocks").as_deref(),
            Some("brew uninstall snowblocks")
        );
        assert_eq!(
            removes("/home/nora/snowblocks/target/debug/snowblocks"),
            None
        );
        assert_eq!(removes("/opt/snowblocks/versions/1.2.0/snowblocks"), None);
    }

    #[test]
    fn it_removes_what_someone_signed_in_to_from_where_that_is() {
        let removes = |names: &[&str]| {
            let own = Path::new("/home/nora/.local/share/snowblocks/versions/1.2.0/snowblocks");
            let set = |name: &str| names.contains(&name).then(|| "/home/nora/own".into());
            super::removes(own, set).unwrap()
        };
        let all = "rm -rf /home/nora/.local/bin/snowblocks /home/nora/.local/share/snowblocks";
        let one = removes(&["XDG_CONFIG_HOME"]);
        assert_eq!(one, format!("{all} /home/nora/own/snowblocks"));
        // It can hold something else, so only the file goes.
        let one = removes(&["SNOWBLOCKS_CONFIG_DIR", "XDG_CONFIG_HOME"]);
        assert_eq!(one, format!("{all} /home/nora/own/sign-ins.json"));
        // One from here on is where the program keeps them too.
        let here = std::env::current_dir().unwrap();
        let own = Path::new("/home/nora/.local/share/snowblocks/versions/1.2.0/snowblocks");
        let set = |name: &str| (name == "SNOWBLOCKS_CONFIG_DIR").then(|| "own".into());
        let one = super::removes(own, set).unwrap();
        let file = here.join("own/sign-ins.json");
        assert_eq!(
            one,
            format!("{all} {}", quoted(&file.display().to_string()))
        );
    }
}
