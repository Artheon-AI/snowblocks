//! Sets up a server and looks after it: Snowblocks, a PostgreSQL of its own and, if others open it
//! directly, Caddy.
//!
//! - `look` finds out whether this can work here, and changes nothing.
//! - `steps` installs. Every step can be repeated: it does what is missing and leaves the rest. So
//!   a setup that was stopped goes on when it runs again, and a finished one is repaired.
//! - `care` looks after what they installed: how it is, start and stop, and removing it.
//! - `system` is what the steps need from a system, and `linux` is the one that does it with
//!   systemd. The steps never ask which system it is.
//! - `plan` is what a person decided, which is saved beside the settings.
//! - `files` is what goes into the settings of PostgreSQL and Caddy, and `reach` asks whether the
//!   result answers.
//!
//! It says nothing to anybody itself. A [`Problem`] and a [`Step`] are for whoever does.
mod care;
mod files;
mod linux;
mod look;
mod plan;
mod reach;
mod steps;
mod system;

use std::fmt;

pub use care::{
    Administrator, Left, Part, Status, Trouble, WayOut, administrators, has_data, let_start,
    recover, set_up, start, starts_by_itself, status, stop, uninstall,
};
pub use linux::Linux;
pub use look::{Found, check_ports, look};
pub use plan::{Connect, DEFAULT_PORT, Plan};
pub use reach::{ADDRESS_SERVICE, ask_for_address, is_public, own_address};
pub use snowblocks_release::Version;
pub use steps::{Done, LINK_WORKS_FOR, Step, install, link};
pub use system::{Layout, Service, State, System, Who};

/// Why it does not go on.
#[derive(Debug, PartialEq, Eq)]
pub struct Problem {
    /// A short name for programs.
    pub error: &'static str,
    pub message: String,
    /// The way out.
    pub next: String,
    /// Something was changed before this. Running setup again goes on from there.
    pub begun: bool,
}

impl Problem {
    pub fn new(error: &'static str, message: impl Into<String>, next: impl Into<String>) -> Self {
        Self {
            error,
            message: message.into(),
            next: next.into(),
            begun: false,
        }
    }

    /// Something that nobody foresaw, with what the system said about it.
    fn failed(what: &str, why: impl fmt::Display) -> Self {
        let why = why.to_string();
        let why = why.trim().trim_end_matches('.');
        Self::new(
            "setup_failed",
            format!("{what} did not work: {why}."),
            "Correct what it names, then run setup again. It goes on from here and keeps all data.",
        )
    }
}

/// The way the command line says it.
impl From<Problem> for snowblocks_actions::outcome::Problem {
    fn from(problem: Problem) -> Self {
        Self::new(problem.error, problem.message, problem.next)
    }
}

/// The system that this program runs on.
///
/// # Errors
/// Says that nobody can set up a server on it.
pub fn this_system() -> Result<Box<dyn System>, Problem> {
    if cfg!(target_os = "linux") {
        return Ok(Box::new(Linux::default()));
    }
    Err(Problem::new(
        "unsupported_system",
        "Setup installs Snowblocks on Linux and cannot do it on this system yet.",
        "Run it on a server with Debian 12, Ubuntu 24.04 or newer.",
    ))
}
