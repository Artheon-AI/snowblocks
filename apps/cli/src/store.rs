//! What this terminal keeps for later commands: who is signed in where, the requests that someone
//! can still allow, and which instance and workspaces they chose. `choice` says what counts when.
//!
//! All of it is in one file that only this user can read. The session itself is in the keychain
//! of the system if there is one, and the file then only names its entry there.
use std::collections::BTreeMap;
use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::keychain::{self, Keychain};
use crate::meaning::once;
use crate::outcome::Problem;

pub(crate) const FILE: &str = "sign-ins.json";

/// Someone who signed in, and where. It belongs to this address and to the instance that was
/// there, and to nothing else.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct SignIn {
    pub(crate) address: String,
    pub(crate) instance_id: String,
    pub(crate) username: String,
    #[serde(flatten)]
    place: Place,
}

/// Where the session is.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Place {
    /// Here in the file.
    Token(String),
    /// In the keychain, under this name.
    Keychain(String),
}

/// A request of this terminal that someone can allow.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Waiting {
    pub(crate) address: String,
    pub(crate) instance_id: String,
    /// Only this collects the session.
    pub(crate) secret: String,
    pub(crate) link: String,
    pub(crate) code: String,
    /// In seconds since 1970.
    pub(crate) until: u64,
    /// How many seconds to wait before asking.
    pub(crate) pause: u64,
}

/// The instance that commands are for if nothing else says so. It stays when its session ends, so
/// that they do not turn to another one.
#[derive(Clone, Serialize, Deserialize)]
struct DefaultInstance {
    address: String,
    instance_id: String,
}

/// The workspace that someone chose at an instance.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct ChosenWorkspace {
    pub(crate) address: String,
    pub(crate) instance_id: String,
    pub(crate) username: String,
    pub(crate) workspace_id: String,
    /// As it was called then, to name it when it is gone.
    pub(crate) name: String,
}

/// One sign-in for each address, and every request that someone can still allow.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    sign_ins: Vec<SignIn>,
    waiting: Vec<Waiting>,
    #[serde(skip_serializing_if = "Option::is_none")]
    default_instance: Option<DefaultInstance>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    workspaces: Vec<ChosenWorkspace>,
}

/// The instances that someone can choose from.
#[derive(Default)]
pub(crate) struct Saved {
    pub(crate) sign_ins: Vec<SignIn>,
    /// The address of the default, also when nobody is signed in there.
    pub(crate) default: Option<String>,
}

impl Saved {
    pub(crate) fn addresses(&self) -> Vec<String> {
        let all = self.sign_ins.iter();
        all.map(|one| one.address.clone()).collect()
    }

    /// As a problem lists them.
    pub(crate) fn choices(&self) -> Value {
        let one =
            |one: &SignIn| json!({ "id": one.address, "name": one.address, "about": one.username });
        self.sign_ins.iter().map(one).collect()
    }
}

/// What became of a session that was just collected.
pub(crate) enum New {
    /// It is kept, in place of this one.
    Kept(Option<SignIn>),
    Unwanted,
}

/// Where a session is, for whoever wants to know.
#[derive(Clone)]
pub enum KeptIn {
    Keychain,
    File(PathBuf),
}

impl KeptIn {
    /// Add it to an answer.
    pub(crate) fn describe(&self, answer: &mut Value) {
        match self {
            Self::Keychain => answer["kept_in"] = "keychain".into(),
            Self::File(file) => {
                answer["kept_in"] = "file".into();
                answer["file"] = file.display().to_string().into();
            }
        }
    }
}

/// Where a program keeps its sign-ins.
pub struct Store {
    folder: PathBuf,
    keychain: Option<Keychain>,
}

impl Store {
    /// Everything in this folder and nothing in the keychain.
    pub const fn at(folder: PathBuf) -> Self {
        Self {
            folder,
            keychain: None,
        }
    }

