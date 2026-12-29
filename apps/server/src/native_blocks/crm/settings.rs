//! The settings of the CRM. Everyone sees them, and the Owner and Admins change them.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::rates::{self, ChangeCurrency, OtherCurrency};
use crate::bank::Bank;
use crate::platform::{Database, Failure, Role, Turn, WorkspaceContext, digest};

#[derive(Serialize, ToSchema)]
pub(crate) struct CrmSettings {
    /// Whether a new contact brings the company of their address along, if it is not there yet.
    creates_companies: bool,
    /// The currency of the workspace, by its ISO code.
    currency: String,
    /// Those that a deal can be in as well, by their codes.
    currencies: Vec<OtherCurrency>,
    /// Whether this server asks the bank for the rate of the day.
    asks_bank: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeCrmSettings {
    workspace: WorkspaceContext,
    /// Missing if it stays as it is.
    creates_companies: Option<bool>,
    /// Missing if they stay as they are.
    currency: Option<ChangeCurrency>,
}

pub(crate) async fn read(
    db: &Database,
    bank: &Bank,
    input: WorkspaceContext,
    token: &str,
) -> Result<CrmSettings, Failure> {
    let row = sqlx::query!(
        r#"SELECT actor.membership_id AS "membership?", w.id AS "workspace?", w.currency AS "currency?",
            coalesce(s.creates_companies, true) AS "creates_companies!"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN workspaces w ON w.id = actor.workspace_id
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
    let (id, currency) = row.workspace.zip(row.currency).ok_or(Failure::Forbidden)?;
    Ok(CrmSettings {
        creates_companies: row.creates_companies,
        currency,
        currencies: rates::read(db, id).await?,
        asks_bank: bank.is_asked(),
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
    if let Some(wanted) = input.creates_companies {
        sqlx::query!(
            "INSERT INTO crm_settings (workspace_id, creates_companies) VALUES ($1, $2)
        ON CONFLICT (workspace_id) DO UPDATE SET creates_companies = EXCLUDED.creates_companies",
            id,
            wanted,
        )
        .execute(turn.db())
        .await?;
    }
    if let Some(wish) = input.currency {
        rates::change(turn.db(), id, wish).await?;
    }
    turn.commit().await
}
