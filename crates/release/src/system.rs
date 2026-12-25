//! Whether a program that was downloaded works on this system, before it takes the place of
//! another.
use std::fs;
use std::io;
use std::path::Path;
use std::process::{Command, Stdio};

use semver::Version;

use crate::Refusal;
use crate::list::{Needs, Release};

/// Only a Mac has to be asked. A program for another Linux does not start, which `try_out` sees.
pub fn check(release: &Release, needs: &Needs) -> Result<(), Refusal> {
    let Some(needed) = needs.macos.as_ref().filter(|_| cfg!(target_os = "macos")) else {
        return Ok(());
    };
    let said = Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()?;
    let found = String::from_utf8_lossy(&said.stdout).trim().to_owned();
    if is_enough(&found, needed) {
        return Ok(());
    }
    Err(Refusal::SystemTooOld {
        version: release.version.clone(),
        needed: needed.clone(),
        found,
    })
}

fn is_enough(found: &str, needed: &str) -> bool {
    let parts = |version: &str| -> Vec<u32> {
        let numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
        numbers.collect()
    };
    parts(found) >= parts(needed)
}

/// Ask a program for its version, which all of ours say and do nothing else.
pub fn try_out(program: &Path, version: &Version) -> Result<(), Refusal> {
    let mut asks = Command::new(program);
    asks.arg("--version").stdin(Stdio::null());
    let said = asks.output().ok().filter(|said| said.status.success());
    let said = said.map(|said| String::from_utf8_lossy(&said.stdout).trim().to_owned());
    if said.is_some_and(|said| said == format!("snowblocks {version}")) {
        return Ok(());
    }
    Err(Refusal::DoesNotStart(version.clone()))
}

/// Wait until everything in a folder is on the disk.
pub fn save(folder: &Path) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_dir() {
            save(&entry.path())?;
        } else if kind.is_file() {
            fs::File::open(entry.path())?.sync_all()?;
        }
    }
    fs::File::open(folder)?.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_newer_system_is_enough_and_an_older_one_is_not() {
        assert!(is_enough("15.0", "15.0"));
        assert!(is_enough("26.1.2", "15.0"));
        assert!(is_enough("15.10", "15.9"));
        assert!(!is_enough("14.7.1", "15.0"));
    }
}
