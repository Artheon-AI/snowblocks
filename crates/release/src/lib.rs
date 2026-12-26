//! Gets the files of a release, and refuses everything that is not exactly what we released.
//!
//! Each release has a list of versions, `versions.json`, with the checksum of every file, and
//! beside it a signature in the format of Minisign. The public key is in the program. So nobody
//! who changes the files at their place, or on the way, can make a program take them. Setting up a
//! server, updating it, and the updates of the command line and the desktop app all get their files
//! here.
//!
//! `scripts/release` makes the files.
mod download;
mod list;
mod system;

use semver::Version as Semver;
use thiserror::Error;

pub use download::Releases;
pub use list::{File, Needs, Part, Release, System};

pub type Version = Semver;

/// Where our releases are. Programs know no other address.
pub const ADDRESS: &str = "https://github.com/Artheon-AI/snowblocks/releases";

/// Everybody can sign with this one, see `scripts/release/sign.ts`. A program that has it built in
/// is for tests, and `just check-publishable` refuses it.
const TEST_KEY: &str = "RWSA42nyT2aqqwibIZCic/ES0otCSnmELAKaY8fyHee9J5YanjIS30LC";

/// The public key that a list has to be signed with. It is decided when the program is built.
const KEY: &str = match option_env!("SNOWBLOCKS_RELEASE_KEY") {
    Some(key) => key,
    None => TEST_KEY,
};

/// Why nothing was taken from a release. Whatever was there before is as it was.
#[derive(Debug, Error)]
pub enum Refusal {
    #[error("Nothing answered where the releases are: {0}")]
    NoAnswer(String),
    #[error("The list of versions is not signed, so nothing in it can be trusted.")]
    Unsigned,
    #[error(
        "The signature of the list of versions is not by Snowblocks, or the list was changed after it was signed."
    )]
    WrongSignature,
    #[error("The list of versions cannot be read: {0}")]
    NotUnderstood(String),
    #[error(
        "The list of versions ends at {listed}, which is older than {running}, which runs here."
    )]
    Older { listed: Version, running: Version },
    #[error("Version {version} has no {part} for {system}.")]
    NoPackage {
        version: Version,
        part: Part,
        system: String,
    },
    #[error("Version {version} needs macOS {needed}, and this is {found}.")]
    SystemTooOld {
        version: Version,
        needed: String,
        found: String,
    },
    #[error("Version {0} does not start on this system.")]
    DoesNotStart(Version),
    #[error("{0} is not the file that was released. It was changed or damaged, and is deleted.")]
    Changed(String),
    #[error("The files could not be saved: {0}")]
    Disk(#[from] std::io::Error),
}
