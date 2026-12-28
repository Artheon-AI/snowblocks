use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::accounts::{self, AccountTurn, Named};
use crate::platform::{
    AccountContext, Database, Failure, Role, WorkspaceContext, digest, valid_name, valid_operation,
};

#[derive(Serialize, Deserialize, ToSchema)]
pub struct Workspace {
    #[serde(rename = "workspace_id")]
    pub id: String,
    /// The account's current stay in this workspace. Rejoining issues another.
    pub membership_id: String,
    pub name: String,
    pub role: Role,
    /// The ID of its picture, or nothing while it has none.
    pub picture: Option<String>,
    /// By its name in the IANA database, such as `Europe/Prague`. Its days are those of filters.
    pub time_zone: String,
    /// By its ISO code, such as `EUR`.
    pub currency: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Directory {
    /// Whoever asks, as the others see them now.
    person: Named,
    /// The ID of their photo, or nothing while they have none.
    photo: Option<String>,
    can_create: bool,
    workspaces: Vec<Workspace>,
}

pub(crate) async fn list(
    db: &Database,
    actor: AccountContext,
    token: &str,
) -> Result<Directory, Failure> {
    let rows = sqlx::query!(
        r#"SELECT a.username AS "username!", a.name AS "called!",
            a.instance_admin AS "instance_admin!", w.id::text AS "id?",
            m.id::text AS "membership?", w.name AS "name?", m.role AS "role?: Role",
            mine.id::text AS "photo?", p.id::text AS "picture?",
            w.time_zone AS "time_zone?", w.currency AS "currency?"
        FROM active_session($1,$2,$3) actor
        JOIN accounts a ON a.id = actor.account_id
        LEFT JOIN memberships m ON m.account_id = a.id
        LEFT JOIN workspaces w ON w.id = m.workspace_id
        LEFT JOIN pictures mine ON mine.account_id = a.id
        LEFT JOIN pictures p ON p.workspace_id = w.id
        ORDER BY w.created_at, w.id"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_all(db.pool()?)
    .await?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    Ok(Directory {
        person: Named {
            username: first.username.clone(),
            name: first.called.clone(),
        },
        photo: first.photo.clone(),
        can_create: first.instance_admin,
        workspaces: rows
            .into_iter()
            // Whoever belongs nowhere has one row that names no workspace.
            .filter_map(|row| {
                Some(Workspace {
                    id: row.id?,
                    membership_id: row.membership?,
                    name: row.name?,
                    role: row.role?,
                    picture: row.picture,
                    time_zone: row.time_zone?,
                    currency: row.currency?,
                })
            })
            .collect(),
    })
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CreateWorkspace {
    pub actor: AccountContext,
    pub creation_id: String,
    pub name: String,
    pub first_setup: bool,
    /// Where the person is. Without one, or if the server does not know it, it is `UTC`.
    pub time_zone: Option<String>,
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
        time_zone,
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
    // Only the first setup insists on being first. A page that does not know yet that the last
    // workspace was deleted can still make another one.
    let made = sqlx::query_scalar!(
        "INSERT INTO workspaces (created_by, creation_id, name, first_setup, time_zone)
        SELECT $1, $2, $3, $4, coalesce((SELECT z.name FROM pg_timezone_names z
            WHERE z.name = $5 AND z.name <> 'Factory'), 'UTC') WHERE NOT $4 OR NOT EXISTS (SELECT FROM workspaces)
        ON CONFLICT DO NOTHING RETURNING id",
        account,
        creation_id,
        name,
        first_setup,
        time_zone,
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
    // while the person is still a member. Someone may have renamed it since.
    let workspace = sqlx::query_as!(
        Workspace,
        r#"SELECT w.id::text AS "id!", m.id::text AS "membership_id!", w.name AS "name!",
            m.role AS "role!: Role", p.id::text AS "picture?", w.time_zone AS "time_zone!", w.currency AS "currency!"
        FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
        LEFT JOIN pictures p ON p.workspace_id = w.id
        WHERE w.creation_id = $2 AND w.created_by = $1 AND w.first_setup = $4
            AND (w.name = $3 OR w.named_at > 0)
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
    db: &Database,
    input: WorkspaceContext,
    token: &str,
) -> Result<Workspace, Failure> {
    let row = sqlx::query!(
        r#"SELECT w.id::text AS "id?", actor.membership_id::text AS "membership?",
            w.name AS "name?", actor.role AS "role?: Role", p.id::text AS "picture?",
            w.time_zone AS "time_zone?", w.currency AS "currency?"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN workspaces w ON w.id = actor.workspace_id
        LEFT JOIN pictures p ON p.workspace_id = w.id"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        input.workspace_id,
        input.membership_id,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    let found = || {
        Some(Workspace {
            id: row.id?,
            membership_id: row.membership?,
            name: row.name?,
            role: row.role?,
            picture: row.picture,
            time_zone: row.time_zone?,
            currency: row.currency?,
        })
    };
    found().ok_or(Failure::Forbidden)
}