    /// In the settings and the keychain of whoever runs this. `SNOWBLOCKS_KEYCHAIN=off` leaves
    /// out the keychain, and any other value is the name of the entries there, for tests.
    ///
    /// # Errors
    /// Fails if they have no home folder.
    pub fn of_this_user() -> Result<Self, Problem> {
        let set = |name| std::env::var_os(name).filter(|value| !value.is_empty());
        let settings = || {
            let folder = set("XDG_CONFIG_HOME").map(PathBuf::from);
            folder
                .filter(|folder| folder.is_absolute())
                .or_else(|| std::env::home_dir().map(|home| home.join(".config")))
        };
        let folder = set("SNOWBLOCKS_CONFIG_DIR")
            .map(PathBuf::from)
            .or_else(|| settings().map(|settings| settings.join("snowblocks")));
        let folder = folder.ok_or_else(|| {
            Problem::new(
                "no_settings_folder",
                "There is no home folder to keep a sign-in in.",
                "Name a folder with SNOWBLOCKS_CONFIG_DIR.",
            )
        })?;
        let service = set("SNOWBLOCKS_KEYCHAIN").map(|name| name.to_string_lossy().into_owned());
        let service = service.unwrap_or_else(|| keychain::SERVICE.to_owned());
        Ok(Self {
            folder,
            keychain: (service != "off").then(|| Keychain::named(service)),
        })
    }

    /// Who signed in at this address.
    pub(crate) fn sign_in(&self, address: &str) -> Result<Option<SignIn>, Problem> {
        let mut kept = self.read()?.sign_ins.into_iter();
        Ok(kept.find(|one| one.address == address))
    }

    pub(crate) fn saved(&self) -> Result<Saved, Problem> {
        let kept = self.read()?;
        Ok(Saved {
            sign_ins: kept.sign_ins,
            default: kept.default_instance.map(|one| one.address),
        })
    }

    /// Make the instance at this address the default. Says no if nobody is signed in there.
    pub(crate) fn use_instance(&self, address: &str) -> Result<bool, Problem> {
        self.change("Make it writable, then choose again.", |kept| {
            let found = kept.sign_ins.iter().find(|one| one.address == address);
            let found = found.map(|one| DefaultInstance {
                address: one.address.clone(),
                instance_id: one.instance_id.clone(),
            });
            let signed_in = found.is_some();
            kept.default_instance = found.or(kept.default_instance.take());
            signed_in
        })
    }

    /// The same instance has another address. What someone chose at the old one counts there too,
    /// unless they chose another default meanwhile.
    pub(crate) fn go_on_at(&self, old: &SignIn, address: &str) -> Result<(), Problem> {
        self.change("Make it writable, then choose again.", |kept| {
            let default = kept.default_instance.take();
            let other = default.filter(|one| one.address != old.address);
            kept.default_instance = other.or_else(|| {
                Some(DefaultInstance {
                    address: address.to_owned(),
                    instance_id: old.instance_id.clone(),
                })
            });
            let chosen = |at: &str| {
                let mut all = kept.workspaces.iter();
                all.find(|one| one.is_of(at, &old.username)).cloned()
            };
            if let (None, Some(chosen)) = (chosen(address), chosen(&old.address)) {
                kept.workspaces.push(ChosenWorkspace {
                    address: address.to_owned(),
                    ..chosen
                });
            }
        })
    }

    /// The workspace that this person chose at this instance.
    pub(crate) fn workspace(
        &self,
        address: &str,
        instance_id: &str,
        username: &str,
    ) -> Result<Option<ChosenWorkspace>, Problem> {
        let mut all = self.read()?.workspaces.into_iter();
        Ok(all.find(|one| one.is_of(address, username) && one.instance_id == instance_id))
    }

    pub(crate) fn use_workspace(&self, chosen: ChosenWorkspace) -> Result<(), Problem> {
        self.change("Make it writable, then choose again.", |kept| {
            let earlier = |one: &ChosenWorkspace| one.is_of(&chosen.address, &chosen.username);
            kept.workspaces.retain(|one| !earlier(one));
            kept.workspaces.push(chosen);
        })
    }

