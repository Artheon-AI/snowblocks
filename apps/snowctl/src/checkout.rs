//! The checkout this runs in: its files, its database and whether it was seeded.
use std::path::{Path, PathBuf};
use std::{fs, io};

use serde_json::Value;

use crate::outcome::Problem;

/// Settings of an instance that people work with. Reset has the same list, in `scripts/local.ts`.
const REAL: [&str; 2] = ["SNOWBLOCKS_DATABASE_SOCKET", "SNOWBLOCKS_PUBLIC_ORIGIN"];

pub(crate) struct Checkout {
    root: Option<PathBuf>,
    /// Where snowctl keeps its files.
    pub(crate) folder: PathBuf,
}

impl Checkout {
    pub(crate) fn here() -> Result<Self, Problem> {
        let root = std::env::current_dir().ok().and_then(|place| {
            let mut above = place.ancestors();
            above
                .find(|folder| folder.join(".git").exists())
                .map(PathBuf::from)
        });
        let beside = || root.as_ref().map(|root| root.join(".data/snowctl"));
        let folder = set("SNOWCTL_DIR").map(PathBuf::from).or_else(beside);
        let folder = folder.ok_or_else(|| {
            Problem::new(
                "no_checkout",
                "This folder is not in a Snowblocks checkout.",
                "Run it inside one, with just snowctl.",
            )
        })?;
        Ok(Self { root, folder })
    }

    pub(crate) fn root(&self) -> &Path {
        self.root.as_deref().unwrap_or(&self.folder)
    }

    /// Where the database of this checkout listens, if it runs.
    pub(crate) fn socket(&self) -> Option<PathBuf> {
        if let Some(socket) = set("SNOWBLOCKS_DATABASE_SOCKET") {
            return Some(socket.into());
        }
        let running = self.root.as_ref()?.join(".data/postgres/postmaster.pid");
        // PostgreSQL writes the folder of its socket in the fifth line.
        let running = fs::read_to_string(running).ok()?;
        running.lines().nth(4).map(PathBuf::from)
    }

    /// Refuse what belongs to people before anything is touched, whether the settings here say so
    /// or those that the running server was started with.
    pub(crate) fn only_for_development(&self) -> Result<(), Problem> {
        let why = match REAL.into_iter().find(|name| set(name).is_some()) {
            Some(name) => format!("{name} is set"),
            None if self.runs_as_real() => {
                "The server was started with the settings of one".to_owned()
            }
            None => return Ok(()),
        };
        Err(Problem::new(
            "real_instance",
            format!("{why}, so this may be a real instance. Nothing was touched."),
            "Seed only an instance for development, started without these settings.",
        ))
    }

    /// What `scripts/local.ts` wrote down when it started.
    fn runs_as_real(&self) -> bool {
        let Some(root) = &self.root else { return false };
        let Ok(records) = fs::read_dir(root.join(".data/running")) else {
            return false;
        };
        records
            .filter_map(|record| fs::read(record.ok()?.path()).ok())
            .filter_map(|record| serde_json::from_slice::<Value>(&record).ok())
            .any(|record| record["real"] == true)
    }

    /// Which installation was seeded from here and holds everything the seed has.
    pub(crate) fn seeded(&self) -> Option<String> {
        fs::read_to_string(self.note()).ok()
    }

    pub(crate) fn remember_seed(&self, instance: &str) -> io::Result<()> {
        fs::create_dir_all(&self.folder)?;
        fs::write(self.note(), instance)
    }

    fn note(&self) -> PathBuf {
        self.folder.join("seeded")
    }
}

/// An empty setting is none.
fn set(name: &str) -> Option<String> {
    snowblocks_local::env(name).filter(|value| !value.is_empty())
}
