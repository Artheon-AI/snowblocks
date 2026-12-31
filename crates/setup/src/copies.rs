//! Copies of the whole database, which an update makes before it lets a new version change it.
//! They are only for going back. They are on the same disk, so they help against nothing else.
//!
//! A copy has its name only once all of it is saved. Going back moves it to the place of the
//! database, and does not copy it once more. So as long as it is there it is the data from before,
//! and once it is gone it was put back. Whoever goes back a second time does no harm.
use std::fs;
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use snowblocks_release::Version;

use crate::Problem;
use crate::files::{inside, remove, sync_folder};
use crate::steps::finish;
use crate::system::{Layout, System, Who};

/// A copy is called `postgres.before-0.1.0-1766650000`, with the version that made the data and
/// the time.
const COPY: &str = "postgres.before-";
const UNFINISHED: &str = "postgres.copying";
/// What the new version made of the database, until the one from before is in its place.
const FAILED: &str = "postgres.failed";

/// So many stay, for so long.
const KEPT: usize = 2;
pub const KEPT_FOR: Duration = Duration::from_hours(14 * 24);

pub(crate) fn name(version: &Version, now: u64) -> String {
    format!("{COPY}{version}-{now}")
}

/// When this copy was made, if it is one.
fn made(name: &str) -> Option<u64> {
    let (version, time) = name.strip_prefix(COPY)?.rsplit_once('-')?;
    Version::parse(version).ok()?;
    time.parse().ok()
}

/// All copies, the newest first.
fn all(layout: &Layout) -> io::Result<Vec<(u64, PathBuf)>> {
    let found = inside(&layout.data)?.into_iter();
    let mut found: Vec<_> = found
        .filter_map(|(name, path)| Some((made(&name)?, path)))
        .collect();
    found.sort_unstable();
    found.reverse();
    Ok(found)
}

/// All that people would lose if it was deleted, some of which may not be there: the database,
/// files, certificates, the copies and what an update that failed left behind.
pub(crate) fn with_data(layout: &Layout) -> Vec<PathBuf> {
    let copies = all(layout).unwrap_or_default().into_iter();
    let copies = copies.map(|(_, path)| path).chain(leftovers(layout));
    [layout.database(), layout.files(), layout.web()]
        .into_iter()
        .chain(copies)
        .collect()
}

fn leftovers(layout: &Layout) -> impl Iterator<Item = PathBuf> {
    [UNFINISHED, FAILED]
        .map(|name| layout.data.join(name))
        .into_iter()
}

/// How much space the database takes. Changes nothing.
///
/// # Errors
/// Refuses one that is in several places or a disk of its own, because then a copy would not be
/// all of it, or could not take its place.
pub(crate) fn size(layout: &Layout) -> Result<u64, Problem> {
    let database = layout.database();
    let refused = |what: String| {
        Problem::new(
            "database_elsewhere",
            format!("{what}, so an update could not go back to it."),
            format!(
                "Put the database back into {}. To keep it on another disk, give that disk to the \
                 whole folder around it.",
                database.display()
            ),
        )
    };
    let failed = |error| Problem::failed("Looking at the database", error);
    let found = database.symlink_metadata().map_err(failed)?;
    let around = fs::metadata(&layout.data).map_err(failed)?;
    if found.is_symlink() || found.dev() != around.dev() {
        return Err(refused(format!("{} is another place", database.display())));
    }
    let mut size = 0;
    let mut folders = vec![database.clone()];
    // The database runs, so it can remove any of them in the meantime.
    let is_gone = |error: &io::Error| error.kind() == io::ErrorKind::NotFound;
    while let Some(folder) = folders.pop() {
        let entries = match fs::read_dir(&folder) {
            Err(error) if is_gone(&error) && folder != database => continue,
            entries => entries.map_err(failed)?,
        };
        for entry in entries {
            let entry = entry.map_err(failed)?;
            let found = match entry.metadata() {
                Err(error) if is_gone(&error) => continue,
                found => found.map_err(failed)?,
            };
            if found.is_symlink() || found.dev() != around.dev() {
                let path = entry.path();
                return Err(refused(format!("{} leads elsewhere", path.display())));
            }
            if found.is_dir() {
                folders.push(entry.path());
            }
            size += found.len().next_multiple_of(4096);
        }
    }
    Ok(size)
}

