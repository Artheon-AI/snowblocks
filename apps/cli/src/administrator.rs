//! Changing the system of this machine, which only its administrator may. The program looks and
//! asks as whoever runs it, and then runs itself again with sudo.
use std::io::Error;
use std::os::unix::process::CommandExt;
use std::process::{Command as Process, Stdio};

use snowblocks_setup::System;

use crate::app::quoted;
use crate::outcome::Problem;

/// How this program gets to change the system.
pub(crate) enum Administrator {
    /// This one is, or everything here belongs to them.
    Already,
    WithoutPassword,
    WithPassword,
    /// There is no sudo.
    Nobody,
}

impl Administrator {
    pub(crate) fn find(system: &dyn System) -> Self {
        if !system.needs_administrator() || rustix::process::geteuid().is_root() {
            return Self::Already;
        }
        let mut asks = Process::new("sudo");
        asks.args(["-n", "true"]);
        asks.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        match asks.status() {
            Ok(status) if status.success() => Self::WithoutPassword,
            Ok(_) => Self::WithPassword,
            Err(_) => Self::Nobody,
        }
    }

    /// Stop here if this cannot work, before anybody is asked anything. `asks` says whether there
    /// is somebody to type a password, `why` what needs an administrator, and `words` are the
    /// command.
    pub(crate) fn check(&self, asks: bool, why: &str, words: &[String]) -> Result<(), Problem> {
        match self {
            Self::Already | Self::WithoutPassword => return Ok(()),
            Self::WithPassword if asks => return Ok(()),
            Self::WithPassword | Self::Nobody => {}
        }
        let next = "Run it as root, or with sudo as somebody who may use it.";
        // By its place, because sudo looks for programs elsewhere.
        let own = std::env::current_exe().unwrap_or_else(|_| "snowblocks".into());
        let words: Vec<_> = words.iter().map(|word| quoted(word)).collect();
        let command = format!(
            "sudo {} {}",
            quoted(&own.display().to_string()),
            words.join(" ")
        );
        Err(Problem::new("needs_administrator", why, next).with("next_command", command.into()))
    }

    /// Run this program with these words as an administrator, unless it is one already. Comes back
    /// only then, or if that does not work.
    pub(crate) fn take_over(&self, words: &[String], json: bool) -> Result<(), Problem> {
        if matches!(self, Self::Already) {
            return Ok(());
        }
        let failed = |error: Error| {
            Problem::new(
                "needs_administrator",
                format!("This program could not become an administrator: {error}."),
                "Run it as root.",
            )
        };
        let own = std::env::current_exe().map_err(failed)?;
        let mut sudo = Process::new("sudo");
        if matches!(self, Self::WithoutPassword) {
            sudo.arg("-n");
        }
        sudo.arg("env");
        // sudo forgets them. The last two say where this person has their sign-ins.
        for name in [
            "SNOWBLOCKS_RELEASES",
            "NO_COLOR",
            "SNOWBLOCKS_CONFIG_DIR",
            "XDG_CONFIG_HOME",
        ] {
            if let Ok(value) = std::env::var(name) {
                sudo.arg(format!("{name}={value}"));
            }
        }
        sudo.arg(own).args(words);
        if json {
            sudo.arg("--json");
        }
        Err(failed(sudo.exec()))
    }
}
