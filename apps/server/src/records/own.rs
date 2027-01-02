//! The fields that a team adds. Their key identifies values everywhere, even
//! in a script written before the field was renamed.
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::kind::Pending;
use super::options::OptionSays;
use super::save::Replaced;
use crate::platform::WorkspaceContext;

pub(crate) struct OwnFields {
    /// Names on the page that are not the name of a single field.
    pub(crate) labels: &'static [&'static str],
    pub(crate) filled: for<'a> fn(&'a mut PgConnection, Uuid, &'a str) -> Pending<'a, i64>,
}

macro_rules! own_fields {
    ($table:literal, $labels:expr) => {
        fn own_fields(&self) -> Option<$crate::records::OwnFields> {
            Some($crate::records::OwnFields {
                labels: &$labels,
                filled: |db, workspace, key| {
                    Box::pin(async move {
                        Ok(sqlx::query_scalar!(
                            r#"SELECT count(*) AS "count!" FROM "#
                                + $table
                                + " WHERE workspace_id=$1 AND trashed_at IS NULL AND own ? $2
                        AND own->$2 NOT IN ('false','null','[]')",
                            workspace,
                            key
                        )
                        .fetch_one(db)
                        .await?)
                    })
                },
            })
        }
    };
}
pub(crate) use own_fields;

pub(super) const MOST_OPTIONS: usize = 250;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum OwnType {
    Text,
    Number,
    Money,
    Date,
    Choice,
    Several,
    YesNo,
    Link,
    Person,
    Rating,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Own {
    pub(super) id: Uuid,
    pub(super) of: OwnType,
    pub(super) slot: Option<usize>,
    pub(super) ask: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeField {
    pub(super) workspace: WorkspaceContext,
    pub(super) operation_id: String,
    pub(super) agent: Option<String>,
    pub(super) kind: String,
    /// The ID from describeFields. Omit only when adding.
    pub(super) id: Option<String>,
    pub(super) add: Option<NewField>,
    pub(super) edit: Option<FieldSays>,
    /// What the form showed before editing or removing.
    pub(super) saw: Option<FieldSays>,
    pub(super) remove: Option<RemoveField>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct NewField {
    pub name: String,
    pub r#type: OwnType,
    #[serde(default)]
    pub ask: bool,
    /// Names and optional colours, in order.
    #[serde(default)]
    pub options: Vec<OptionSays>,
}

#[derive(Default, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct FieldSays {
    pub name: Option<String>,
    pub ask: Option<bool>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct RemoveField {
    /// Without it the answer says how many, and nothing changes.
    pub count: Option<i64>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct FieldChanged {
    pub(super) revision: Option<i64>,
    pub(super) mark: Option<String>,
    pub(super) field: ChangedField,
}

/// What one save did beside its records and options.
#[derive(Clone, Default, Debug, Serialize, Deserialize, ToSchema)]
pub(crate) struct ShapeChange {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) fields: Vec<ChangedField>,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
pub(crate) struct ChangedField {
    pub(super) kind: String,
    #[schema(value_type = String)]
    pub(super) id: Uuid,
    pub(super) key: String,
    pub(super) name: String,
    pub(super) r#type: OwnType,
    pub(super) ask: bool,
    pub(super) what: FieldDid,
    /// Records with a value at removal.
    pub(super) records: i64,
    pub(super) fields: Vec<Replaced>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FieldDid {
    Added,
    Edited,
    Removed,
    Restored,
    Unchanged,
}