/// Copy the database, which has to be stopped.
pub(crate) fn make(system: &dyn System, name: &str) -> Result<(), Problem> {
    let layout = system.layout();
    let what = "Copying the database";
    let failed = |error: io::Error| Problem::failed(what, error);
    let new = layout.data.join(UNFINISHED);
    remove(&new).map_err(failed)?;
    fs::create_dir(&new).map_err(failed)?;
    system.hand_over(&new, Who::Database).map_err(failed)?;
    finish(what, system.copy(&layout.database(), &new).output())?;
    settle(&new).map_err(failed)?;
    fs::rename(&new, layout.data.join(name)).map_err(failed)?;
    sync_folder(&layout.data).map_err(failed)
}

/// Whether everything in a folder is saved, also if the power goes now.
pub(crate) fn settle(folder: &Path) -> io::Result<()> {
    #[cfg(target_os = "linux")]
    return Ok(rustix::fs::syncfs(fs::File::open(folder)?)?);
    // There is no such thing for one disk, and `sync` does not wait. What a program saved is with
    // the disk afterwards, and whoever saves the next step waits until the disk has written it.
    #[cfg(not(target_os = "linux"))]
    {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() {
                settle(&entry.path())?;
            } else if kind.is_file() {
                rustix::fs::fsync(fs::File::open(entry.path())?)?;
            }
        }
        Ok(rustix::fs::fsync(fs::File::open(folder)?)?)
    }
}

/// Let the copy take the place of the database, which has to be stopped. If it is gone, that was
/// done before.
pub(crate) fn put_back(layout: &Layout, name: &str) -> Result<(), Problem> {
    let copy = layout.data.join(name);
    let put = || {
        match copy.symlink_metadata() {
            // The run before may have stopped before this was saved.
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return sync_folder(&layout.data);
            }
            found => found?,
        };
        let database = layout.database();
        let failed = layout.data.join(FAILED);
        // Not there if this was stopped between the two.
        if database.symlink_metadata().is_ok() {
            remove(&failed)?;
            fs::rename(&database, &failed)?;
        }
        fs::rename(&copy, &database)?;
        sync_folder(&layout.data)
    };
    put().map_err(|error| Problem::failed("Putting the database back", error))
}

/// Remove what is no copy. Not if it could be all that is left, because somebody removed the rest.
pub(crate) fn tidy_failed(layout: &Layout) -> io::Result<()> {
    if layout.database().symlink_metadata().is_err() {
        return Ok(());
    }
    leftovers(layout).try_for_each(|path| remove(&path))
}

/// Remove what nobody needs any more. Never while an update is unfinished.
pub(crate) fn tidy(layout: &Layout, now: u64) -> io::Result<()> {
    tidy_failed(layout)?;
    for (at, (made, path)) in all(layout)?.into_iter().enumerate() {
        // One from the future is of a clock that was wrong, so its age is unknown.
        if at >= KEPT || now.saturating_sub(made) > KEPT_FOR.as_secs() {
            remove(&path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_says_when_it_was_made() {
        let name = name(&Version::new(0, 1, 0), 1_766_650_000);
        assert_eq!(name, "postgres.before-0.1.0-1766650000");
        assert_eq!(made(&name), Some(1_766_650_000));
        assert_eq!(made("postgres.before-1.0.0-beta.1-7"), Some(7));
        for other in ["postgres", "postgres.before-", "postgres.before-mine-7"] {
            assert_eq!(made(other), None, "{other}");
        }
    }

    #[test]
    fn a_copy_is_back_only_once_that_is_saved() {
        use std::os::unix::fs::PermissionsExt;
        let place = std::env::temp_dir().join(format!("snowblocks-back-{}", std::process::id()));
        let layout = Layout {
            programs: place.join("programs"),
            data: place.clone(),
            settings: place.join("settings"),
            socket: place.join("run"),
            whole: None,
        };
        for (name, text) in [("postgres", "new"), ("copy", "old"), ("files", "file")] {
            fs::create_dir_all(place.join(name)).unwrap();
            fs::write(place.join(name).join("data"), text).unwrap();
        }
        let allow = |mode| fs::set_permissions(&place, fs::Permissions::from_mode(mode)).unwrap();
        // Whoever cannot even look does not know that it is gone.
        allow(0o000);
        assert!(put_back(&layout, "copy").is_err());
        // Names can change here, and nobody can save which ones. A disk that fails is like this.
        allow(0o300);
        for _ in 0..2 {
            assert!(put_back(&layout, "copy").is_err());
        }
        allow(0o700);
        put_back(&layout, "copy").unwrap();
        let data = fs::read_to_string(layout.database().join("data"));
        assert_eq!(data.unwrap(), "old");
        let files = place.join("files");
        assert_eq!(fs::read_to_string(files.join("data")).unwrap(), "file");
        assert!(with_data(&layout).contains(&files));
        fs::remove_dir_all(&place).unwrap();
    }
}
