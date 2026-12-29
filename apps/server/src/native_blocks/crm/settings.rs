//! The settings of the CRM. Everyone sees them, and the Owner and Admins change them.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::rates::{self, ChangeCurrency, OtherCurrency};
use crate::bank::Bank;
use crate::platform::{Database, Failure, Role, Turn, WorkspaceContext, Write, digest};

#[derive(Serialize, ToSchema)]
pub(crate) struct CrmSettings {
    /// Whether a new contact brings the company of their address along, if it is not there yet.
    creates_companies: bool,
    /// Whether the company of a deal becomes a customer when that is won.
    won_makes_customer: bool,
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
    /// Missing if it stays as it is.
    won_makes_customer: Option<bool>,
    /// Missing if they stay as they are.
    currency: Option<ChangeCurrency>,
}

pub(crate) async fn read(
    db: &Database,
    bank: &Bank,
    input: WorkspaceContext,
    token: &str,
) -> Result<CrmSettings, Failure> {
    let mut reading = Write::reading(db).await?;
    let row = sqlx::query!(
        r#"SELECT actor.membership_id AS "membership?", w.id AS "workspace?", w.currency AS "currency?",
            coalesce(s.creates_companies, true) AS "creates_companies!",
            coalesce(s.won_makes_customer, true) AS "won_makes_customer!"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN workspaces w ON w.id = actor.workspace_id
        LEFT JOIN crm_settings s ON s.workspace_id = actor.workspace_id"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        input.workspace_id,
        input.membership_id,
    )
    .fetch_optional(reading.db())
    .await?
    .ok_or(Failure::Unauthorized)?;
    row.membership.ok_or(Failure::Forbidden)?;
    let (id, currency) = row.workspace.zip(row.currency).ok_or(Failure::Forbidden)?;
    Ok(CrmSettings {
        creates_companies: row.creates_companies,
        won_makes_customer: row.won_makes_customer,
        currency,
        currencies: rates::read(reading.db(), id).await?,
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
    if input.creates_companies.is_some() || input.won_makes_customer.is_some() {
        sqlx::query!(
            "INSERT INTO crm_settings AS s (workspace_id, creates_companies, won_makes_customer)
            VALUES ($1, coalesce($2, true), coalesce($3, true))
            ON CONFLICT (workspace_id) DO UPDATE SET
                creates_companies = coalesce($2, s.creates_companies),
                won_makes_customer = coalesce($3, s.won_makes_customer)",
            id,
            input.creates_companies,
            input.won_makes_customer,
        )
        .execute(turn.db())
        .await?;
    }
    if let Some(wish) = input.currency {
        rates::change(turn.db(), id, wish).await?;
    }
    turn.commit().await
}
