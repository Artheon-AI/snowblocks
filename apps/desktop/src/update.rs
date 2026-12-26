//! The app updates itself. While it runs it gets the newest version and tries it, and the next
//! start uses that one. Nobody has to do anything, and nobody is interrupted.
//!
//! Between two versions, these words are spoken: the answer to `--version`, `--take-over` with the
//! sessions on standard input, and the names in the folder `updates`. The next version is started
//! by the one before it, so they have to keep their names and their meaning.
//!
//! macOS lets only the program that saved a session read it without a question, and another version
//! is another program. So the old one reads the sessions for the last time and hands them over, and
//! the new one saves them as its own.
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::unix::fs::MetadataExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime};

use keyring_core::{CredentialStore, Entry, Error as VaultError};
use rustix::fs::{Access, CWD, RenameFlags, access, renameat_with};
use serde::{Deserialize, Serialize};
use snowblocks_release::{ADDRESS, Part, Refusal, Releases, Version};
use tracing::{info, warn};

use crate::connections::Connections;
use crate::host::entry_name;

const APP: &str = "Snowblocks.app";
const PROGRAM: &str = "Contents/MacOS/snowblocks-desktop";
const TAKE_OVER: &str = "--take-over";
/// Every run holds it as long as it is open, so that nothing replaces the app under another one.
const OPEN: &str = ".open";
/// One run gets the update, and the others wait for it.
const TURN: &str = ".turn";
/// What the person came for starts first.
const AFTER_START: Duration = Duration::from_secs(5);
const A_DAY: Duration = Duration::from_hours(24);
/// A machine that slept does not count the time, so look at the clock now and then.
const NOW_AND_THEN: Duration = Duration::from_mins(15);
/// As much as fits into a pipe that nobody reads yet.
const MOST: usize = 16 * 1024;
/// Homebrew links from here to every app that it installed.
const CASKS: &str = "/opt/homebrew/Caskroom/snowblocks-app";
const BREW: &str = "brew upgrade --cask snowblocks-app";

/// How the app gets the newest version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Update {
    /// It is here. The next start uses it.
    Ready { version: Version },
    /// There is none.
    Current,
    /// Here somebody has to do it: with this command, or from this page.
    ByHand {
        command: Option<&'static str>,
        page: String,
    },
    /// The next try can work.
    Failed { message: String },
}

/// Looks for newer versions and puts them in place. Cloning keeps the same one.
#[derive(Clone)]
pub struct Updates(Arc<Inner>);

struct Inner {
    running: Version,
    /// Where newer versions wait.
    folder: PathBuf,
    /// The app that runs. None if this program is in none, as while somebody develops it.
    app: Option<PathBuf>,
    /// Nothing is asked for.
    off: bool,
    open: Mutex<Option<File>>,
    /// The system did not let us replace the app.
    refused: Mutex<bool>,
}

/// The name of the program and its version, if that is all somebody asked for. The version before
/// this one does, before it lets this one take its place.
///
/// # Errors
/// Fails if nobody can read the answer.
pub fn say_version() -> io::Result<bool> {
    let asked = std::env::args_os()
        .nth(1)
        .is_some_and(|word| word == "--version");
    if asked {
        writeln!(io::stdout(), "snowblocks {}", env!("CARGO_PKG_VERSION"))?;
    }
    Ok(asked)
}

/// What the version before this one read out of the vault.
#[derive(Serialize, Deserialize)]
struct Handed {
    sessions: BTreeMap<String, String>,
}

/// Save what the version before this one handed over, if it did.
pub(crate) fn take_over(vault: &Arc<CredentialStore>, service: &str) {
    if std::env::args_os()
        .nth(1)
        .is_none_or(|word| word != TAKE_OVER)
    {
        return;
    }
    let mut text = String::new();
    let read = io::stdin().read_to_string(&mut text).ok();
    let Some(handed) = read.and_then(|_| serde_json::from_str::<Handed>(&text).ok()) else {
        warn!("The version before this one handed nothing over.");
        return;
    };
    info!("This version takes the place of the one before.");
    for (name, session) in &handed.sessions {
        // An entry stays with the program that made it, so it takes a new one. Removing the old
        // one needs no permission.
        let saved = Entry::new_in_store(vault, service, name).and_then(|entry| {
            match entry.delete_credential() {
                Ok(()) | Err(VaultError::NoEntry) => entry.set_password(session),
                Err(error) => Err(error),
            }
        });
        if saved.is_err() {
            warn!("Could not take over a saved session. The system may ask for it.");
        }
    }
}

/// The app around a program, if there is one.
fn app_of(program: &Path) -> Option<PathBuf> {
    let app = program.ancestors().nth(3)?;
    (program == app.join(PROGRAM) && app.extension()? == "app").then(|| app.to_owned())
}

