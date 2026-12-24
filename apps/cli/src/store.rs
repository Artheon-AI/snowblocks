//! What `login` keeps for later commands: who is signed in where, and the requests that someone
//! can still allow.
//!
//! All of it is in one file that only this user can read. The session itself is in the keychain
//! of the system if there is one, and the file then only names its entry there.
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::keychain::{self, Keychain};
use crate::meaning::once;
use crate::outcome::Problem;

const FILE: &str = "sign-ins.json";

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

/// One sign-in and one request for each address. The last one is the newest.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    sign_ins: Vec<SignIn>,
    waiting: Vec<Waiting>,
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

    /// Who signed in at this address, or whoever signed in last.
    pub(crate) fn sign_in(&self, address: Option<&str>) -> Result<Option<SignIn>, Problem> {
        let kept = self.read()?.sign_ins.into_iter().rev();
        Ok(newest(kept, address, |one| &one.address))
    }

    /// What collects the session of a request at this address, or of the last one.
    pub(crate) fn waiting(&self, address: Option<&str>) -> Result<Option<Waiting>, Problem> {
        let kept = self.read()?.waiting.into_iter().rev();
        Ok(newest(kept, address, |one| &one.address))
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

    /// Remember a request in place of an earlier one at the same address.
    pub(crate) fn wait_for(&self, request: &Waiting) -> Result<(), Problem> {
        self.change("Make it writable, then sign in.", |kept| {
            kept.waiting.retain(|one| one.address != request.address);
            kept.waiting.push(request.clone());
        })
    }

    /// A request is over. A newer one at the same address stays.
    pub(crate) fn stop_waiting(&self, request: &Waiting) -> Result<(), Problem> {
        self.change("Make it writable.", |kept| {
            kept.waiting.retain(|one| one.secret != request.secret);
        })
    }

    /// Keep the session of a request that someone allowed. Gives the sign-in that it replaces.
    pub(crate) fn keep(
        &self,
        request: &Waiting,
        username: &str,
        token: String,
    ) -> Result<(SignIn, Option<SignIn>), Problem> {
        // A name of its own, so that nothing else ever has to change this entry. Only the program
        // that made one may do that without a question of the system.
        let name = format!("{} {}", request.address, &once()?[..8]);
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
        let next = "The session began. End it in the app, under Settings, and sign in again when \
                    the folder is writable.";
        let saved = self.change(next, |kept| {
            let mut all = kept.sign_ins.iter();
            let earlier = all.position(|one| one.address == sign_in.address);
            let replaced = earlier.map(|at| kept.sign_ins.remove(at));
            kept.sign_ins.push(sign_in.clone());
            kept.waiting.retain(|one| one.secret != request.secret);
            replaced
        });
        match saved {
            Ok(replaced) => Ok((sign_in, replaced)),
            Err(problem) => {
                self.forget(&sign_in);
                Err(problem)
            }
        }
    }

    /// Nobody is signed in there any more. A newer sign-in at the same address stays.
    pub(crate) fn remove(&self, sign_in: &SignIn) -> Result<(), Problem> {
        self.change("Make it writable, then sign out again.", |kept| {
            kept.sign_ins.retain(|one| !one.place.is(&sign_in.place));
        })?;
        self.forget(sign_in);
        Ok(())
    }

    /// Take its session out of the keychain. What cannot be removed stays as good as nothing once
    /// the instance ended the session.
    pub(crate) fn forget(&self, sign_in: &SignIn) {
        if let (Place::Keychain(name), Some(keychain)) = (&sign_in.place, &self.keychain) {
            let _ = keychain.remove(name);
        }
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
        let not_saved = |error: &io::Error| {
            let folder = self.folder.display();
            let message = format!("The sign-in cannot be saved in {folder}: {error}.");
            Problem::new("session_not_saved", message, next)
        };
        // Held until the end of this function.
        let _turn = self.turn().map_err(|error| not_saved(&error))?;
        let mut kept = self.read()?;
        let changed = change(&mut kept);
        let text = format!("{:#}\n", json!(kept));
        // Another command may read it at this moment, so it appears in one piece.
        let draft = self.folder.join(format!(".{FILE}"));
        let written = private(&draft).and_then(|mut file| {
            file.set_len(0)?;
            file.write_all(text.as_bytes())?;
            fs::rename(&draft, self.file())
        });
        written.map_err(|error| not_saved(&error))?;
        Ok(changed)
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

fn newest<T>(
    mut kept: impl Iterator<Item = T>,
    address: Option<&str>,
    of: fn(&T) -> &str,
) -> Option<T> {
    kept.find(|one| address.is_none_or(|address| of(one) == address))
}

/// A file that only this user can read, from its first moment on.
fn private(file: &Path) -> io::Result<File> {
    let mut options = File::options();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(file)
}
