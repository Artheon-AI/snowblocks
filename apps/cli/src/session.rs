//! The session of whoever signed in with `login`, and the file that keeps it for later commands.
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::PathBuf;

use serde_json::{Value, json};

use crate::app::App;
use crate::outcome::Problem;
use crate::program::Caller;

/// What shows the instance who asks. It opens the account, so it is never printed.
#[derive(Clone)]
pub enum Session {
    /// What a browser would send, as `name=value`.
    Cookie(String),
    /// What `login` collects. The instance knows by it that no browser asks.
    Token(String),
}

/// Someone who signed in, and where. It belongs to this address and to the instance that was
/// there, and to nothing else.
pub(crate) struct SignIn {
    pub(crate) address: String,
    pub(crate) instance_id: String,
    pub(crate) username: String,
    pub(crate) token: String,
}

/// Where a program keeps one sign-in.
pub struct Store {
    folder: PathBuf,
}

const FILE: &str = "session.json";

impl Store {
    pub const fn at(folder: PathBuf) -> Self {
        Self { folder }
    }

    /// In the settings of whoever runs this.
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
        folder.map(Self::at).ok_or_else(|| {
            Problem::new(
                "no_settings_folder",
                "There is no home folder to keep a sign-in in.",
                "Name a folder with SNOWBLOCKS_CONFIG_DIR.",
            )
        })
    }

    pub(crate) fn read(&self) -> Result<Option<SignIn>, Problem> {
        let file = self.folder.join(FILE);
        let unreadable = |why: &str| {
            Problem::new(
                "session_unreadable",
                format!("The sign-in in {} cannot be read: {why}.", file.display()),
                "Make the file readable for yourself, or sign in again.",
            )
        };
        let text = match fs::read_to_string(&file) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(unreadable(&error.to_string())),
        };
        let kept: Value =
            serde_json::from_str(&text).map_err(|_| unreadable("it is something else"))?;
        let text = |name: &str| {
            let value = kept[name].as_str().map(ToOwned::to_owned);
            value.ok_or_else(|| unreadable("a part of it is missing"))
        };
        Ok(Some(SignIn {
            address: text("address")?,
            instance_id: text("instance_id")?,
            username: text("username")?,
            token: text("token")?,
        }))
    }

    /// Find out whether something can be kept here, before anyone is asked to allow it.
    pub(crate) fn prepare(&self) -> Result<(), Problem> {
        let draft = self.draft("");
        let tried = draft.and_then(fs::remove_file);
        tried.map_err(|error| self.not_saved(&error, "Make it writable, then sign in."))
    }

    pub(crate) fn keep(&self, sign_in: &SignIn) -> Result<(), Problem> {
        let SignIn {
            address,
            instance_id,
            username,
            token,
        } = sign_in;
        let text = json!({
            "address": address, "instance_id": instance_id, "username": username, "token": token,
        });
        // Another command may read it at this moment, so it appears in one piece.
        let draft = self.draft(&format!("{text:#}\n"));
        let saved = draft.and_then(|draft| fs::rename(draft, self.folder.join(FILE)));
        saved.map_err(|error| {
            let next = "The session began. End it in the app, under Settings, and sign in again \
                        when the folder is writable.";
            self.not_saved(&error, next)
        })
    }

    /// A file beside the real one that only this user can read, from its first moment on.
    fn draft(&self, text: &str) -> io::Result<PathBuf> {
        let mut folder = fs::DirBuilder::new();
        folder.recursive(true);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            std::os::unix::fs::DirBuilderExt::mode(&mut folder, 0o700);
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        }
        folder.create(&self.folder)?;
        let draft = self.folder.join(format!(".{FILE}-{}", std::process::id()));
        // One of a command that was cut off.
        let _ = fs::remove_file(&draft);
        options.open(&draft)?.write_all(text.as_bytes())?;
        Ok(draft)
    }

    fn not_saved(&self, error: &io::Error, next: &str) -> Problem {
        let folder = self.folder.display();
        let message = format!("The sign-in cannot be saved in {folder}: {error}.");
        Problem::new("session_not_saved", message, next)
    }
}

/// Whoever signed in with `login`, if that was at the instance that this command is for.
///
/// # Errors
/// Fails if the instance there is another one by now. The session is not sent to it.
pub async fn signed_in(app: &App<'_>, store: &Store) -> Result<Option<Caller>, Problem> {
    let Some(kept) = store.read()? else {
        return Ok(None);
    };
    if kept.address != app.origin() {
        return Ok(None);
    }
    if app.identity().await? != kept.instance_id {
        return Err(Problem::new(
            "other_instance",
            format!(
                "Another instance answers at {} now, so your session was not sent to it.",
                app.origin()
            ),
            format!(
                "Sign in there with {} login {}.",
                app.words().name,
                app.origin()
            ),
        ));
    }
    Ok(Some(Caller {
        name: kept.username,
        session: Session::Token(kept.token),
        option: None,
    }))
}
