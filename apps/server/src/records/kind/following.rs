//! A rule that changes another record in the same save.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::Loaded;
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
    pub(crate) effect: Effect,
    pub(crate) kind: &'static str,
    pub(crate) id: Option<Uuid>,
    pub(crate) action: Action,
}

/// A named record after its own changes have settled, with its previous values.
pub(crate) struct Settled<'a> {
    pub(crate) before: Option<&'a Loaded>,
    pub(crate) after: &'a Loaded,
}
