//! Every operation below the root takes one name relative to an open directory.
//! A replaced mount, workspace or link cannot redirect an upload or an unlink.
use std::fs::File;
use std::io;
use std::path::Path;

use rustix::fs::{self, AtFlags, Dir, FileType, Mode, OFlags, RenameFlags};
use uuid::Uuid;

pub(super) fn root(path: &Path) -> io::Result<File> {
    Ok(fs::open(path, OFlags::DIRECTORY | OFlags::NOFOLLOW, Mode::empty())?.into())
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
            Err(rustix::io::Errno::NOENT) => continue,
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
        fs::renameat_with(&self.dir, &self.name, to, name, RenameFlags::NOREPLACE)?;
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
