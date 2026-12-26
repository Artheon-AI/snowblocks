//! How far an update has come, in one file that everybody may read and only an administrator
//! writes. It is three things at once, so that they never disagree:
//!
//! - For whoever goes on after a power cut, what is done already.
//! - For the server, whether it may let anybody in. It asks at each request, see `closed`.
//! - For the command and the app, what to show, and how the last update ended.
//!
//! The program of another version reads it too, so fields may be added and never change.
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use std::{fs, io};

use serde::{Deserialize, Serialize};
use snowblocks_release::Version;

use crate::Problem;
use crate::files::write;

const FORMAT: u32 = 1;

/// In this order, if all goes well. After the last four, nothing is left to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    /// For a newer version.
    Looking,
    Downloading,
    /// From here on nobody can use Snowblocks, until the end.
    Stopping,
    Copying,
    /// The new version changes the database, starts and is tried. The copy has its name.
    Starting,
    /// It is well. From here on nothing goes back, although nobody is let in yet. This is written
    /// before that happens: otherwise a power cut could take back what somebody just saved.
    Opening,
    /// Everybody can use it.
    Tidying,
    /// To the version from before.
    Returning,
    /// The version from before did not start either. Something else is wrong.
    Stuck,
    Updated,
    /// There was no newer version.
    Current,
    /// The version from before runs again.
    Returned,
    /// It ran all the time.
    Failed,
}

/// Why an update did not work. It may come from the program of another version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reason {
    pub error: String,
    pub message: String,
    pub next: String,
}

impl From<Problem> for Reason {
    fn from(problem: Problem) -> Self {
        Self {
            error: problem.error.to_owned(),
            message: problem.message,
            next: problem.next,
        }
    }
}

/// The update that goes on, or the last one. Times are in seconds since 1970.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Update {
    format: u32,
    pub stage: Stage,
    /// Whether the server keeps everybody out.
    pub closed: bool,
    pub from: Version,
    /// None as long as nobody knows.
    pub to: Option<Version>,
    pub began: u64,
    pub closed_at: Option<u64>,
    /// When everybody could use it again.
    pub opened_at: Option<u64>,
    pub problem: Option<Reason>,
    /// Why it goes back, while it does.
    #[serde(default)]
    pub(crate) cause: Option<Reason>,
    /// The name of the copy of the database. While that is there, it is the data from before.
    pub(crate) copy: Option<String>,
    /// Whether its address answered before, so that it has to do so afterwards.
    pub(crate) reachable: bool,
}

pub(crate) fn now() -> u64 {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    now.unwrap_or_default().as_secs()
}

impl Update {
    pub(crate) fn new(from: Version) -> Self {
        Self {
            format: FORMAT,
            stage: Stage::Looking,
            closed: false,
            from,
            to: None,
            began: now(),
            closed_at: None,
            opened_at: None,
            problem: None,
            cause: None,
            copy: None,
            reachable: false,
        }
    }

    /// None if this machine never had one.
    ///
    /// # Errors
    /// Fails if somebody changed the file, or a much later version wrote it.
    pub(crate) fn read(file: &Path) -> Result<Option<Self>, Problem> {
        let failed = |why: String| {
            Problem::new(
                "unknown_update",
                format!(
                    "What the last update came to is in {} and cannot be read: {why}.",
                    file.display()
                ),
                "Nobody is let in, because an update may have stopped halfway. Do not delete the \
                 file. Report this, and keep a copy of the data.",
            )
        };
        let text = match fs::read_to_string(file) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            text => text.map_err(|error| failed(error.to_string()))?,
        };
        let update: Self = serde_json::from_str(&text).map_err(|e| failed(e.to_string()))?;
        if update.format != FORMAT {
            return Err(failed(format!("it has the format {}", update.format)));
        }
        Ok(Some(update))
    }

    /// Once this comes back it holds, also after a power cut.
    pub(crate) fn save(&self, file: &Path) -> Result<(), Problem> {
        let text = serde_json::to_string_pretty(self).unwrap_or_default();
        let saved = write(file, &format!("{text}\n"));
        saved
            .map(|_| ())
            .map_err(|error| Problem::failed("Saving how far the update is", error))
    }

    /// Whether something still has to be done before this machine is as it should be.
    pub const fn is_unfinished(&self) -> bool {
        !matches!(
            self.stage,
            Stage::Updated | Stage::Current | Stage::Returned | Stage::Failed
        )
    }

    /// Whether nobody works on it any more, well or not.
    pub const fn is_over(&self) -> bool {
        !self.is_unfinished() || matches!(self.stage, Stage::Stuck)
    }

    /// Why it goes back, while it does.
    pub const fn cause(&self) -> Option<&Reason> {
        self.cause.as_ref()
    }

    /// For how long nobody could use Snowblocks, once that is over.
    pub fn away_seconds(&self) -> Option<u64> {
        Some(self.opened_at?.saturating_sub(self.closed_at?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The server and programs of other versions read these words.
    #[test]
    fn it_is_read_as_an_earlier_version_wrote_it() {
        let text = r#"{ "format": 1, "stage": "starting", "closed": true, "from": "0.1.0",
            "to": "0.2.0", "began": 100, "closed_at": 160, "opened_at": null, "problem": null,
            "copy": "postgres.before-0.1.0-160", "reachable": true, "later": "unknown" }"#;
        let read: Update = serde_json::from_str(text).unwrap();
        let mut update = Update::new(Version::new(0, 1, 0));
        update.stage = Stage::Starting;
        update.closed = true;
        update.to = Some(Version::new(0, 2, 0));
        update.began = 100;
        update.closed_at = Some(160);
        update.copy = Some("postgres.before-0.1.0-160".to_owned());
        update.reachable = true;
        assert_eq!(read, update);
        assert!(update.is_unfinished() && !update.is_over());
        assert_eq!(update.away_seconds(), None);
        update.opened_at = Some(174);
        assert_eq!(update.away_seconds(), Some(14));
    }
}
