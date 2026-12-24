//! The sessions of this checkout, one private file for each person at each address.
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

pub(crate) struct Sessions {
    folder: PathBuf,
}

impl Sessions {
    /// `folder` is where snowctl keeps its files, and `authority` names the instance.
    pub(crate) fn at(folder: &Path, authority: &str) -> Self {
        Self {
            folder: folder.join("sessions").join(file_name(authority)),
        }
    }

    /// The cookie of someone who signed in here.
    pub(crate) fn find(&self, person: &str) -> io::Result<Option<String>> {
        match fs::read_to_string(self.file(person)) {
            Ok(cookie) => Ok(Some(cookie)),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// The name and cookie of everyone who signed in here, except one person.
    pub(crate) fn all_but(&self, person: Option<&str>) -> io::Result<Vec<(String, String)>> {
        let except = person.map(file_name);
        let mut all = Vec::new();
        for entry in fs::read_dir(&self.folder)? {
            let name = entry?.file_name().to_string_lossy().into_owned();
            // One with a dot is a draft of `keep`.
            if name.starts_with('.') || except.as_ref() == Some(&name) {
                continue;
            }
            let cookie = fs::read_to_string(self.folder.join(&name))?;
            all.push((name, cookie));
        }
        // The order in a folder is not the same everywhere.
        all.sort();
        Ok(all)
    }

    pub(crate) fn keep(&self, person: &str, cookie: &str) -> io::Result<()> {
        fs::create_dir_all(&self.folder)?;
        // Another command may read it at this moment, so it appears in one piece.
        let draft = self
            .folder
            .join(format!(".{}-{}", file_name(person), std::process::id()));
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(&draft)?.write_all(cookie.as_bytes())?;
        fs::rename(draft, self.file(person))
    }

    pub(crate) fn forget(&self, person: &str) -> io::Result<()> {
        match fs::remove_file(self.file(person)) {
            Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }

    fn file(&self, person: &str) -> PathBuf {
        self.folder.join(file_name(person))
    }
}

/// The instance ignores the letter case of names. Whatever could mean something in a path is
/// written as its number.
fn file_name(name: &str) -> String {
    name.bytes()
        .map(|byte| match byte.to_ascii_lowercase() {
            byte @ (b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-') => char::from(byte).to_string(),
            byte => format!("%{byte:02X}"),
        })
        .collect()
}
