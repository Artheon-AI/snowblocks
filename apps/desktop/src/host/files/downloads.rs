//! A name from a record is never an address on this machine.
use std::collections::HashMap;
use std::fs::{self, Metadata};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use super::Failure;

#[derive(Default)]
pub(super) struct Downloads(Mutex<HashMap<String, (PathBuf, Metadata)>>);

impl Downloads {
    pub(super) fn save(
        &self,
        folder: &Path,
        name: &str,
        content: &[u8],
        stopped: impl Fn() -> bool,
    ) -> Result<String, Failure> {
        let mut builder = tempfile::Builder::new();
        builder.prefix(".snowblocks-");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(fs::Permissions::from_mode(0o666));
        }
        let mut part = builder.tempfile_in(folder)?;
        part.write_all(content)?;
        #[cfg(any(target_os = "macos", windows))]
        mark(&part)?;
        part.as_file().sync_all()?;
        let identity = part.as_file().metadata()?;
        let name = snowblocks_actions::file::download_name(name);
        for number in 0.. {
            if stopped() {
                return Err(Failure::Stopped);
            }
            let candidate = numbered(name, number);
            let path = folder.join(&candidate);
            match part.persist_noclobber(&path) {
                Ok(_) => {
                    self.0
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .insert(candidate.clone(), (path, identity));
                    return Ok(candidate);
                }
                Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => {
                    part = error.file;
                }
                Err(_) => return Err(Failure::Storage),
            }
        }
        Err(Failure::Storage)
    }

    pub(super) fn path(&self, name: &str) -> Result<PathBuf, Failure> {
        let (path, saved) = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(name)
            .cloned()
            .ok_or(Failure::Blocked)?;
        let here = path.symlink_metadata()?;
        if !here.is_file() || here.len() != saved.len() {
            return Err(Failure::Storage);
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if (here.dev(), here.ino(), here.modified()?)
                != (saved.dev(), saved.ino(), saved.modified()?)
            {
                return Err(Failure::Storage);
            }
        }
        #[cfg(windows)]
        if here.created()? != saved.created()? {
            return Err(Failure::Storage);
        }
        Ok(path)
    }
}

fn numbered(name: &str, number: u32) -> String {
    if number == 0 {
        return name.to_owned();
    }
    let suffix = format!(" ({number})");
    let (stem, extension) = match name.rfind('.') {
        None | Some(0) => (name, ""),
        Some(i) => name.split_at(i),
    };
    let room = 255 - suffix.len();
    let extension = if extension.len() < room {
        extension
    } else {
        ""
    };
    let end = stem.floor_char_boundary(room - extension.len());
    format!("{}{suffix}{extension}", &stem[..end])
}

#[cfg(target_os = "macos")]
fn mark(part: &tempfile::NamedTempFile) -> io::Result<()> {
    use rustix::fs::{XattrFlags, fsetxattr};
    use std::time::{SystemTime, UNIX_EPOCH};

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    let value = format!("0083;{:08x};Snowblocks;", now.as_secs());
    fsetxattr(
        part.as_file(),
        "com.apple.quarantine",
        value.as_bytes(),
        XattrFlags::empty(),
    )?;
    Ok(())
}

#[cfg(windows)]
fn mark(part: &tempfile::NamedTempFile) -> io::Result<()> {
    let mut zone = part.path().as_os_str().to_owned();
    zone.push(":Zone.Identifier");
    fs::write(zone, b"[ZoneTransfer]\r\nZoneId=3\r\n")
}

