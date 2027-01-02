//! Sets up a server and looks after it: Snowblocks, a PostgreSQL of its own and, if others open it
//! directly, Caddy.
//!
//! - `look` finds out whether this can work here, and changes nothing.
//! - `steps` installs. Every step can be repeated: it does what is missing and leaves the rest. So
//!   a setup that was stopped goes on when it runs again, and a finished one is repaired.
//! - `care` looks after what they installed: how it is, start and stop, and removing it.
//! - `update` brings the newest version, or gets the old one back. `progress` says how far it is, and
//!   `copies` are what it goes back to.
//! - `system` is what the steps need from a system. `linux` does it with systemd, and `mac` with
//!   `launchd` and `mac_accounts`. The steps never ask which system it is.
//! - `plan` is what a person decided, which is saved beside the settings.
//! - `files` is what goes into the settings of PostgreSQL and Caddy, and `reach` asks whether the
//!   result answers. `tailscale` lets the network of somebody's own devices reach it.
//! - `remnant` starts the database of one person, also after a power cut.
//!
//! It says nothing to anybody itself. A [`Problem`] and a [`Step`] are for whoever does.
mod care;
mod copies;
mod files;
mod launchd;
mod linux;
mod look;
mod mac;
mod mac_accounts;
mod plan;
mod progress;
mod reach;
mod remnant;
mod steps;
mod system;
mod tailscale;
mod update;

use std::fmt;

pub use care::{
    Administrator, Left, Part, Status, Trouble, WayOut, administrators, has_data, let_start,
    recover, set_up, start, starts_by_itself, status, stop, uninstall,
};
pub use copies::KEPT_FOR;
pub use linux::Linux;
pub use look::{Found, How, check_ports, look, suggested};
pub use mac::Mac;
pub use plan::{Connect, DEFAULT_PORT, Plan};
pub use progress::{Reason, Stage, Update};
pub use reach::{ADDRESS_SERVICE, ask_for_address, is_public, own_address};
pub use remnant::started_by_launchd;
pub use snowblocks_release::Version;
pub use steps::{Done, LINK_WORKS_FOR, Step, go_on_without_files, install, link};
pub use system::{Kind, Layout, Service, State, System, Updater, Who};
pub use tailscale::{HTTPS, address as tailscale_address};
pub use update::{SWITCH, UPDATER, WORK, last_update, switch, update, work};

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

    /// There is something with our name that setup did not make.
    fn other_installation(found: &[String]) -> Self {
        Self::new(
            "other_installation",
            format!(
                "Something else that is called Snowblocks is on this machine: {}.",
                found.join(", ")
            ),
            "Setup did not make it and does not touch it. Move it away if you do not need it, then \
             run setup again.",
        )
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

/// A name for a server that belongs to the person who runs this, on a Mac. It needs no
/// administrator, starts when they log in and is in a folder of their home with that name.
pub const OWN_SERVER: &str = "SNOWBLOCKS_OWN_SERVER";

/// The system that this program runs on.
///
/// # Errors
/// Says that nobody can set up a server on it.
pub fn this_system() -> Result<Box<dyn System>, Problem> {
    if cfg!(target_os = "linux") {
        return Ok(Box::new(Linux::default()));
    }
    if cfg!(target_os = "macos") {
        let Some(label) = std::env::var_os(OWN_SERVER) else {
            return Ok(Box::new(Mac::default()));
        };
        return match (label.to_str(), std::env::home_dir()) {
            (Some(label), Some(home)) if is_label(label) => {
                Ok(Box::new(Mac::for_person(label, &home)))
            }
            _ => Err(Problem::new(
                "invalid_name",
                format!("{OWN_SERVER} is not a name for a server of your own."),
                "Use small letters, digits, dots and dashes, such as com.example.snowblocks.",
            )),
        };
    }
    Err(Problem::new(
        "unsupported_system",
        "Setup installs Snowblocks on Linux and on a Mac, and cannot do it on this system.",
        "Run it on a server with Debian 12, Ubuntu 24.04 or newer.",
    ))
}

/// It becomes the name of a folder and of services, so nothing in it may lead elsewhere.
fn is_label(label: &str) -> bool {
    let allowed = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
    label.contains('.')
        && label
            .split('.')
            .all(|part| !part.is_empty() && part.chars().all(allowed))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_of_ones_own_has_a_plain_name() {
        assert!(is_label("com.example.snowblocks-2"));
        for label in [
            "",
            "snowblocks",
            "..",
            "com..example",
            "com.example/..",
            "com.Example",
        ] {
            assert!(!is_label(label), "{label}");
        }
    }
}
