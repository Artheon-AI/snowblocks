//! What the released program and our own do differently. Everything else is shared.
use std::pin::Pin;

use snowblocks_local::levels;
use snowblocks_setup::System;

use crate::app::App;
use crate::outcome::Problem;
use crate::session::{Session, signed_in};
use crate::store::{KeptIn, Store};

/// Someone whom the instance knows by their session.
#[derive(Clone)]
pub struct Caller {
    pub name: String,
    pub session: Session,
    /// The name of the option that chooses them in a command. None for whoever is signed in.
    pub option: Option<&'static str>,
    /// Where the session is.
    pub kept_in: KeptIn,
}

/// What each program advises. An answer that says what to do next takes it from here.
pub struct Words {
    /// What someone types before a command.
    pub name: &'static str,
    pub nothing_answers: &'static str,
    pub nobody_acts: &'static str,
    pub session_ended: &'static str,
    pub someone_else: &'static str,
}

pub type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, Problem>> + 'a>>;

/// One of the two programs: which instance it belongs to, and whose session its commands use.
pub trait Program: Sync {
    fn words(&self) -> &'static Words;

    /// Which servers it fits.
    fn levels(&self) -> &'static levels::Client {
        &levels::Client::TODAY
    }

    /// The address of the instance that the program belongs to, if there is one. It comes before
    /// everything that is saved.
    ///
    /// # Errors
    /// Says that it is not clear which one that is.
    fn own_address(&self) -> Result<Option<String>, Problem> {
        Ok(None)
    }

    /// Where a browser opens the instance, if that is not the address of its API.
    fn page(&self, _app: &App<'_>) -> Option<String> {
        None
    }

    /// The system on which `setup` installs a server.
    ///
    /// # Errors
    /// Says that it cannot do it here.
    fn system(&self) -> Result<Box<dyn System>, Problem> {
        Ok(snowblocks_setup::this_system()?)
    }

    /// Who runs the command. None if that is nobody the instance knows, which some operations
    /// allow.
    fn caller<'a>(&'a self, app: &'a App<'_>) -> Pending<'a, Option<Caller>>;

    /// Where `login` keeps the session of whoever signs in.
    ///
    /// # Errors
    /// Says that there is no such place.
    fn store(&self) -> Result<Store, Problem>;

    /// Keep the cookie of a session that just began with a password or an invitation.
    ///
    /// # Errors
    /// Says that it could not be saved.
    fn keep(&self, app: &App<'_>, name: &str, cookie: &str) -> Result<(), Problem>;

    /// Others who may be asked for an ID that the caller is not told.
    fn others(&self, _app: &App<'_>, _except: Option<&str>) -> Vec<Caller> {
        Vec::new()
    }
}

/// The program that people install.
pub struct Released;

impl Program for Released {
    fn words(&self) -> &'static Words {
        &Words {
            name: "snowblocks",
            nothing_answers: "Check the address, and that Snowblocks runs there.",
            nobody_acts: "Sign in first, with snowblocks login ADDRESS.",
            session_ended: "The session ended or the account is another one. Sign in again with \
                            snowblocks login.",
            someone_else: "Ask someone who may.",
        }
    }

    fn caller<'a>(&'a self, app: &'a App<'_>) -> Pending<'a, Option<Caller>> {
        Box::pin(async move {
            match self.store() {
                Ok(store) => signed_in(app, &store).await,
                Err(_) => Ok(None),
            }
        })
    }

    fn store(&self) -> Result<Store, Problem> {
        Store::of_this_user()
    }

    fn keep(&self, _app: &App<'_>, _name: &str, _cookie: &str) -> Result<(), Problem> {
        Err(Problem::new(
            "session_not_saved",
            "Snowblocks did it and began a session, which this program does not keep.",
            "End it in the app, under Settings, You, and sign in with snowblocks login.",
        ))
    }
}
