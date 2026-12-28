//! The settings of the CRM. Everyone sees them, and the Owner and Admins change them.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::platform::{Database, Failure, Role, Turn, WorkspaceContext, digest};

#[derive(Serialize, ToSchema)]
pub(crate) struct CrmSettings {
    /// Whether a new contact brings the company of their address along, if it is not there yet.
    creates_companies: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeCrmSettings {
    workspace: WorkspaceContext,
    creates_companies: bool,
}

pub(crate) async fn read(
    db: &Database,
    input: WorkspaceContext,
    token: &str,
) -> Result<CrmSettings, Failure> {
    let row = sqlx::query!(
        r#"SELECT actor.membership_id AS "membership?",
            coalesce(s.creates_companies, true) AS "creates_companies!"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN crm_settings s ON s.workspace_id = actor.workspace_id"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        input.workspace_id,
        input.membership_id,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    row.membership.ok_or(Failure::Forbidden)?;
    Ok(CrmSettings {
        creates_companies: row.creates_companies,
    })
}

pub(crate) async fn change(
    db: &Database,
    input: ChangeCrmSettings,
    token: &str,
    route: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(route)?;
    let mut turn = Turn::take(db, &workspace, token, Role::manages).await?;
    let id = turn.workspace;
    sqlx::query!(
        "INSERT INTO crm_settings (workspace_id, creates_companies) VALUES ($1, $2)
        ON CONFLICT (workspace_id) DO UPDATE SET creates_companies = EXCLUDED.creates_companies",
        id,
        input.creates_companies,
    )
    .execute(turn.db())
    .await?;
    turn.commit().await
}
