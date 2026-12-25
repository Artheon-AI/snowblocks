//! The signed list of versions.
use std::fmt;

use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde::Deserialize;

use crate::Refusal;

/// The one kind of list that this program can read. Fields may be added to it.
const FORMAT: u32 = 1;

/// One version, with its files for all systems.
#[derive(Debug, Clone, Deserialize)]
pub struct Release {
    pub version: Version,
    /// What is new for the people who use it, a sentence for each.
    #[serde(default)]
    pub notes: Vec<String>,
    pub files: Vec<File>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct File {
    pub part: Part,
    /// As text, because a later version may be for systems that this program does not know.
    pub system: String,
    pub name: String,
    pub size: u64,
    pub sha256: String,
    /// The space that it takes once it is unpacked.
    pub unpacked: u64,
    #[serde(default)]
    pub needs: Needs,
}

/// The oldest system that the programs in a file start on.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Needs {
    pub glibc: Option<String>,
    pub macos: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    /// The command line.
    Cli,
    /// The server with everything that it needs.
    Server,
    /// The desktop app.
    App,
    /// Something that this program does not know.
    #[serde(other)]
    Other,
}

impl fmt::Display for Part {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Cli => "command line",
            Self::Server => "server",
            Self::App => "desktop app",
            Self::Other => "such part",
        })
    }
}

/// What this program was built for, as the names of files say it.
#[derive(Debug, Clone, Copy)]
pub struct System;

impl fmt::Display for System {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let arch = match std::env::consts::ARCH {
            "aarch64" => "arm64",
            other => other,
        };
        write!(f, "{}-{arch}", std::env::consts::OS)
    }
}

impl Release {
    /// The file of this part for this system.
    ///
    /// # Errors
    /// Says that this version has none.
    pub fn file(&self, part: Part) -> Result<&File, Refusal> {
        let system = System.to_string();
        let fits = |file: &&File| file.part == part && file.system == system;
        self.files
            .iter()
            .find(fits)
            .ok_or_else(|| Refusal::NoPackage {
                version: self.version.clone(),
                part,
                system,
            })
    }
}

#[derive(Deserialize)]
struct Format {
    format: u32,
}

#[derive(Deserialize)]
struct List {
    versions: Vec<Release>,
}

/// Read the list, once it is known to be ours, and choose its newest version.
pub fn newest(
    key: &PublicKey,
    list: &[u8],
    signature: &str,
    running: &Version,
) -> Result<Release, Refusal> {
    if signature.trim().is_empty() {
        return Err(Refusal::Unsigned);
    }
    // Nothing of the list is looked at before this.
    let signature = Signature::decode(signature).map_err(|_| Refusal::WrongSignature)?;
    key.verify(list, &signature, false)
        .map_err(|_| Refusal::WrongSignature)?;

    let unreadable = |error: serde_json::Error| Refusal::NotUnderstood(error.to_string());
    let Format { format } = serde_json::from_slice(list).map_err(unreadable)?;
    if format != FORMAT {
        return Err(Refusal::NotUnderstood(format!(
            "it has the format {format}, and this program knows {FORMAT}"
        )));
    }
    let List { versions } = serde_json::from_slice(list).map_err(unreadable)?;
    let newest = versions
        .into_iter()
        .max_by(|a, b| a.version.cmp(&b.version))
        .ok_or_else(|| Refusal::NotUnderstood("it is empty".to_owned()))?;
    // An old list has a good signature too. Without this, it could bring back what was fixed.
    if newest.version < *running {
        return Err(Refusal::Older {
            listed: newest.version,
            running: running.clone(),
        });
    }
    Ok(newest)
}