impl Updates {
    /// For the app that runs. `folder` is where it keeps its settings. Without `asks`, no newer
    /// version is looked for.
    #[must_use]
    pub fn new(folder: &Path, asks: bool) -> Self {
        let program = std::env::current_exe().and_then(fs::canonicalize).ok();
        Self::of(
            program.as_deref().and_then(app_of),
            env!("CARGO_PKG_VERSION").parse().ok(),
            folder,
            asks && std::env::var_os("SNOWBLOCKS_UPDATES").is_none_or(|value| value != "off"),
        )
    }

    fn of(app: Option<PathBuf>, running: Option<Version>, folder: &Path, asks: bool) -> Self {
        // Only a Mac gets the app as a package.
        let app = app.filter(|_| cfg!(target_os = "macos") && running.is_some());
        Self(Arc::new(Inner {
            running: running.unwrap_or(Version::new(0, 0, 0)),
            folder: folder.join("updates"),
            app,
            off: !asks,
            open: Mutex::default(),
            refused: Mutex::default(),
        }))
    }

    /// Start the version that waits, if there is one, in place of this. Whatever goes wrong, this
    /// one starts as if there were none. Call it before there is a window.
    pub(crate) fn begin(&self, vault: &Arc<CredentialStore>, service: &str, settings: &Path) {
        let Some(app) = &self.0.app else { return };
        if let Err(error) = self.use_waiting(app, vault, service, settings) {
            warn!("The new version cannot take the place of this one: {error}");
            *self
                .0
                .refused
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = true;
        }
        let open = self.lock_file(OPEN).and_then(|file| {
            file.lock_shared()?;
            Ok(file)
        });
        *self.0.open.lock().unwrap_or_else(PoisonError::into_inner) = open.ok();
    }

    /// This run is over, so the next one may replace the app.
    pub(crate) fn end(&self) {
        *self.0.open.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }

    fn lock_file(&self, name: &str) -> io::Result<File> {
        fs::create_dir_all(&self.0.folder)?;
        let mut file = File::options();
        file.write(true).create(true).truncate(false);
        file.open(self.0.folder.join(name))
    }

    fn use_waiting(
        &self,
        app: &Path,
        vault: &Arc<CredentialStore>,
        service: &str,
        settings: &Path,
    ) -> io::Result<()> {
        if !self.0.folder.exists() {
            return Ok(());
        }
        let alone = self.lock_file(OPEN)?;
        // Another run is open, or it gets an update right now.
        if alone.try_lock().is_err() {
            return Ok(());
        }
        let Some((version, folder)) = self.tidy() else {
            return Ok(());
        };
        let new = folder.join(APP);
        // It was whole when it came, which may be weeks ago.
        if !is_whole(&new) {
            warn!("The version that waited was damaged, so it is removed.");
            return fs::remove_dir_all(&folder);
        }
        info!("Starting {version} in place of {}", self.0.running);
        let sessions = sessions(vault, service, settings);
        swap(&new, app)?;
        // Comes back only if it does not start.
        let error = start(&app.join(PROGRAM), sessions);
        swap(&new, app)?;
        Err(error)
    }

    /// The newest version that waits. What is not newer than this one is the app from before the
    /// last update, or was overtaken by one that somebody made by hand.
    fn tidy(&self) -> Option<(Version, PathBuf)> {
        let mut waiting: Vec<_> = self.waiting();
        let newest = waiting.pop();
        let newest = newest.filter(|(version, _)| *version > self.0.running);
        for entry in fs::read_dir(&self.0.folder).ok()?.flatten() {
            let keeps = newest.as_ref().is_some_and(|(_, one)| *one == entry.path())
                || [OPEN, TURN].iter().any(|name| entry.file_name() == *name);
            if !keeps {
                let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
                let _ = if is_folder {
                    fs::remove_dir_all(entry.path())
                } else {
                    fs::remove_file(entry.path())
                };
            }
        }
        newest
    }

    /// From the oldest to the newest.
    fn waiting(&self) -> Vec<(Version, PathBuf)> {
        let all = fs::read_dir(&self.0.folder).into_iter().flatten().flatten();
        let named = all.filter_map(|entry| {
            let version = entry.file_name().to_str()?.parse().ok()?;
            Some((version, entry.path()))
        });
        let mut waiting: Vec<_> = named.collect();
        waiting.sort();
        waiting
    }