    /// The requests of this terminal, at every address.
    pub(crate) fn waiting(&self) -> Result<Vec<Waiting>, Problem> {
        Ok(self.read()?.waiting)
    }

    /// Whether nobody finished or dropped this request since.
    pub(crate) fn still_waits(&self, request: &Waiting) -> Result<bool, Problem> {
        let mut waiting = self.waiting()?.into_iter();
        Ok(waiting.any(|one| one.secret == request.secret))
    }

    /// The right to collect a session, as long as it is held. None while another command has it.
    /// The instance takes two that collect the same one for a thief and ends the session.
    pub(crate) fn collecting(&self) -> Result<Option<File>, Problem> {
        let file = private(&self.folder.join(".collecting"));
        let held = file.and_then(|file| match file.try_lock() {
            Ok(()) => Ok(Some(file)),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(error)) => Err(error),
        });
        held.map_err(|error| self.not_saved(&error, "Make it writable, then sign in."))
    }

    pub(crate) fn kept_in(&self, sign_in: &SignIn) -> KeptIn {
        match sign_in.place {
            Place::Token(_) => KeptIn::File(self.file()),
            Place::Keychain(_) => KeptIn::Keychain,
        }
    }

    /// The session of someone who signed in. The system can ask them whether this program may
    /// read it.
    pub(crate) fn token(&self, sign_in: &SignIn) -> Result<String, Problem> {
        let name = match &sign_in.place {
            Place::Token(token) => return Ok(token.clone()),
            Place::Keychain(name) => name,
        };
        let read = match &self.keychain {
            Some(keychain) => keychain.read(name).map_err(|error| error.to_string()),
            None => Err("SNOWBLOCKS_KEYCHAIN is off".to_owned()),
        };
        read.map_err(|why| {
            Problem::new(
                "session_unreadable",
                format!(
                    "Your session is in {}, which did not give it: {why}.",
                    keychain::NAME
                ),
                "Unlock it and allow this program to read it, or sign in again. Through SSH it is \
                 often locked.",
            )
        })
    }

    /// Find out whether something can be kept here, before anyone is asked to allow it.
    pub(crate) fn prepare(&self) -> Result<(), Problem> {
        self.change("Make it writable, then sign in.", |_| {})
    }

    /// Remember a request beside the others, which can belong to another agent of the same user.
    /// `now` is in seconds since 1970.
    pub(crate) fn wait_for(&self, request: &Waiting, now: u64) -> Result<(), Problem> {
        self.change("Make it writable, then sign in.", |kept| {
            kept.waiting.retain(|one| one.until > now);
            kept.waiting.push(request.clone());
        })
    }

    /// Nobody at this address gets a session for a request from before.
    pub(crate) fn stop_waiting_at(&self, address: &str) -> Result<(), Problem> {
        self.change("Make it writable.", |kept| {
            kept.waiting.retain(|one| one.address != address);
        })
    }

    /// A request is over. The others stay.
    pub(crate) fn stop_waiting(&self, request: &Waiting) -> Result<(), Problem> {
        self.change("Make it writable.", |kept| {
            kept.waiting.retain(|one| one.secret != request.secret);
        })
    }

    /// Keep the session of a request that someone allowed. It is not kept if the request is gone,
    /// because someone signed out meanwhile.
    pub(crate) fn keep(
        &self,
        request: &Waiting,
        username: &str,
        token: String,
    ) -> Result<(SignIn, New), Problem> {
        // A name of its own, so that nothing else ever has to change this entry. Only the program
        // that made one may do that without a question of the system.
        let name = entry(&request.address, &once()?);
        let in_keychain = self
            .keychain
            .as_ref()
            .is_some_and(|keychain| keychain.save(&name, &token).is_ok());
        let sign_in = SignIn {
            address: request.address.clone(),
            instance_id: request.instance_id.clone(),
            username: username.to_owned(),
            place: if in_keychain {
                Place::Keychain(name)
            } else {
                Place::Token(token)
            },
        };
        let next = "The session began. End it in the app, under Settings, You, and sign in again \
                    when the folder is writable.";
        let saved = self.change(next, |kept| {
            if !kept.waiting.iter().any(|one| one.secret == request.secret) {
                return New::Unwanted;
            }
            let mut all = kept.sign_ins.iter();
            let earlier = all.position(|one| one.address == sign_in.address);
            let replaced = earlier.map(|at| kept.sign_ins.remove(at));
            kept.sign_ins.push(sign_in.clone());
            kept.waiting.retain(|one| one.secret != request.secret);
            // What was chosen at another instance that had this address means nothing here.
            let same = |address: &str, instance_id: &str| {
                address != sign_in.address || instance_id == sign_in.instance_id
            };
            kept.workspaces
                .retain(|one| same(&one.address, &one.instance_id));
            let default = kept.default_instance.take();
            kept.default_instance = default.filter(|one| same(&one.address, &one.instance_id));
            New::Kept(replaced)
        });
        match saved {
            Ok(new) => Ok((sign_in, new)),
            Err(mut problem) => {
                if let Some(entry) = self.forget(&sign_in) {
                    problem.message = format!("{} {}", problem.message, keychain::left(entry));
                }
                Err(problem)
            }
        }
    }

    /// Nobody is signed in there any more. A newer sign-in at the same address stays. Answers with
    /// what still holds the session, as `forget` does.
    pub(crate) fn remove<'a>(&self, sign_in: &'a SignIn) -> Result<Option<&'a str>, Problem> {
        self.change("Make it writable, then sign out again.", |kept| {
            kept.sign_ins.retain(|one| !one.place.is(&sign_in.place));
        })?;
        Ok(self.forget(sign_in))
    }

    /// Take its session out of the keychain. Answers with the name of the entry if it stays there,
    /// for the person to hear of.
    #[must_use]
    pub(crate) fn forget<'a>(&self, sign_in: &'a SignIn) -> Option<&'a str> {
        let Place::Keychain(name) = &sign_in.place else {
            return None;
        };
        let keychain = self.keychain.as_ref();
        let gone = keychain.is_some_and(|keychain| {
            matches!(
                keychain.remove(name),
                Ok(()) | Err(keyring_core::Error::NoEntry)
            )
        });
        (!gone).then_some(name)
    }

    /// Where the settings are.
    pub(crate) fn folder(&self) -> &Path {
        &self.folder
    }

    /// What is in the keychain, by the name of its entry, as far as the system gives it.
    pub(crate) fn for_the_next(&self) -> BTreeMap<String, String> {
        let kept = self.read().unwrap_or_default().sign_ins;
        let session = |one: SignIn| match (one.place, &self.keychain) {
            (Place::Keychain(name), Some(keychain)) => {
                let token = keychain.read(&name).ok()?;
                Some((name, token))
            }
            _ => None,
        };
        kept.into_iter().filter_map(session).collect()
    }

    /// Save these sessions as entries of this program, in place of those of the one before. An
    /// entry that is not among them stays as it is.
    pub(crate) fn take_over(&self, sessions: &BTreeMap<String, String>) -> Result<(), Problem> {
        let Some(keychain) = &self.keychain else {
            return Ok(());
        };
        let (mut old, mut new) = (Vec::new(), Vec::new());
        let saved = self.change("Make it writable.", |kept| {
            for one in &mut kept.sign_ins {
                let Place::Keychain(name) = &one.place else {
                    continue;
                };
                let (Some(token), Ok(id)) = (sessions.get(name), once()) else {
                    continue;
                };
                let own = entry(&one.address, &id);
                if keychain.save(&own, token).is_ok() {
                    old.push(name.clone());
                    new.push(own.clone());
                    one.place = Place::Keychain(own);
                }
            }
        });
        // Whichever the file does not name.
        for name in if saved.is_ok() { old } else { new } {
            let _ = keychain.remove(&name);
        }
        saved
    }

    fn file(&self) -> PathBuf {
        self.folder.join(FILE)
    }

    fn read(&self) -> Result<Kept, Problem> {
        let file = self.file();
        let unreadable = |why: &str| {
            Problem::new(
                "session_unreadable",
                format!("The sign-ins in {} cannot be read: {why}.", file.display()),
                "Make the file readable for yourself. If it is damaged, delete it and sign in \
                 again.",
            )
        };
        match fs::read_to_string(&file) {
            // What serde says about it can repeat a part of the file.
            Ok(text) => {
                serde_json::from_str(&text).map_err(|_| unreadable("it holds something else"))
            }
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(Kept::default()),
            Err(error) => Err(unreadable(&error.to_string())),
        }
    }

    /// Change what is kept, one command after the other. `next` is for whoever reads that it did
    /// not work.
    fn change<T>(&self, next: &str, change: impl FnOnce(&mut Kept) -> T) -> Result<T, Problem> {
        let not_saved = |error: &io::Error| self.not_saved(error, next);
        // Held until the end of this function.
        let _turn = self.turn().map_err(|error| not_saved(&error))?;
        let mut kept = self.read()?;
        let changed = change(&mut kept);
        let text = format!("{:#}\n", json!(kept));
        // Another command may read it at this moment, so it appears in one piece.
        let draft = self.folder.join(format!(".{FILE}"));
        // One that was left there can be open to others.
        let _ = fs::remove_file(&draft);
        let written = private(&draft).and_then(|mut file| {
            file.write_all(text.as_bytes())?;
            fs::rename(&draft, self.file())
        });
        written.map_err(|error| not_saved(&error))?;
        Ok(changed)
    }

    fn not_saved(&self, error: &io::Error, next: &str) -> Problem {
        let folder = self.folder.display();
        let message = format!("Nothing can be saved in {folder}: {error}.");
        Problem::new("session_not_saved", message, next)
    }

    fn turn(&self) -> io::Result<File> {
        let mut folder = fs::DirBuilder::new();
        folder.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut folder, 0o700);
        folder.create(&self.folder)?;
        let turn = private(&self.folder.join(".turn"))?;
        turn.lock()?;
        Ok(turn)
    }
}

