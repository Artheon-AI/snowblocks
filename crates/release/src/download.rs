//! Gets files from where the releases are.
use std::fmt::Write as _;
use std::fs;
use std::io::{self, Seek, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use flate2::read::GzDecoder;
use minisign_verify::PublicKey;
use reqwest::{Client, Response, StatusCode};
use semver::Version;
use sha2::{Digest, Sha256};

use crate::list::{File, Part, Release};
use crate::{ADDRESS, KEY, Refusal, list, system};

/// More than any list will need, so that a wrong answer cannot fill the memory.
const LONGEST_LIST: usize = 4 * 1024 * 1024;

/// The place with the releases.
pub struct Releases {
    address: String,
    key: PublicKey,
    http: Client,
}

impl Releases {
    /// Our releases, or those at `SNOWBLOCKS_RELEASES`, which have to be signed just the same.
    ///
    /// # Errors
    /// Says that this program cannot connect to anything.
    pub fn known() -> Result<Self, Refusal> {
        let other = std::env::var("SNOWBLOCKS_RELEASES").ok();
        Self::at(other.as_deref().unwrap_or(ADDRESS))
    }

    /// Releases at another address, laid out like those on GitHub.
    ///
    /// # Errors
    /// Says that this program cannot connect to anything.
    pub fn at(address: &str) -> Result<Self, Refusal> {
        let http = Client::builder()
            .user_agent("snowblocks")
            .connect_timeout(Duration::from_secs(20))
            // Between two pieces, because a slow connection may take long for all of it.
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(no_answer)?;
        Ok(Self {
            address: address.trim_end_matches('/').to_owned(),
            key: PublicKey::from_base64(KEY).map_err(|_| Refusal::WrongSignature)?,
            http,
        })
    }

    /// The newest version, which may be the one that runs.
    ///
    /// # Errors
    /// Refuses a list that is not signed by us or that is older than what runs.
    pub async fn newest(&self, running: &Version) -> Result<Release, Refusal> {
        let list = format!("{}/latest/download/versions.json", self.address);
        let answer = self.get(&list).await?;
        let list_text = read_short(ok(answer)?).await?;
        let answer = self.get(&format!("{list}.minisig")).await?;
        if answer.status() == StatusCode::NOT_FOUND {
            return Err(Refusal::Unsigned);
        }
        let signature = read_short(ok(answer)?).await?;
        let signature = String::from_utf8(signature).map_err(|_| Refusal::WrongSignature)?;
        list::newest(&self.key, &list_text, &signature, running)
    }

    /// The newest version, unless it is the one that runs.
    ///
    /// # Errors
    /// The same as `newest`.
    pub async fn newer(&self, running: &Version) -> Result<Option<Release>, Refusal> {
        let newest = self.newest(running).await?;
        Ok(Some(newest).filter(|newest| newest.version > *running))
    }

    /// Get a part of a version for this system and unpack it to a folder in `versions` that is
    /// named like the version. That folder is there only once everything in it is.
    ///
    /// # Errors
    /// Refuses a file that is not the one in the list. A folder that was there before stays.
    pub async fn unpack(
        &self,
        release: &Release,
        part: Part,
        versions: &Path,
    ) -> Result<PathBuf, Refusal> {
        self.unpack_if(release, part, versions, |_| Ok(())).await
    }

    /// The same for something that takes the place of what runs without anybody watching. So it is
    /// also saved on the disk, in case the power goes, and `program` in it says its version.
    ///
    /// # Errors
    /// Also refuses what needs a newer system or does not start.
    pub async fn take(
        &self,
        release: &Release,
        part: Part,
        versions: &Path,
        program: &str,
    ) -> Result<PathBuf, Refusal> {
        system::check(release, &release.file(part)?.needs)?;
        let works = |new: &Path| {
            system::save(new)?;
            system::try_out(&new.join(program), &release.version)
        };
        let folder = self.unpack_if(release, part, versions, works).await?;
        system::save(versions)?;
        Ok(folder)
    }

    async fn unpack_if(
        &self,
        release: &Release,
        part: Part,
        versions: &Path,
        works: impl FnOnce(&Path) -> Result<(), Refusal>,
    ) -> Result<PathBuf, Refusal> {
        let file = release.file(part)?;
        fs::create_dir_all(versions)?;
        // In the same folder, because only there it can get its name in one step. What an
        // interrupted run left has these names too.
        let beside = |what: &str| versions.join(format!(".{}.{what}", release.version));
        let (archive, new, old) = (beside("download"), beside("new"), beside("old"));
        let clear = || {
            [&archive, &new, &old]
                .into_iter()
                .try_for_each(|p| remove(p))
        };
        clear()?;

        let folder = versions.join(release.version.to_string());
        let address = format!(
            "{}/download/v{}/{}",
            self.address, release.version, file.name
        );
        let done = async {
            let mut content = self.download(&address, file, &archive).await?;
            content.rewind()?;
            tar::Archive::new(GzDecoder::new(content)).unpack(&new)?;
            works(&new)?;
            if folder.exists() {
                fs::rename(&folder, &old)?;
            }
            fs::rename(&new, &folder)?;
            Ok(())
        };
        let done: Result<(), Refusal> = done.await;
        clear()?;
        done.map(|()| folder)
    }

    /// Save a file, if it is exactly the one in the list.
    async fn download(&self, address: &str, file: &File, to: &Path) -> Result<fs::File, Refusal> {
        let mut answer = ok(self.get(address).await?)?;
        let mut saved = fs::File::options()
            .read(true)
            .write(true)
            .create_new(true)
            .open(to)?;
        let changed = || Refusal::Changed(file.name.clone());
        let (mut sum, mut size) = (Sha256::new(), 0);
        while let Some(piece) = answer.chunk().await.map_err(no_answer)? {
            size += piece.len() as u64;
            if size > file.size {
                return Err(changed());
            }
            sum.update(&piece);
            saved.write_all(&piece)?;
        }
        if size != file.size || hex(&sum.finalize()) != file.sha256 {
            return Err(changed());
        }
        Ok(saved)
    }

    async fn get(&self, address: &str) -> Result<Response, Refusal> {
        self.http.get(address).send().await.map_err(no_answer)
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        let _ = write!(text, "{byte:02x}");
        text
    })
}

#[expect(clippy::needless_pass_by_value, reason = "it is given to map_err")]
fn no_answer(error: reqwest::Error) -> Refusal {
    // The cause says more than the error itself, such as that a name was not found.
    let mut cause: &dyn std::error::Error = &error;
    while let Some(next) = cause.source() {
        cause = next;
    }
    Refusal::NoAnswer(cause.to_string())
}

fn ok(answer: Response) -> Result<Response, Refusal> {
    if answer.status().is_success() {
        return Ok(answer);
    }
    let said = format!("{} says {}", answer.url(), answer.status());
    Err(Refusal::NoAnswer(said))
}

async fn read_short(mut answer: Response) -> Result<Vec<u8>, Refusal> {
    let mut text = Vec::new();
    while let Some(piece) = answer.chunk().await.map_err(no_answer)? {
        text.extend_from_slice(&piece);
        if text.len() > LONGEST_LIST {
            return Err(Refusal::NotUnderstood("it is too long".to_owned()));
        }
    }
    Ok(text)
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(found) if found.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}
