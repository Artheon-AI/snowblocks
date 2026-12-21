use crate::{
    accounts::digest,
    instance::Instance,
    sessions::{AccountContext, Failure},
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Role {
    Owner,
    Admin,
    Editor,
    Viewer,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Workspace {
    #[serde(rename = "workspace_id")]
    id: String,
    name: String,
    role: Role,
}

impl Workspace {
    fn read(row: &tokio_postgres::Row) -> Result<Self, Failure> {
        Ok(Self {
            id: row.get("workspace_id"),
            name: row.get("name"),
            role: match row.get("role") {
                "owner" => Role::Owner,
                "admin" => Role::Admin,
                "editor" => Role::Editor,
                "viewer" => Role::Viewer,
                _ => return Err(Failure::Unavailable),
            },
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
            "SELECT a.instance_admin, w.id::text AS workspace_id, w.name, m.role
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
    instance: &Instance,
    input: CreateWorkspace,
    token: &str,
) -> Result<Workspace, Failure> {
    let name = input.name.trim();
    let invalid = if name.is_empty()
        || name.chars().count() > 100
        || input.name.chars().any(char::is_control)
    {
        Some(Failure::InvalidName)
    } else if !(1..=128).contains(&input.creation_id.len())
        || !input
            .creation_id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        Some(Failure::InvalidRequest)
    } else {
        None
    };
    if let Some(error) = invalid {
        // The create function checks authority under lock for valid writes.
        // Invalid fields must not mask stale sessions or lost privileges.
        let actor = instance
            .db()
            .query_opt(
                "SELECT a.instance_admin FROM active_session($1,$2,$3) actor
             JOIN accounts a ON a.id = actor.account_id",
                &[
                    &digest(token),
                    &input.actor.instance_id,
                    &input.actor.account_id,
                ],
            )
            .await
            .map_err(|_| Failure::Unavailable)?
            .ok_or(Failure::Unauthorized)?;
        return Err(if actor.get(0) {
            error
        } else {
            Failure::Forbidden
        });
    }
    let row = instance
        .db()
        .query_one(
            "SELECT * FROM create_workspace($1,$2,$3,$4,$5,$6)",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.creation_id,
                &name,
                &input.first_setup,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get("outcome") {
        "ok" => Workspace::read(&row),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "conflict" => Err(Failure::AccessChanged),
        _ => Err(Failure::Unavailable),
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct WorkspaceContext {
    actor: AccountContext,
    workspace_id: String,
}

pub(crate) async fn open(
    instance: &Instance,
    input: WorkspaceContext,
    token: &str,
    destination: &str,
) -> Result<Workspace, Failure> {
    if input.workspace_id != destination {
        return Err(Failure::InvalidRequest);
    }
    let row = instance
        .db()
        .query_opt(
            "SELECT w.id::text AS workspace_id, w.name, m.role
             FROM active_session($1,$2,$3) actor
             LEFT JOIN memberships m ON m.account_id = actor.account_id AND m.workspace_id::text = $4
             LEFT JOIN workspaces w ON w.id = m.workspace_id",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &destination,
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
