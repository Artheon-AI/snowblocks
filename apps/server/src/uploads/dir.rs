//! Every operation below the root takes one name relative to an open directory.
//! A replaced mount, workspace or link cannot redirect an upload or an unlink.
use std::fs::File;
use std::io;
use std::path::Path;

use rustix::fs::{self, AtFlags, Dir, FileType, Mode, OFlags, RenameFlags};
use rustix::io::Errno;
use uuid::Uuid;

/// The operator may put a link here, to a bigger disk. Nothing below it is followed.
pub(super) fn root(path: &Path) -> io::Result<File> {
    Ok(fs::open(path, OFlags::DIRECTORY, Mode::empty())?.into())
}

pub(super) fn workspace(root: &File, id: Uuid) -> io::Result<File> {
    Ok(fs::openat(
        root,
        id.to_string(),
        OFlags::DIRECTORY | OFlags::NOFOLLOW,
        Mode::empty(),
    )?
    .into())
}

pub(super) fn regular(dir: &File, name: &str) -> io::Result<File> {
    let file: File = fs::openat(
        dir,
        name,
        OFlags::NOFOLLOW | OFlags::NONBLOCK,
        Mode::empty(),
    )?
    .into();
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("Not a regular file"));
    }
    Ok(file)
}

pub(super) fn entries(
    dir: &File,
    mut visit: impl FnMut(&str, FileType) -> io::Result<()>,
) -> io::Result<()> {
    for entry in Dir::read_from(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        if matches!(name.to_bytes(), b"." | b"..") {
            continue;
        }
        let stat = match fs::statat(dir, name, AtFlags::SYMLINK_NOFOLLOW) {
            Err(Errno::NOENT) => continue,
            result => result?,
        };
        visit(
            &name.to_string_lossy(),
            FileType::from_raw_mode(stat.st_mode),
        )?;
    }
    Ok(())
}

pub(super) fn canonical(name: &str) -> Option<Uuid> {
    Uuid::try_parse(name)
        .ok()
        .filter(|id| id.to_string() == name)
}

/// Give a file another name, unless something has that name.
pub(super) fn rename(from: &File, name: &str, to: &File, new: &str) -> io::Result<()> {
    match fs::renameat_with(from, name, to, new, RenameFlags::NOREPLACE) {
        // Some disks, such as older ZFS, cannot do it in one step.
        Err(error) if [Errno::INVAL, Errno::NOSYS, Errno::NOTSUP].contains(&error) => {
            link(from, name, to, new)
        }
        done => Ok(done?),
    }
}

/// The same in two steps. If it ends between them, the content has both names.
fn link(from: &File, name: &str, to: &File, new: &str) -> io::Result<()> {
    fs::linkat(from, name, to, new, AtFlags::empty())?;
    if let Err(error) = fs::unlinkat(from, name, AtFlags::empty()) {
        fs::unlinkat(to, new, AtFlags::empty())?;
        return Err(error.into());
    }
    Ok(())
}

/// A temporary name and its lock live through cancellation, including during a blocking write.
pub(super) struct Temporary {
    dir: File,
    name: String,
}

impl Temporary {
    pub(super) fn create(dir: &File, prefix: &str) -> io::Result<(Self, File)> {
        let name = format!(
            "{prefix}{}",
            crate::platform::secret().map_err(io::Error::other)?
        );
        let dir = dir.try_clone()?;
        let file: File = fs::openat(
            &dir,
            &name,
            OFlags::CREATE | OFlags::EXCL | OFlags::WRONLY,
            Mode::RUSR | Mode::WUSR,
        )?
        .into();
        let temp = Self { dir, name };
        file.try_lock()?;
        Ok((temp, file))
    }

    pub(super) fn publish(mut self, to: &File, name: &str) -> io::Result<()> {
        rename(&self.dir, &self.name, to, name)?;
        self.name.clear();
        if let Err(error) = to.sync_all().and_then(|()| self.dir.sync_all()) {
            // Still under the folder lock, before the upload can be claimed.
            fs::unlinkat(to, name, AtFlags::empty())?;
            return Err(error);
        }
        Ok(())
    }
}

impl Drop for Temporary {
    fn drop(&mut self) {
        if !self.name.is_empty() {
            let _ = fs::unlinkat(&self.dir, &self.name, AtFlags::empty());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_gets_another_name_and_never_the_name_of_another() {
        for rename in [rename, link] {
            let dir = tempfile::tempdir().unwrap();
            let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).ok();
            for name in ["a", "b"] {
                std::fs::write(dir.path().join(name), name).unwrap();
            }
            let root = root(dir.path()).unwrap();
            let taken = rename(&root, "a", &root, "b").unwrap_err();
            assert_eq!(taken.kind(), io::ErrorKind::AlreadyExists);
            assert_eq!((read("a"), read("b")), (Some("a".into()), Some("b".into())));
            rename(&root, "a", &root, "c").unwrap();
            assert_eq!((read("a"), read("c")), (None, Some("a".into())));
        }
    }
}
