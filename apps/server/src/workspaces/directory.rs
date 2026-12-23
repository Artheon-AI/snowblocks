use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::accounts::{self, AccountTurn};
use crate::platform::{
    AccountContext, Database, Failure, Instance, Role, WorkspaceContext, digest, valid_name,
    valid_operation,
};

#[derive(Serialize, ToSchema)]
pub(crate) struct Workspace {
    #[serde(rename = "workspace_id")]
    id: String,
    /// The account's current stay in this workspace. Rejoining issues another.
    membership_id: String,
    name: String,
    role: Role,
}

impl Workspace {
    pub(crate) fn read(row: &tokio_postgres::Row) -> Result<Self, Failure> {
        Ok(Self {
            id: row.get("workspace_id"),
            membership_id: row.get("membership_id"),
            name: row.get("name"),
            role: Role::read(row.get("role"))?,
        })
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Directory {
    can_create: bool,
    workspaces: Vec<Workspace>,
}

pub(crate) async fn list(
    instance: &Instance,
    actor: AccountContext,
    token: &str,
) -> Result<Directory, Failure> {
    let rows = instance
        .db()
        .query(
            "SELECT a.instance_admin, w.id::text AS workspace_id, m.id::text AS membership_id,
                    w.name, m.role
             FROM active_session($1,$2,$3) actor
             JOIN accounts a ON a.id = actor.account_id
             LEFT JOIN memberships m ON m.account_id = a.id
             LEFT JOIN workspaces w ON w.id = m.workspace_id
             ORDER BY w.created_at, w.id",
            &[&digest(token), &actor.instance_id, &actor.account_id],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    Ok(Directory {
        can_create: first.get("instance_admin"),
        workspaces: rows
            .iter()
            .filter(|row| row.get::<_, Option<&str>>("workspace_id").is_some())
            .map(Workspace::read)
            .collect::<Result<_, _>>()?,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CreateWorkspace {
    actor: AccountContext,
    creation_id: String,
    name: String,
    first_setup: bool,
}

pub(crate) async fn create(
    db: &Database,
    input: CreateWorkspace,
    token: &str,
) -> Result<Workspace, Failure> {
    let CreateWorkspace {
        actor,
        creation_id,
        name,
        first_setup,
    } = input;
    let invalid = if !valid_name(&name) {
        Some(Failure::InvalidName)
    } else if !valid_operation(&creation_id) {
        Some(Failure::InvalidRequest)
    } else {
        None
    };
    if let Some(error) = invalid {
        // Invalid fields must not mask an ended session or lost privileges.
        let person = accounts::person(db, &actor, token).await?;
        return Err(if person.instance_admin {
            error
        } else {
            Failure::Forbidden
        });
    }
    let name = name.trim();
    let (mut turn, person) = AccountTurn::take(db, &actor, token).await?;
    if !person.instance_admin {
        return Err(Failure::Forbidden);
    }
    let account = turn.account;
    // The first workspace is made in the setup, and only that one.
    let made = sqlx::query_scalar!(
        "INSERT INTO workspaces (created_by, creation_id, name, first_setup)
        SELECT $1, $2, $3, $4 WHERE $4 = (NOT EXISTS (SELECT FROM workspaces))
        ON CONFLICT DO NOTHING RETURNING id",
        account,
        creation_id,
        name,
        first_setup,
    )
    .fetch_optional(turn.db())
    .await?;
    if let Some(workspace) = made {
        sqlx::query!(
            "INSERT INTO memberships (workspace_id, account_id, role) VALUES ($1, $2, 'owner')",
            workspace,
            account,
        )
        .execute(turn.db())
        .await?;
    }
    // The same request may have made it before. Say so only if it asks for the same, and only
    // while the person is still a member.
    let workspace = sqlx::query_as!(
        Workspace,
        r#"SELECT w.id::text AS "id!", m.id::text AS "membership_id!", w.name,
            m.role AS "role: Role"
        FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
        WHERE w.creation_id = $2 AND w.created_by = $1 AND w.name = $3 AND w.first_setup = $4
            AND m.account_id = $1"#,
        account,
        creation_id,
        name,
        first_setup,
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::AccessChanged)?;
    turn.commit().await?;
    Ok(workspace)
}

pub(crate) async fn open(
    instance: &Instance,
    input: WorkspaceContext,
    token: &str,
) -> Result<Workspace, Failure> {
    let row = instance
        .db()
        .query_opt(
            "SELECT w.id::text AS workspace_id, actor.membership_id::text AS membership_id,
                    w.name, actor.role
             FROM active_membership($1,$2,$3,$4,$5) actor
             LEFT JOIN workspaces w ON w.id = actor.workspace_id",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.workspace_id,
                &input.membership_id,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Unauthorized)?;
    if row.get::<_, Option<&str>>("workspace_id").is_none() {
        return Err(Failure::Forbidden);
    }
    Workspace::read(&row)
}
