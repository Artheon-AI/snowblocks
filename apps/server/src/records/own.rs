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

type Clear =
    for<'a> fn(&'a mut PgConnection, Uuid, &'a str, Option<Uuid>) -> Pending<'a, Option<Uuid>>;

pub(crate) struct OwnFields {
    pub(crate) clear: Clear,
    pub(crate) having:
        for<'a> fn(&'a mut PgConnection, Uuid, &'a str, Uuid) -> Pending<'a, Vec<Uuid>>,
    /// Names on the page that are not the name of a single field.
    pub(crate) labels: &'static [&'static str],
    pub(crate) filled: for<'a> fn(&'a mut PgConnection, Uuid, &'a str) -> Pending<'a, i64>,
}

macro_rules! own_fields {
    ($table:literal, $labels:expr) => {
        fn own_fields(&self) -> Option<$crate::records::OwnFields> {
            Some($crate::records::OwnFields {
                labels: &$labels,
                having: |db,workspace,key,option| {
                    Box::pin(async move {
                        Ok(sqlx::query_scalar!("SELECT id FROM " + $table
                            + " WHERE workspace_id=$1 AND (own->$2) ? $3 ORDER BY id",
                            workspace,key,option.to_string()).fetch_all(db).await?)
                    })
                },
                clear: |db, workspace, key, after| {
                    Box::pin(async move {
                        Ok(sqlx::query_scalar!(
                            "WITH batch AS MATERIALIZED (SELECT id FROM " + $table
                            + " WHERE workspace_id=$1 AND own ? $2 AND ($3::uuid IS NULL OR id > $3)
                                ORDER BY id LIMIT 250 FOR NO KEY UPDATE), cleared AS (
                                UPDATE " + $table + " r SET own = r.own - $2 FROM batch b
                                WHERE r.workspace_id=$1 AND r.id=b.id RETURNING r.id)
                                SELECT id AS \"id!\" FROM cleared ORDER BY id DESC LIMIT 1",
                            workspace, key, after
                        ).fetch_optional(db).await?)
                    })
                },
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
    /// Bring back a field in the trash with its values and options.
    #[serde(default)]
    pub(super) restore: bool,
    /// Remove for good. Only the Owner and Admins, never an agent.
    #[serde(default)]
    pub(super) erase: bool,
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
    /// All offered options, in order. Send the original list in saw too.
    pub options: Option<Vec<FieldOptionRow>>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct FieldOptionRow {
    /// Omit for a new option or give a client UUID with new set.
    pub id: Option<String>,
    #[serde(default)]
    pub new: bool,
    pub name: Option<String>,
    pub colour: Option<String>,
    /// Include each removed row with its destination, or {} if unused.
    pub remove: Option<super::options::RemoveOption>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct RemoveField {
    /// Without it the answer says how many, and nothing changes.
    pub count: Option<i64>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct FieldChanged {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) job: Option<super::save::jobs::Job>,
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
    Erased,
    Unchanged,
}
