//! A rule that changes another record in the same save.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::{Field, Loaded, Replaced, says};
use crate::records::EditField;

/// A change caused by another record. The cause travels with the history for
/// retries and taking back just one record of a run.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = RecordEffect)]
pub(crate) struct Effect {
    #[schema(value_type = String)]
    pub(crate) source: Uuid,
    pub(crate) purpose: String,
    pub(crate) what: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) day: Option<String>,
    /// When someone also edited this record, only these fields came from the rule.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) fields: Option<Vec<String>>,
}

/// The ordinary save intentions available to a rule, after both records are held.
pub(crate) enum Action {
    Add(Map<String, Value>),
    Edit(Vec<EditField>),
    Restore(Vec<EditField>),
    Delete,
    Finish,
}

pub(crate) struct Following {
    pub(crate) source: Uuid,
    pub(crate) purpose: &'static str,
    /// Where the final record says which day to report, if any.
    pub(crate) day: Option<Field>,
    pub(crate) kind: &'static str,
    pub(crate) id: Option<Uuid>,
    pub(crate) action: Action,
    /// What it is for from now on, if that is something else. It can agree with that already, and
    /// then nothing about it changes.
    pub(crate) stands_for: Option<StandsFor>,
}

/// Holds as long as the record says this at the end of the save.
pub(crate) struct StandsFor {
    pub(crate) field: Field,
    pub(crate) says: Value,
    pub(crate) what: String,
}

/// What a rule said of a record in this save, for the kind to remember. The person can have said
/// something else of it in the same save, so these are only the fields of the rule.
pub(crate) struct Caused {
    pub(crate) source: Uuid,
    pub(crate) purpose: String,
    pub(crate) stands_for: Option<String>,
    pub(crate) fields: Vec<String>,
}

/// A named record after its own changes have settled, with its previous values.
pub(crate) struct Settled<'a> {
    pub(crate) before: Option<&'a Loaded>,
    pub(crate) after: &'a Loaded,
}

/// A change that the history has, as a kind follows it.
pub(crate) struct Change<'a> {
    /// What rules said of records of the kind.
    pub(crate) caused: Vec<(&'a Loaded, &'a Caused)>,
    pub(crate) revision: i64,
    /// Whether it takes back another change or a part of one. `undone_by` in the migration has which.
    pub(crate) takes_back: bool,
    /// Those of the kind that it changed, with what it replaced.
    pub(in crate::records) records: Vec<(&'a Loaded, &'a [Replaced])>,
}

impl<'a> Change<'a> {
    /// The new records and those of which this field says something else since, with what it says.
    pub(crate) fn says(&self, field: &'a Field) -> impl Iterator<Item = (Uuid, &'a Value)> {
        says(&self.records, field)
    }

    /// Those that say anything in this field, whether that is new or not.
    pub(crate) fn with(&self, field: &'a Field) -> impl Iterator<Item = Uuid> {
        let all = self.records.iter();
        all.filter(|(record, _)| record.fields.contains_key(field))
            .map(|(record, _)| record.id)
    }

    /// Those that were there before, with what this field said and says.
    pub(crate) fn turned(
        &self,
        field: &'a Field,
    ) -> impl Iterator<Item = (Uuid, Option<&'a Value>, Option<&'a Value>)> {
        let all = self.records.iter().filter(|(record, _)| record.version > 1);
        all.map(|(record, replaced)| {
            let now = record.fields.get(field);
            let one = replaced.iter().find(|one| one.field == field.name);
            let was = one.map_or(now, |one| one.before.as_ref());
            (record.id, was, now)
        })
    }
}