    /// Look for a newer version soon and then once a day, as long as the app is open.
    pub(crate) fn watch(&self) {
        if self.0.off || self.0.app.is_none() {
            return;
        }
        let updates = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(AFTER_START);
            loop {
                match updates.look() {
                    Update::Ready { version } => info!("{version} is ready for the next start."),
                    Update::Current => info!("There is no newer version."),
                    Update::ByHand { .. } => info!("Somebody has to update this app by hand."),
                    Update::Failed { .. } => {}
                }
                let looked = SystemTime::now();
                while looked.elapsed().is_ok_and(|since| since < A_DAY) {
                    std::thread::sleep(NOW_AND_THEN);
                }
            }
        });
    }

    /// Look for a newer version now and get it.
    pub async fn get(&self) -> Update {
        let (sender, answer) = tokio::sync::oneshot::channel();
        let updates = self.clone();
        // Unpacking and trying it takes a moment, and a window never waits.
        std::thread::spawn(move || {
            let _ = sender.send(updates.look());
        });
        answer.await.unwrap_or_else(|_| self.by_hand())
    }

    fn look(&self) -> Update {
        if self.0.off || !self.can_replace() {
            return self.by_hand();
        }
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build();
        let taken = runtime
            .map_err(Refusal::from)
            .and_then(|runtime| runtime.block_on(self.take()));
        match taken {
            Ok(Some(version)) => Update::Ready { version },
            Ok(None) => Update::Current,
            Err(Refusal::NoPackage { .. }) => self.by_hand(),
            Err(why) => {
                warn!("No update was taken. {why}");
                let message = match why {
                    // What the network said helps nobody who reads a page.
                    Refusal::NoAnswer(_) => {
                        "GitHub didn’t answer. Check your internet connection, then try again."
                            .into()
                    }
                    why => why.to_string(),
                };
                Update::Failed { message }
            }
        }
    }

    async fn take(&self) -> Result<Option<Version>, Refusal> {
        // Held until the end of this function.
        let turn = self.lock_file(TURN)?;
        turn.lock()?;
        let releases = Releases::known()?;
        let Some(release) = releases.newer(&self.0.running).await? else {
            return Ok(None);
        };
        let version = release.version.clone();
        if !self.waiting().iter().any(|(one, _)| *one == version) {
            let program = Path::new(APP).join(PROGRAM);
            let program = program.to_string_lossy();
            releases
                .take(&release, Part::App, &self.0.folder, &program)
                .await?;
        }
        Ok(Some(version))
    }

    /// Both have to be ours to change, and on one disk, because only there it is a single step.
    fn can_replace(&self) -> bool {
        let Some(app) = &self.0.app else { return false };
        let refused = *self
            .0
            .refused
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let around = app.parent().unwrap_or(app);
        let disk = |path: &Path| fs::metadata(path).map(|found| found.dev()).ok();
        !refused
            && fs::create_dir_all(&self.0.folder).is_ok()
            && [app, around]
                .iter()
                .all(|path| access(*path, Access::WRITE_OK).is_ok())
            && disk(&self.0.folder) == disk(app)
    }

    fn by_hand(&self) -> Update {
        let app = self.0.app.as_deref();
        Update::ByHand {
            command: app.filter(|app| is_from_homebrew(app)).map(|_| BREW),
            page: format!("{ADDRESS}/latest"),
        }
    }
}

fn is_from_homebrew(app: &Path) -> bool {
    let versions = fs::read_dir(CASKS).into_iter().flatten().flatten();
    // macOS starts an app from a hidden place until somebody moves it, so then only its name is
    // known.
    let hidden = app.to_string_lossy().contains("/AppTranslocation/");
    versions
        .filter_map(|version| fs::canonicalize(version.path().join(APP)).ok())
        .any(|linked| hidden || linked == app)
}

fn is_whole(app: &Path) -> bool {
    let mut asks = Command::new("/usr/bin/codesign");
    asks.args(["--verify", "--strict", "--deep"]).arg(app);
    let quiet = asks
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    quiet.status().is_ok_and(|status| status.success())
}

/// Exchange two folders in one step, so that there always is an app.
fn swap(one: &Path, other: &Path) -> io::Result<()> {
    Ok(renameat_with(CWD, one, CWD, other, RenameFlags::EXCHANGE)?)
}

/// Every session of this device that the system gives without a question to somebody else. One that
/// it keeps stays where it is, and the next version asks for it.
fn sessions(vault: &Arc<CredentialStore>, service: &str, settings: &Path) -> Handed {
    let known = Connections::open(settings, None).map(|all| all.list().connections);
    let names = known
        .unwrap_or_default()
        .into_iter()
        .filter_map(|one| Some(entry_name(&one.address, one.instance.as_deref()?)));
    let read = names.filter_map(|name| {
        let entry = Entry::new_in_store(vault, service, &name).ok()?;
        Some((name, entry.get_password().ok()?))
    });
    Handed {
        sessions: read.collect(),
    }
}

/// Become this program. Returns why not.
fn start(program: &Path, handed: Handed) -> io::Error {
    match piped(handed) {
        Ok(sessions) => Command::new(program).arg(TAKE_OVER).stdin(sessions).exec(),
        Err(error) => error,
    }
}

/// Never as an argument or a setting, which others can read, and never on the disk.
fn piped(mut handed: Handed) -> io::Result<io::PipeReader> {
    let mut text = serde_json::to_vec(&handed)?;
    while text.len() > MOST {
        handed.sessions.pop_last();
        text = serde_json::to_vec(&handed)?;
    }
    let (reader, mut writer) = io::pipe()?;
    writer.write_all(&text)?;
    Ok(reader)
}
