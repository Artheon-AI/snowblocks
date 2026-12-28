//! The time zone and the currency of a workspace. Everyone sees them, and the Owner and Admins
//! change them.
use std::sync::LazyLock;

use serde::Deserialize;
use utoipa::ToSchema;

use crate::platform::{Database, Failure, Role, Turn, WorkspaceContext};

/// The web client offers the same ones.
static CURRENCIES: LazyLock<Vec<&str>> = LazyLock::new(|| {
    #[expect(clippy::expect_used, reason = "it is part of the program")]
    serde_json::from_str(include_str!("../../../../catalog/currencies.json"))
        .expect("the list is valid")
});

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

/// One of them after a change, or nothing if somebody else changed it to something else.
fn after(saved: String, from: &str, to: String) -> Option<String> {
    if to == from {
        Some(saved)
    } else {
        (saved == from || saved == to).then_some(to)
    }
}

pub(crate) async fn change(
    db: &Database,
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
    let currency = after(saved.currency, &from.currency, to.currency);
    let (time_zone, currency) = time_zone.zip(currency).ok_or(Failure::SettingsChanged)?;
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

#[cfg(test)]
mod tests {
    use super::after;

    #[test]
    fn only_what_the_person_saw_is_replaced() {
        let after =
            |saved: &str, from: &str, to: &str| after(saved.to_owned(), from, to.to_owned());
        assert_eq!(after("EUR", "EUR", "CZK").as_deref(), Some("CZK"));
        // Again after a lost reply, and two who want the same.
        assert_eq!(after("CZK", "EUR", "CZK").as_deref(), Some("CZK"));
        // Somebody else chose this one, and nobody meant to change it.
        assert_eq!(after("USD", "EUR", "EUR").as_deref(), Some("USD"));
        assert_eq!(after("USD", "EUR", "CZK"), None);
    }
}