/// Ask the file manager to select it. Never open the file, even as a fallback.
pub(super) fn reveal(path: &Path) -> Result<(), Failure> {
    use std::process::Command;

    #[cfg(target_os = "macos")]
    let status = Command::new("/usr/bin/open").arg("-R").arg(path).status()?;
    #[cfg(windows)]
    let status = Command::new("explorer.exe")
        .arg("/select,")
        .arg(path)
        .status()?;
    #[cfg(target_os = "linux")]
    let status = {
        let uri = tauri::Url::from_file_path(path).map_err(|()| Failure::Storage)?;
        Command::new("dbus-send")
            .args([
                "--session",
                "--print-reply",
                "--dest=org.freedesktop.FileManager1",
                "/org/freedesktop/FileManager1",
                "org.freedesktop.FileManager1.ShowItems",
            ])
            .arg(format!("array:string:{}", uri.as_str().replace(',', "%2C")))
            .arg("string:")
            .output()?
            .status
    };
    status.success().then_some(()).ok_or(Failure::Storage)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Arc;

    #[cfg(any(target_os = "macos", windows))]
    #[test]
    fn the_published_file_is_marked_as_from_the_internet() {
        let folder = tempfile::tempdir().unwrap();
        Downloads::default()
            .save(folder.path(), "offer", b"ok", || false)
            .unwrap();
        #[cfg(target_os = "macos")]
        {
            let mark = std::process::Command::new("/usr/bin/xattr")
                .args(["-p", "com.apple.quarantine"])
                .arg(folder.path().join("offer"))
                .output()
                .unwrap();
            assert!(mark.status.success() && mark.stdout.starts_with(b"0083;"));
        }
        #[cfg(windows)]
        {
            let zone = fs::read_to_string(folder.path().join("offer:Zone.Identifier")).unwrap();
            assert!(zone.contains("ZoneId=3"));
        }
    }

    #[test]
    fn a_taken_name_at_the_limit_still_gets_a_number() {
        let folder = tempfile::tempdir().unwrap();
        let downloads = Downloads::default();
        let name = format!("é{}.txt", "a".repeat(249));
        let save = || {
            downloads
                .save(folder.path(), &name, b"ok", || false)
                .unwrap()
        };
        assert_eq!(save(), name);
        assert!(save().ends_with(" (1).txt"));
    }

    #[test]
    fn simultaneous_downloads_keep_each_other_and_the_original() {
        let downloads = Arc::new(Downloads::default());
        let folder = tempfile::tempdir().unwrap();
        let original = folder.path().join("offer.pdf");
        fs::write(&original, b"original").unwrap();
        std::thread::scope(|scope| {
            let saves = [b"one", b"two"].map(|bytes| {
                let downloads = downloads.clone();
                let folder = &folder;
                scope.spawn(move || {
                    downloads
                        .save(folder.path(), "offer.pdf", bytes, || false)
                        .unwrap()
                })
            });
            let mut names = saves.map(|save| save.join().unwrap());
            for (name, bytes) in names.iter().zip([b"one", b"two"]) {
                let path = downloads.path(name).unwrap();
                assert_eq!(path, folder.path().join(name));
                assert_eq!(fs::read(&path).unwrap(), bytes);
                assert_eq!(
                    path.metadata().unwrap().permissions(),
                    original.metadata().unwrap().permissions()
                );
            }
            names.sort();
            assert_eq!(names, ["offer (1).pdf", "offer (2).pdf"]);
        });
        assert_eq!(fs::read(&original).unwrap(), b"original");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 3);
    }

    #[test]
    fn show_only_finds_a_file_saved_in_this_run() {
        let downloads = Downloads::default();
        let folder = tempfile::tempdir().unwrap();
        let save = |name| {
            downloads
                .save(folder.path(), name, b"ok", || false)
                .unwrap()
        };
        assert_eq!(save("../../x"), "download");
        assert_eq!(save("CON.pdf"), "download (1)");
        let file = folder.path().join("download");
        assert_eq!(downloads.path("download").unwrap(), file);
        fs::write(folder.path().join("other"), b"mine").unwrap();
        for name in ["other", "../download", file.to_str().unwrap()] {
            assert!(downloads.path(name).is_err());
        }
        assert!(Downloads::default().path("download").is_err());
        fs::rename(&file, folder.path().join("moved")).unwrap();
        assert!(downloads.path("download").is_err());
        #[cfg(unix)]
        std::os::unix::fs::symlink(folder.path().join("moved"), &file).unwrap();
        #[cfg(not(unix))]
        fs::write(&file, b"replacement").unwrap();
        assert!(downloads.path("download").is_err());
    }

    #[test]
    fn a_stop_before_publication_leaves_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let saved = Downloads::default().save(folder.path(), "a", b"whole", || true);
        assert_eq!(saved, Err(Failure::Stopped));
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }
}
