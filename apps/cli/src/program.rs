//! What the released program and our own do differently. Everything else is shared.
use std::pin::Pin;

use crate::app::App;
use crate::outcome::Problem;

/// Someone whom the instance knows by the cookie of their session.
#[derive(Clone)]
pub struct Caller {
    pub name: String,
    pub cookie: String,
    /// The name of the option that chooses them in a command. None for whoever is signed in.
    pub option: Option<&'static str>,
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

/// One of the two programs: where its instance is, and whose session its commands use.
pub trait Program {
    fn words(&self) -> &'static Words;

    /// The instance, when the command does not name one.
    ///
    /// # Errors
    /// Says that it is not clear which one is meant.
    fn address(&self) -> Result<String, Problem>;

    /// Who runs the command. None if that is nobody the instance knows, which some operations
    /// allow.
    fn caller<'a>(&'a self, app: &'a App<'_>) -> Pending<'a, Option<Caller>>;

    /// Keep a session that just began.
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
            nobody_acts: "This program cannot sign in yet. It runs what needs no account.",
            session_ended: "The session ended or the account is another one. Sign in again.",
            someone_else: "Ask someone who may.",
        }
    }

    fn address(&self) -> Result<String, Problem> {
        snowblocks_local::env("SNOWBLOCKS_API_URL")
            .filter(|url| !url.is_empty())
            .ok_or_else(|| {
                Problem::new(
                    "no_address",
                    "It is not clear which instance you mean.",
                    "Name it with --url or SNOWBLOCKS_API_URL.",
                )
            })
    }

    /// Nobody, until this program can sign in and keep a session.
    fn caller<'a>(&'a self, _app: &'a App<'_>) -> Pending<'a, Option<Caller>> {
        Box::pin(async { Ok(None) })
    }

    fn keep(&self, _app: &App<'_>, _name: &str, _cookie: &str) -> Result<(), Problem> {
        Err(Problem::new(
            "session_not_saved",
            "The app did it and began a session, which this program cannot keep yet.",
            "End the session in the app, under Settings.",
        ))
    }
}
