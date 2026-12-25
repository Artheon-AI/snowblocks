//! What the steps need from a system.
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{fs, io};

use serde::Deserialize;
use snowblocks_release::Version;

use crate::Problem;

/// The three programs that run. Each does it as an account of its own, if the system has such.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Who {
    /// PostgreSQL.
    Database,
    /// Snowblocks itself.
    Server,
    /// Caddy.
    Web,
}

/// A program that runs all the time and starts with the machine.
#[derive(Debug, Clone)]
pub struct Service {
    pub who: Who,
    pub program: PathBuf,
    pub arguments: Vec<String>,
    pub environment: Vec<(&'static str, String)>,
}

/// Where everything is.
#[derive(Debug, Clone)]
pub struct Layout {
    /// The programs of each version, which only an administrator changes.
    pub programs: PathBuf,
    pub data: PathBuf,
    /// Holds no secrets, so that everybody can see how the server is set up.
    pub settings: PathBuf,
    /// Where PostgreSQL has its socket.
    pub socket: PathBuf,
}

/// What a package of the server says about itself, as far as it matters here.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Installed {
    pub(crate) version: Version,
    pub(crate) postgres: String,
}

impl Layout {
    pub fn versions(&self) -> PathBuf {
        self.programs.join("versions")
    }

    /// A link to the version that runs. Services use only paths through it.
    pub fn current(&self) -> PathBuf {
        self.programs.join("current")
    }

    /// A program of the version that runs, such as `bin/snowblocks`.
    pub fn program(&self, name: &str) -> PathBuf {
        self.current().join(name)
    }

    pub fn database(&self) -> PathBuf {
        self.data.join("postgres")
    }

    /// The certificates, which should outlive everything but the data.
    pub fn web(&self) -> PathBuf {
        self.data.join("web")
    }

    pub fn setting(&self, name: &str) -> PathBuf {
        self.settings.join(name)
    }

    /// What was decided. While it is there, this machine has a server of ours.
    pub fn record(&self) -> PathBuf {
        self.setting("setup.json")
    }

    /// The version that runs here, if there is one.
    pub fn version(&self) -> Option<Version> {
        self.installed().map(|installed| installed.version)
    }

    pub(crate) fn installed(&self) -> Option<Installed> {
        let text = fs::read_to_string(self.program("release.json")).ok()?;
        serde_json::from_str(&text).ok()
    }

    /// Whether every program is where the services look for it.
    pub(crate) fn has_programs(&self) -> bool {
        self.installed().is_some()
            && [
                SERVER,
                "bin/snowblocks",
                "web/index.html",
                "postgres/bin/postgres",
                "caddy/caddy",
            ]
            .iter()
            .all(|name| self.program(name).is_file())
    }
}

pub(crate) const SERVER: &str = "bin/snowblocks-server";

/// What differs between systems.
pub trait System {
    fn layout(&self) -> &Layout;

    /// Whether a server can run here at all, whatever it needs. Changes nothing.
    ///
    /// # Errors
    /// Says what is missing or in the way.
    fn check(&self) -> Result<(), Problem>;

    /// Whether the system is new enough for the programs. Changes nothing.
    ///
    /// # Errors
    /// Says how old it is.
    fn check_age(&self, needs: &snowblocks_release::Needs) -> Result<(), Problem>;

    /// Whether something listens at this port, and its name if this program may know it.
    fn holds_port(&self, port: u16) -> Option<Option<String>>;

    /// The account that it runs as.
    fn account(&self, who: Who) -> String;

    /// Make the accounts, and give each its folder in the data.
    ///
    /// # Errors
    /// Says what the system refused.
    fn prepare(&self) -> Result<(), Problem>;

    /// A command that runs as this account.
    fn run_as(&self, who: Who, program: &Path) -> Command;

    /// Give a folder and all in it to this account, and nobody else.
    ///
    /// # Errors
    /// Says what the system refused.
    fn hand_over(&self, folder: &Path, who: Who) -> io::Result<()>;

    /// Make this service what it should be, and start it with the machine from now on. It runs
    /// afterwards. One that ran as it should goes on, unless `anew` says that something it reads
    /// is another.
    ///
    /// # Errors
    /// Says what the system refused.
    fn serve(&self, service: &Service, anew: bool) -> Result<(), Problem>;

    /// End this service and forget it. There may be none.
    ///
    /// # Errors
    /// Says what the system refused.
    fn end(&self, who: Who) -> Result<(), Problem>;

    fn runs(&self, who: Who) -> bool;

    /// How a person reads what the service says.
    fn log(&self, who: Who) -> String;
}
