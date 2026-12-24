//! The checkout this runs in: its files, its database and whether it was seeded.
use std::path::{Path, PathBuf};
use std::{fs, io};

use crate::outcome::Problem;

/// Settings of an instance that people work with. Reset has the same list, in `scripts/local.ts`.
const REAL: [&str; 2] = ["SNOWBLOCKS_DATABASE_SOCKET", "SNOWBLOCKS_PUBLIC_ORIGIN"];

/// Settings that say where the instance is.
const ADDRESS: [&str; 3] = ["SNOWBLOCKS_API_URL", "SNOWBLOCKS_HOST", "SNOWBLOCKS_PORT"];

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

    /// Whether `.env` says where the instance is and nobody read it. `just` does, and snowctl
    /// alone does not.
    pub(crate) fn has_an_unread_address(&self) -> bool {
        let settings = fs::read_to_string(self.root().join(".env")).unwrap_or_default();
        let mut lines = settings
            .lines()
            .filter(|line| !line.trim_start().starts_with('#'));
        lines.any(|line| {
            let unread = |name| line.contains(name) && std::env::var_os(name).is_none();
            ADDRESS.into_iter().any(unread)
        })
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
    /// or its database was ever started with them.
    pub(crate) fn only_for_development(&self) -> Result<(), Problem> {
        let why = match REAL.into_iter().find(|name| set(name).is_some()) {
            Some(name) => format!("{name} is set"),
            None if self.was_real() => "Its database was used with a public address".to_owned(),
            None => return Ok(()),
        };
        Err(Problem::new(
            "real_instance",
            format!("{why}, so this may be a real instance. Nothing was touched."),
            "Leave it as it is. Use another checkout for development.",
        ))
    }

    /// The mark that `scripts/local.ts` leaves in the database.
    fn was_real(&self) -> bool {
        let mark = |root: &PathBuf| root.join(".data/postgres/real-instance").exists();
        self.root.as_ref().is_some_and(mark)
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
