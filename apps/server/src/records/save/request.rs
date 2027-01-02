//! What a save is asked for and what it answers, as the API shows it. Also why nothing was saved.
use axum::Json;
use axum::response::{IntoResponse, Response};
use http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::whose::lost;
use super::{Asked, Done, Given, Happens};
use crate::accounts::Named;
use crate::platform::{Failure, WorkspaceContext};
use crate::records::kind::Place;
use crate::records::query::Sums;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SaveRecords {
    pub workspace: WorkspaceContext,
    pub operation_id: String,
    /// The agent that works in this terminal, as the command line recognises it. Only a terminal
    /// says it, because the server knows every other agent by its access.
    pub agent: Option<String>,
    /// Each record once. All of them are saved, or none.
    #[schema(min_items = 1, max_items = 500)]
    pub records: Vec<SaveRecord>,
    /// Whether to say what they are worth together after it, for a kind that has a value in money.
    #[serde(default)]
    pub worth: bool,
}

/// One record, with one of `add`, `edit`, `trash`, `finish` and `place`. Beside an `edit` there can be a `place`.
#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SaveRecord {
    /// Such as `contact`.
    pub kind: String,
    /// Version on which this edit began. An intervening erase requires a fresh read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<i64>,
    /// Which one to edit. For a new record it can be left out, or a client chooses a random UUID.
    /// It is never used again.
    pub id: Option<String>,
    /// The fields of a new record. A field that it can have several of takes a list. A link whose
    /// field `adds` takes the name of a record that nobody has yet as `new` in the place of its
    /// `id`. It is added in the same save, unless one has that name by then.
    pub add: Option<Map<String, Value>>,
    /// ID returned by uploadFile, supplied once alongside add for a new file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upload: Option<String>,
    #[schema(min_items = 1)]
    pub edit: Option<Vec<EditField>>,
    /// `true` puts it in the trash. It keeps everything that it says, and others can have its
    /// addresses. `false` brings it back, without those that somebody else has by then.
    pub trash: Option<bool>,
    /// Add Markdown after the current document, without replacing any lines.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub append: Option<String>,
    /// Finish an open record, or reopen a finished one. The server supplies the time and person.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finish: Option<bool>,
    /// Where its card goes in its column of the board, once everything else of the save is done. The
    /// first one writes the order of the whole column as it stands. It is no part of the record: that
    /// gets no other version for it, and no history. A column of what has ended has no order by hand,
    /// so there it changes nothing. With an `edit` of the field of the column that sees and wants the
    /// same, somebody hears who moved the card away meanwhile.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<Place>,
}

/// Another value for one field. Of a field that a record has several of, such as `emails`, it is
/// about one: without `saw` it is added, and without `want` it is removed.
#[derive(Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EditField {
    pub field: String,
    /// What the field said when it was decided. None if it was empty.
    pub saw: Option<Value>,
    /// What it should say, as in `add`. None empties it.
    pub want: Option<Value>,
}

/// What a save did, also when it is repeated.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = SavedRecords)]
pub(crate) struct Saved {
    /// None if every field already said what it should, so nothing changed.
    pub(crate) revision: Option<i64>,
    /// Names this revision in this history.
    pub(crate) mark: Option<String>,
    /// The first mark of the stretch that this save continued.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) joined: Option<String>,
    /// In the order in which they were sent.
    pub(crate) records: Vec<SavedRecord>,
    /// New records that those brought along, such as the company of a new contact, and others that
    /// changed because of them, such as a company that is a customer now. One that somebody named as
    /// `new` is missing here if it was there by then.
    pub(crate) also: Vec<SavedRecord>,
    /// Open records that lost their last step in this save. Each ID appears once.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[schema(value_type = Vec<String>, required = false)]
    pub(crate) without_next_step: Vec<Uuid>,
    /// What the records are worth together now, if somebody asked for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) sums: Option<Sums>,
}

impl Saved {
    pub(super) fn unchanged(records: Vec<SavedRecord>) -> Self {
        Self {
            revision: None,
            mark: None,
            joined: None,
            sums: None,
            records,
            also: vec![],
            without_next_step: vec![],
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
pub(crate) struct SavedRecord {
    /// What another record caused in this save.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) effect: Option<crate::records::Effect>,
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    /// The version that this save left.
    pub(crate) version: i64,
    /// What was there before, for each field that changed. Empty for an addition or append. For one that came
    /// back it is what it came back without.
    pub(crate) replaced: Vec<Replaced>,
    /// Both writers changed these lines of a document. The save succeeded. Keep the
    /// local choices until resolved. Everything else was merged. Use replaced.after
    /// as the new base (null is empty), or read this version if text did not change.
    /// Repeating the operation returns these same choices, even after later saves.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) conflicts: Vec<LineConflict>,
    /// The fields that a new record says something in because of another one in the save, such as the
    /// status of a company whose deal is won. An answer that is given again leaves it out.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) follows: Vec<String>,
    /// Who has the addresses now that it came back without.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) taken: Vec<Taken>,
    /// Where its card stood in its column before it got another place there. To take that back, send
    /// it as the `place`, of several cards from the top of the column to the bottom. What others put
    /// in order meanwhile stays.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) stood: Option<Place>,
}

/// One unresolved line in the written Markdown. Send the chosen text in another
/// edit with the merged text as saw and a fresh operation ID.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct LineConflict {
    pub(crate) field: String,
    /// Zero-based index among nonempty lines in the merged text. For a deletion
    /// this is the gap before that line (the line count means the end).
    pub(crate) line: usize,
    /// Zero-based index among nonempty lines in the text that this writer sent.
    /// For a deletion this is the gap where the line was.
    pub(crate) want_line: usize,
    /// Original line from the base text.
    pub(crate) saw: String,
    /// First writer's line, retained in the document. Null if they deleted it.
    #[schema(required = true)]
    pub(crate) saved: Option<String>,
    /// This writer's proposed line. Null if they deleted it.
    #[schema(required = true)]
    pub(crate) want: Option<String>,
}

/// An address that somebody else has now.
#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = TakenValue)]
pub(crate) struct Taken {
    pub(crate) field: String,
    pub(crate) value: Value,
    /// None if they gave it away again since.
    pub(crate) has: Option<Holder>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = ReplacedField)]
pub(crate) struct Replaced {
    pub(crate) field: String,
    pub(crate) before: Option<Value>,
    pub(crate) after: Option<Value>,
}

/// Why nothing was saved.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[serde(untagged)]
pub(crate) enum Unsaved {
    Refused(Refused),
    Failed(Failure),
}

#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = RecordsRefused)]
pub(crate) struct Refused {
    pub(super) error: RefusedBecause,
    /// Everything that does not fit, in all records of the save.
    pub(crate) problems: Vec<Problem>,
}

#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(super) enum RefusedBecause {
    RecordsRefused,
}

