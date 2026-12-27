//! What the request that waits for changes says about records. It names them and never says what is
//! in them. `record_news` in the migration makes the answer.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

/// The revision of what a client has.
#[derive(Deserialize, ToSchema)]
#[schema(as = SeenRecords)]
#[serde(deny_unknown_fields)]
pub(crate) struct Seen {
    pub(crate) revision: i64,
    pub(crate) mark: String,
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
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct ChangedRecord {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
}

impl News {
    /// Whether a client that waits has to hear of it.
    pub(crate) fn is_any(&self) -> bool {
        !self.known || !self.changed.is_empty() || !self.many.is_empty()
    }
}

/// What `announce_records` in the migration says when a save is committed.
pub(crate) fn subject(workspace: &str) -> String {
    format!("records/{workspace}")
}
