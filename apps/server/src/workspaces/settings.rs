//! The time zone and the currency of a workspace. Everyone sees them, and the Owner and Admins
//! change them.

use serde::Deserialize;
use snowblocks_actions::amount::CURRENCIES;
use utoipa::ToSchema;

use crate::platform::{Database, Failure, Role, Turn, WorkspaceContext, after};
use crate::records::Kinds;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Settings {
    /// By its name in the IANA database, such as `Europe/Prague`.
    time_zone: String,
    /// By its ISO code, such as `EUR`.
    currency: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeSettings {
    workspace: WorkspaceContext,
    /// What the person saw.
    from: Settings,
    /// What they want. Whatever is the same as in `from` stays as it is saved.
    to: Settings,
}

pub(crate) async fn change(
    db: &Database,
    kinds: Kinds,
    input: ChangeSettings,
    token: &str,
    route: &str,
) -> Result<(), Failure> {
    let ChangeSettings {
        workspace,
        from,
        to,
    } = input;
    let workspace = workspace.at(route)?;
    // An unknown value must not mask an ended session or a lost role.
    workspace.allows(db, token, Role::manages).await?;
    if to.currency != from.currency && !CURRENCIES.contains(&&*to.currency) {
        return Err(Failure::InvalidCurrency);
    }
    if to.time_zone != from.time_zone && !is_time_zone(db, &to.time_zone).await? {
        return Err(Failure::InvalidTimeZone);
    }
    let mut turn = Turn::take(db, &workspace, token, Role::manages).await?;
    let id = turn.workspace;
    let saved = sqlx::query_as!(
        Settings,
        "SELECT time_zone, currency FROM workspaces WHERE id = $1",
        id,
    )
    .fetch_one(turn.db())
    .await?;
    let time_zone = after(saved.time_zone, &from.time_zone, to.time_zone);
    let before = saved.currency.clone();
    let currency = after(saved.currency, &from.currency, to.currency);
    let (time_zone, currency) = time_zone.zip(currency).ok_or(Failure::SettingsChanged)?;
    // Whoever follows it waits for every save that has begun, and only another currency is worth that.
    for kind in kinds.iter().filter(|_| currency != before) {
        kind.follow_currency(turn.db(), id, &currency).await?;
    }
    sqlx::query!(
        "UPDATE workspaces SET time_zone = $2, currency = $3 WHERE id = $1",
        id,
        time_zone,
        currency,
    )
    .execute(turn.db())
    .await?;
    turn.commit().await
}

/// PostgreSQL finds the days of a workspace, so it decides which time zones there are. It also has
/// `Factory`, which stands for none.
async fn is_time_zone(db: &Database, name: &str) -> Result<bool, Failure> {
    let known = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM pg_timezone_names z WHERE z.name = $1 AND z.name <> 'Factory')
            AS "known!""#,
        name,
    )
    .fetch_one(db.pool()?)
    .await?;
    Ok(known)
}