impl Place {
    fn is(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Token(one), Self::Token(other))
            | (Self::Keychain(one), Self::Keychain(other)) => one == other,
            _ => false,
        }
    }
}

impl ChosenWorkspace {
    /// The instance ignores the letter case of names.
    fn is_of(&self, address: &str, username: &str) -> bool {
        self.address == address && self.username.eq_ignore_ascii_case(username)
    }
}

/// The name of a new entry in the keychain.
fn entry(address: &str, id: &str) -> String {
    format!("{address} {}", &id[..8])
}

/// A file that only this user can read, from its first moment on.
fn private(file: &Path) -> io::Result<File> {
    let mut options = File::options();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(file)
}

#[cfg(all(test, unix))]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    /// Also when an earlier program left its draft there, for others to read.
    #[test]
    fn only_this_user_can_read_what_is_kept() {
        let folder = std::env::temp_dir().join(format!("snowblocks-store-{}", once().unwrap()));
        fs::create_dir(&folder).unwrap();
        let draft = folder.join(format!(".{FILE}"));
        fs::write(&draft, "synthetic").unwrap();
        fs::set_permissions(&draft, fs::Permissions::from_mode(0o644)).unwrap();
        let store = Store::at(folder.clone());
        store.prepare().unwrap();
        let mode = fs::metadata(store.file()).unwrap().permissions().mode();
        fs::remove_dir_all(folder).unwrap();
        assert_eq!(mode & 0o777, 0o600);
    }
}
