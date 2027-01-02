//! What the request that waits for changes says about records. It names them and never says what is
//! in them. `record_news` in the migration makes the answer.
use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;
use uuid::Uuid;

use super::runs::RunNews;
use crate::platform::valid_operation;

const MOST_POINTS: usize = 50;

/// Up to which revision a client heard of every change.
#[derive(Deserialize, ToSchema)]
#[schema(as = SeenRecords)]
#[serde(deny_unknown_fields)]
pub(crate) struct Known {
    pub(crate) revision: i64,
    pub(crate) mark: String,
    /// The later revisions of which it has an answer to a read or a save. A copy of the database
    /// can be from in between.
    #[serde(default, deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    /// The `mark` of the last `runs` that the client was told, and empty before the first. Without
    /// it the answer says nothing of them.
    pub(crate) runs: Option<String>,
    /// Progress can change without a new record revision.
    pub(crate) jobs: Option<i64>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(as = RecordPoint)]
#[serde(deny_unknown_fields)]
struct Point {
    revision: i64,
    mark: String,
}

fn few<'de, D: Deserializer<'de>>(value: D) -> Result<Vec<Point>, D::Error> {
    let seen = Vec::deserialize(value)?;
    let fits = seen.len() <= MOST_POINTS;
    fits.then_some(seen)
        .ok_or_else(|| D::Error::custom("too many points"))
}

impl Known {
    /// All of these points, for `record_news`. PostgreSQL cannot read every string, and one that
    /// is no mark is in no history.
    pub(crate) fn points(&self) -> Value {
        let first = (self.revision, &self.mark);
        let others = self.seen.iter().map(|point| (point.revision, &point.mark));
        let all = [first].into_iter().chain(others).map(|(revision, mark)| {
            let mark = valid_operation(mark).then_some(mark);
            json!({ "revision": revision, "mark": mark })
        });
        all.collect()
    }
}

/// What changed since that revision.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[schema(as = RecordNews)]
pub(crate) struct News {
    pub(crate) revision: i64,
    /// Names this revision in this history.
    pub(crate) mark: String,
    /// Whether the server knows the revision that was asked about. If not, the database went back to
    /// a copy, and nothing that the client has is certain any more.
    pub(crate) known: bool,
    /// Up to 200 records that changed. Read again what is on screen.
    pub(crate) changed: Vec<ChangedRecord>,
    /// The kinds that changed, if it was too much to name each record.
    pub(crate) many: Vec<String>,
    /// Deals whose next step a changed task may have affected. Without this detail
    /// a change of tasks can affect any deal, as with more than 200 records.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schema(value_type=Option<Vec<String>>,required=false)]
    pub(crate) steps: Option<Vec<Uuid>>,
    /// The columns of a board in which somebody put cards in order, as the IDs of their options. No
    /// record changed for it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) arranged: Vec<String>,
    /// Whether a field or one of its options changed. Ask again what the fields are, and read lists
    /// again that are sorted by one or say what is expected.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub(crate) options: bool,
    /// What agents did, if a record changed or something else is so about them since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) runs: Option<RunNews>,
    pub(crate) jobs: Option<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) progress: Vec<Progress>,
    /// Only job parts since the last revision. No ordinary timeline edit.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub(crate) quiet: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct ChangedRecord {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
pub(super) struct Handover {
    by: super::Somebody,
    from: super::Somebody,
    pub(super) to: super::Somebody,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[schema(as=JobProgress)]
pub(crate) struct Progress {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schema(required = false)]
    handover: Option<Handover>,
    #[schema(value_type=String)]
    id: Uuid,
    #[schema(value_type=String)]
    account_id: Uuid,
    kind: String,
    /// All kinds involved in a handover or a shared option.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required = false)]
    kinds: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required=false,value_type=Vec<String>)]
    option_ids: Vec<Uuid>,
    /// The fields that it sets, by key. None if it moves records to the trash.
    fields: Vec<String>,
    total: i64,
    done: i64,
    changed: i64,
    skipped: i64,
    same: i64,
    ended: bool,
}

impl News {
    /// Retiring a choice first changes what people can choose. Stop
    /// releases the choice even if the worker has saved no records yet.
    pub(crate) fn with_reservations(mut self) -> Self {
        self.options |= self
            .progress
            .iter()
            .any(|job| !job.option_ids.is_empty() && (job.done == 0 || job.ended));
        self
    }

    /// Whether a client that waits since then has to hear of it. An undo that put nothing back
    /// changed no record, and still a change counts no more.
    pub(crate) fn is_any(&self, since: &Known) -> bool {
        let runs = self.runs.as_ref();
        !self.known
            || !self.quiet && self.revision > since.revision
            || !self.progress.is_empty()
            || runs.is_some_and(|runs| Some(&runs.mark) != since.runs.as_ref())
    }
}

/// What `announce_records` in the migration says when a save is committed.
pub(crate) fn subject(workspace: &str) -> String {
    format!("records/{workspace}")
}
