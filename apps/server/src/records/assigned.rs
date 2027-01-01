//! A kind names the field that goes to somebody else when a member leaves.
//! The count and the next part always use the same condition.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::kind::{Kinds, Pending};
use crate::accounts::Named;
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest, id};

type Owned = for<'a> fn(&'a mut PgConnection, Uuid, Uuid, i64) -> Pending<'a, (i64, Vec<Uuid>)>;

type Left = for<'a> fn(&'a mut PgConnection, Uuid) -> Pending<'a, Vec<(Uuid, i64)>>;

pub(crate) struct Assignment {
    pub(crate) field: &'static str,
    pub(crate) owned: Owned,
    /// Everybody who is no member and still has some, with how many.
    pub(crate) left: Left,
}

/// Keep the table and column names as literals so that the compiler checks
/// every kind against the schema.
macro_rules! assigned {
    ($table:literal, $field:literal $(, $finished:literal)?) => {
        fn assignment(&self) -> Option<$crate::records::Assignment> {
            Some($crate::records::Assignment {
                field: $field,
                owned: |db, workspace, person, limit| Box::pin(async move {
                    let row = sqlx::query!(
                        "WITH owned AS (SELECT id FROM " + $table +
                        " WHERE workspace_id=$1 AND trashed_at IS NULL AND " + $field + "=$2"
                        $(+ " AND " + $finished + " IS NULL")? +
                        r#") SELECT count(*) AS "count!", ARRAY(SELECT id FROM owned ORDER BY id LIMIT $3) AS "ids!" FROM owned"#,
                        workspace, person, limit
                    ).fetch_one(db).await?;
                    Ok((row.count,row.ids))
                }),
                left: |db, workspace| Box::pin(async move {
                    let rows = sqlx::query!(
                        "SELECT " + $field + r#" AS "person!", count(*) AS "count!" FROM "# + $table +
                        " o WHERE workspace_id=$1 AND trashed_at IS NULL AND " + $field + " IS NOT NULL"
                        $(+ " AND " + $finished + " IS NULL")? +
                        " AND NOT EXISTS (SELECT FROM memberships m WHERE m.workspace_id=$1
                            AND m.account_id=o." + $field + ") GROUP BY " + $field,
                        workspace
                    ).fetch_all(db).await?;
                    Ok(rows.into_iter().map(|row| (row.person,row.count)).collect())
                })
            })
        }
    };
}
pub(crate) use assigned;

pub(super) type Counts = BTreeMap<String, i64>;

pub(super) async fn counts(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    account: Uuid,
) -> Result<Counts, Failure> {
    let mut counts = Counts::new();
    for kind in kinds {
        if let Some(assignment) = kind.assignment() {
            let (total, _) = (assignment.owned)(write.db(), workspace, account, 0).await?;
            counts.insert(kind.name().to_owned(), total);
        }
    }
    Ok(counts)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct CountAssigned {
    workspace: WorkspaceContext,
    /// Username or account ID. A membership ID works until they leave.
    member: String,
}

#[derive(Serialize, ToSchema)]
pub(super) struct Assigned {
    /// Absent for anyone who neither belongs here nor has anything to hand over.
    person: Option<AssignedTo>,
    counts: BTreeMap<String, i64>,
}

#[derive(Serialize, ToSchema)]
struct AssignedTo {
    account_id: String,
    membership_id: Option<String>,
    #[serde(flatten)]
    person: Named,
}

pub(super) async fn count(
    db: &Database,
    kinds: Kinds,
    input: CountAssigned,
    token: &str,
    destination: &str,
) -> Result<Assigned, Failure> {
    let workspace = input.workspace.at(destination)?;
    let mut write = Write::reading(db).await?;
    let (here, role) = manager(&mut write, &workspace, token).await?;
    let found = sqlx::query!(
        r#"SELECT a.id AS "id!", a.username AS "username!", a.name AS "name!",
            m.id AS "membership?", m.role AS "role?: Role"
        FROM accounts a LEFT JOIN memberships m ON m.workspace_id=$1 AND m.account_id=a.id
        WHERE a.id=$2 OR m.id=$2 OR lower(a.username)=lower($3)
        ORDER BY CASE WHEN a.id=$2 THEN 0 WHEN m.id=$2 THEN 1 ELSE 2 END LIMIT 1"#,
        here,
        id(&input.member),
        input.member
    )
    .fetch_optional(write.db())
    .await?;
    if found
        .as_ref()
        .and_then(|row| row.role)
        .is_some_and(|held| role.assignable(held).is_empty())
    {
        return Err(Failure::Forbidden);
    }
    let account = found.as_ref().map_or_else(Uuid::nil, |row| row.id);
    let counts = counts(&mut write, kinds, here, account).await?;
    let person = found
        .filter(|row| row.membership.is_some() || counts.values().any(|count| *count > 0))
        .map(|row| AssignedTo {
            account_id: row.id.to_string(),
            membership_id: row.membership.map(|id| id.to_string()),
            person: Named {
                username: row.username,
                name: row.name,
            },
        });
    Ok(Assigned { person, counts })
}

/// The workspace of an Owner or Admin, and which of the two they are.
async fn manager(
    write: &mut Write,
    workspace: &WorkspaceContext,
    token: &str,
) -> Result<(Uuid, Role), Failure> {
    let actor = sqlx::query!(
        r#"SELECT workspace_id,role AS "role: Role" FROM active_membership($1,$2,$3,$4,$5)"#,
        digest(token),
        workspace.actor.instance_id,
        workspace.actor.account_id,
        workspace.workspace_id,
        workspace.membership_id
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::Unauthorized)?;
    actor
        .workspace_id
        .zip(actor.role.filter(|r| r.manages()))
        .ok_or(Failure::Forbidden)
}

/// Somebody who is no member any more, with what nobody took over.
#[derive(Serialize, ToSchema)]
#[schema(as = LeftWithRecords)]
pub(super) struct Gone {
    account_id: String,
    #[serde(flatten)]
    person: Named,
    #[schema(value_type = BTreeMap<String, i64>)]
    counts: Counts,
}

/// However they left: removed without a new owner, in a handover that broke off, or by themselves.
pub(super) async fn left(
    db: &Database,
    kinds: Kinds,
    input: WorkspaceContext,
    token: &str,
    destination: &str,
) -> Result<Vec<Gone>, Failure> {
    let workspace = input.at(destination)?;
    let mut write = Write::reading(db).await?;
    let (here, _) = manager(&mut write, &workspace, token).await?;
    let mut all: BTreeMap<Uuid, Counts> = BTreeMap::new();
    for kind in kinds {
        if let Some(assignment) = kind.assignment() {
            for (person, count) in (assignment.left)(write.db(), here).await? {
                all.entry(person)
                    .or_default()
                    .insert(kind.name().to_owned(), count);
            }
        }
    }
    let ids: Vec<_> = all.keys().copied().collect();
    let people = sqlx::query!(
        "SELECT id,username,name FROM accounts WHERE id=ANY($1) ORDER BY lower(username)",
        &ids
    )
    .fetch_all(write.db())
    .await?;
    Ok(people
        .into_iter()
        .map(|row| Gone {
            account_id: row.id.to_string(),
            person: Named {
                username: row.username,
                name: row.name,
            },
            counts: all.remove(&row.id).unwrap_or_default(),
        })
        .collect())
}
