//! What the server can say to the service that updates it, and what it hears.
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::config::{RunsIn, ServerConfig};
use crate::platform::Failure;

/// How long the service has to begin. It mostly takes less than a second.
const NOTICING: Duration = Duration::from_mins(2);

/// Who replaces this instance with a newer version.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum UpdatedBy {
    /// A service on the same machine, once an administrator asks for it.
    Service,
    /// Whoever has the Compose file, with `docker compose`.
    Compose,
    /// Nobody knows how. Somebody built and started it themselves.
    Nobody,
}

pub(super) struct Updater {
    kind: UpdatedBy,
    /// The folder that the service looks into.
    requests: Option<PathBuf>,
    /// Where it says how far it is, see `progress.rs` of `snowblocks-setup`.
    progress: Option<PathBuf>,
}

/// The part of that file which matters here. An older or a later version may have written it.
#[derive(Deserialize)]
struct Progress {
    stage: String,
    from: String,
    to: Option<String>,
    began: u64,
    problem: Option<UpdateProblem>,
}

/// How an update went that is over.
#[derive(Serialize, ToSchema)]
pub(crate) struct LastUpdate {
    /// `updated`, or `current` if there was no newer version. After `returned` the version from
    /// before runs again with all data, and after `failed` it ran all the time.
    ended: String,
    from: String,
    pub(super) to: Option<String>,
    /// In seconds since 1970.
    pub(super) began: u64,
    pub(super) problem: Option<UpdateProblem>,
}

/// Why an update did not work, in the words of the program that updates.
#[derive(Serialize, Deserialize, ToSchema)]
pub(crate) struct UpdateProblem {
    /// A word for programs.
    error: String,
    message: String,
    /// What helps, for whoever looks after the machine.
    next: String,
}

const REQUEST: &str = "update";

impl Updater {
    pub(super) fn new(config: &ServerConfig) -> Self {
        let requests = config.ask_for_update.clone();
        Self {
            kind: match (&requests, config.runs_in) {
                (_, RunsIn::Compose) => UpdatedBy::Compose,
                (Some(_), RunsIn::Machine) => UpdatedBy::Service,
                (None, RunsIn::Machine) => UpdatedBy::Nobody,
            },
            requests,
            progress: config.update.clone(),
        }
    }

    pub(super) const fn kind(&self) -> UpdatedBy {
        self.kind
    }

    /// Whether this server came from a release, so that a newer one is something for it.
    pub(super) fn has_releases(&self) -> bool {
        self.kind != UpdatedBy::Nobody
    }

    /// Leave a request. That it is there says everything, and the service takes it away.
    pub(super) fn ask(&self) -> Result<(), Failure> {
        let (UpdatedBy::Service, Some(folder)) = (self.kind, &self.requests) else {
            return Err(Failure::NoUpdater);
        };
        fs::write(folder.join(REQUEST), "asked\n").map_err(|error| {
            tracing::error!("The request for an update could not be saved: {error}");
            Failure::Unavailable
        })
    }

    /// When somebody asked for an update that the service did not take away yet.
    fn asked_at(&self) -> Option<SystemTime> {
        saved_at(&self.requests.as_ref()?.join(REQUEST))
    }

    /// Whether an update is wanted or goes on, and how the last one ended.
    pub(super) fn state(&self) -> (bool, Option<LastUpdate>) {
        let asked_at = self.asked_at();
        let progress = self.progress.as_deref().and_then(read);
        if let Some(progress) = &progress
            && !matches!(
                progress.stage.as_str(),
                "updated" | "current" | "returned" | "failed"
            )
        {
            return (true, None);
        }
        // The service takes a request away a moment after it wrote how the update ended. One from
        // after that is for another update. The seconds in the file are too coarse to tell them
        // apart, because an update can fail at once.
        let ended_at = progress
            .as_ref()
            .and(self.progress.as_deref())
            .and_then(saved_at);
        let waiting = asked_at.filter(|asked| ended_at.is_none_or(|ended| *asked > ended));
        if let Some(asked) = waiting {
            if asked.elapsed().unwrap_or_default() < NOTICING {
                return (true, None);
            }
            return (false, Some(LastUpdate::unanswered(asked)));
        }
        let last = progress.map(|progress| LastUpdate {
            ended: progress.stage,
            from: progress.from,
            to: progress.to,
            began: progress.began,
            problem: progress.problem,
        });
        (false, last)
    }
}

impl LastUpdate {
    fn unanswered(asked: SystemTime) -> Self {
        Self {
            ended: "failed".to_owned(),
            from: env!("CARGO_PKG_VERSION").to_owned(),
            to: None,
            began: seconds(asked),
            problem: Some(UpdateProblem {
                error: "nobody_updates".to_owned(),
                message: "The service that updates Snowblocks did not answer.".to_owned(),
                next: "Run snowblocks server update on the machine that Snowblocks runs on."
                    .to_owned(),
            }),
        }
    }
}

fn seconds(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn saved_at(file: &Path) -> Option<SystemTime> {
    fs::symlink_metadata(file).ok()?.modified().ok()
}

/// None if there was no update. The door is closed if somebody changed the file, see `door.rs`.
fn read(file: &Path) -> Option<Progress> {
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}