#[derive(Debug, Default, PartialEq, Serialize, ToSchema)]
#[schema(as = RecordProblem)]
pub(crate) struct Problem {
    /// The place of the record in the save, from 0.
    pub(crate) at: usize,
    pub(crate) kind: String,
    /// None for a new record without an ID of its own.
    pub(crate) id: Option<String>,
    pub(crate) reason: Reason,
    /// A limit on this particular value, such as the room left for more text.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) message: Option<String>,
    /// None if it is about the whole record.
    pub(crate) field: Option<String>,
    pub(crate) saw: Option<Value>,
    pub(crate) want: Option<Value>,
    /// What the field says now, if somebody changed it.
    pub(crate) saved: Option<Value>,
    /// Who made it say that. None if the history does not tell.
    pub(crate) changed: Option<Changed>,
    /// The record that has this value.
    pub(crate) has: Option<Holder>,
}

/// The change that somebody did not see yet.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[schema(as = ChangedMeanwhile)]
pub(crate) struct Changed {
    /// None if the server did it itself.
    pub(super) person: Option<Named>,
    /// What the agent called itself that did it for this person.
    pub(super) agent: Option<String>,
    pub(super) at: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = RecordProblemReason)]
pub(crate) enum Reason {
    /// The field cannot have this value, or this kind has no such field.
    #[default]
    Invalid,
    /// The team removed this option.
    Removed,
    /// The field has more values than it takes.
    TooMany,
    /// This field takes the value of a linked record.
    #[serde(alias = "inherited")]
    Borrowed,
    /// The main link that would hold this value is absent.
    Nowhere,
    /// The current stage does not allow this field.
    Barred,
    /// Removing the last link would leave the record without a subject.
    Alone,
    /// The field no longer says what was seen.
    Changed,
    /// It identifies another record.
    Taken,
    /// This workspace has no such record. With a `field` it is the record or the member that the
    /// field names.
    Missing,
    /// The member that the field names can only read, and the field needs somebody who can edit.
    OnlyReads,
    /// This ID was used before.
    Used,
    /// It is in the trash, where nothing changes it.
    Trashed,
    /// Somebody whom the record was about was erased while this save waited, and this text can name
    /// them. Whoever sends it again means it.
    Erased,
    /// It is not in the trash, and only what is there can be erased.
    NotTrashed,
}

/// Everyone in a workspace may read all of its records, so this gives nothing away.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[schema(as = RecordName)]
pub(crate) struct Holder {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    pub(crate) name: String,
}

impl From<Failure> for Unsaved {
    fn from(failure: Failure) -> Self {
        Self::Failed(failure)
    }
}

impl IntoResponse for Unsaved {
    fn into_response(self) -> Response {
        match self {
            Self::Refused(refused) => (StatusCode::CONFLICT, Json(refused)).into_response(),
            Self::Failed(failure) => failure.into_response(),
        }
    }
}

impl Done {
    pub(super) fn answer(&self) -> SavedRecord {
        SavedRecord {
            kind: self.kind.name().to_owned(),
            id: self.record.id,
            version: self.record.version,
            taken: if self.happens == Happens::Restored {
                lost(self.kind, &self.replaced)
            } else {
                Vec::new()
            },
            replaced: self.replaced.clone(),
            conflicts: Vec::new(),
            effect: self.effect.clone(),
            follows: self.follows.clone(),
            stood: None,
        }
    }
}

pub(super) fn answers(done: &[Done], asked: &[Asked]) -> (Vec<SavedRecord>, Vec<SavedRecord>) {
    let (records, also) = done.split_at(asked.len());
    let records = records
        .iter()
        .zip(asked)
        .map(|(one, request)| {
            let mut answer = one.answer();
            // An append has no base to reconcile. Repeating it needs just the version.
            if matches!(request.given, Given::Append(_)) {
                answer.replaced.clear();
            }
            answer
        })
        .collect();
    // One that was only looked at has nothing to say.
    let also = also.iter().filter(|one| one.changes());
    (records, also.map(Done::answer).collect())
}
