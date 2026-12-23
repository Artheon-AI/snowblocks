use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::credentials::possible_name;
use super::hashing::STRANGERS;
use super::limits::{self, PASSWORDS_FOR_A_NAME, PASSWORDS_FOR_AN_ACCOUNT};
use crate::platform::{AccountContext, Database, Failure, Instance, digest, id, secret};
use Failure::{InvalidCredentials, Unavailable};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SignIn {
    pub(crate) instance_id: String,
    /// The username or the email address of the account.
    pub(crate) username: String,
    pub(crate) password: String,
}

/// How long each sign-in waits while many names are tried. Together with the places in
/// `hashing::STRANGERS` this bounds how many passwords strangers can test in a second.
/// Everyone waits by themselves, so that a few of them do not hold up the others.
const PACE: Duration = Duration::from_secs(4);

pub(crate) async fn sign_in(
    database: &Database,
    instance: Instance,
    input: SignIn,
    current: Option<&str>,
    device: &str,
) -> Result<(Instance, String), Failure> {
    if input.instance_id != instance.id || !possible_name(&input.username) {
        return Err(InvalidCredentials);
    }
    // Taken before the attempt is counted, so that only passwords that are checked count.
    let place = STRANGERS.enter()?;
    let account = instance
        .db()
        .query_opt(
            "SELECT id::text, password_hash FROM accounts
             WHERE lower(username) = lower($1) OR lower(email) = lower($1)",
            &[&input.username],
        )
        .await
        .map_err(|_| Unavailable)?;
    let name = input.username.to_ascii_lowercase();
    let mut attempt = limits::reserve(&instance, PASSWORDS_FOR_A_NAME, &name).await?;
    // Both names of an account share a limit. Saying that it is used up would tell that they
    // belong to one account, so the answer is then the one for a wrong password. An unknown
    // name takes the same steps.
    let whom = account.as_ref().map_or(&*name, |row| row.get(0));
    let checks = match limits::reserve(&instance, PASSWORDS_FOR_AN_ACCOUNT, whom).await {
        Ok(shared) => {
            attempt.join(shared);
            true
        }
        Err(Failure::RateLimited) => false,
        Err(failure) => return Err(failure),
    };
    // Others can use the connection while this one waits and works.
    drop(instance);
    if attempt.crowded {
        tokio::time::sleep(PACE).await;
    }
    let hash = account.as_ref().filter(|_| checks).map(|row| row.get(1));
    let checked = place.matches(hash, input.password).await;
    drop(place);
    drop(
        attempt
            .settle(database, checked, InvalidCredentials)
            .await?,
    );
    // Without an account no password is right.
    let account = account.ok_or(InvalidCredentials)?;
    let id = id(account.get(0)).ok_or(Unavailable)?;
    let mut db = database.pool()?.acquire().await?;
    let token = begin(&mut db, id, account.get(1), current, device).await?;
    let instance = database.acquire().await.ok_or(Unavailable)?;
    Ok((instance, token))
}

/// A session for an account whose password was right a moment ago. None begins if the password
/// changed since, or for a browser whose session `current` still goes on. It also works inside a
/// write, such as the one that made the account.
pub(crate) async fn begin(
    db: &mut PgConnection,
    account: Uuid,
    password_hash: &str,
    current: Option<&str>,
    device: &str,
) -> Result<String, Failure> {
    let token = secret().map_err(|_| Unavailable)?;
    // One statement holds the account and compares the password again. Whoever changes it
    // holds the account too and then ends every session, also one that began just before.
    let begun = sqlx::query!(
        "WITH expired AS (
            DELETE FROM sessions WHERE id IN (
                SELECT id FROM sessions WHERE expires_at <= clock_timestamp()
                ORDER BY expires_at LIMIT 64 FOR UPDATE SKIP LOCKED
            )
        )
        INSERT INTO sessions (account_id, token_hash, expires_at, device)
        SELECT id, $3, clock_timestamp() + interval '30 days', $4 FROM accounts
        WHERE id = $1 AND password_hash = $2 AND NOT EXISTS (
            SELECT FROM sessions WHERE token_hash = $5 AND expires_at > clock_timestamp()
        ) FOR NO KEY UPDATE",
        account,
        password_hash,
        digest(&token),
        device,
        current.map(digest),
    )
    .execute(db)
    .await?;
    if begun.rows_affected() == 1 {
        Ok(token)
    } else {
        Err(Failure::AccessChanged)
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Revoke {
    actor: AccountContext,
    session_id: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Session {
    id: String,
    current: bool,
    device: String,
    created_at: Option<String>,
}

pub(crate) async fn list(
    instance: &Instance,
    actor: AccountContext,
    token: &str,
) -> Result<Vec<Session>, Failure> {
    let rows = instance
        .db()
        .query(
            "SELECT s.id::text, s.id = actor.id, s.device,
             to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')
             FROM active_session($1,$2,$3) actor
             JOIN sessions s ON s.account_id = actor.account_id
             WHERE s.expires_at > statement_timestamp()
             ORDER BY 2 DESC, s.created_at DESC NULLS LAST, s.id",
            &[&digest(token), &actor.instance_id, &actor.account_id],
        )
        .await
        .map_err(|_| Unavailable)?;
    if rows.is_empty() {
        return Err(Failure::Unauthorized);
    }
    Ok(rows
        .iter()
        .map(|row| Session {
            id: row.get(0),
            current: row.get(1),
            device: row.get(2),
            created_at: row.get(3),
        })
        .collect())
}

/// Only a successful deletion of this very session can clear the browser cookie.
pub(crate) async fn revoke(
    instance: &Instance,
    input: Revoke,
    token: &str,
) -> Result<bool, Failure> {
    let row = instance
        .db()
        .query_opt(
            "WITH actor AS (SELECT * FROM active_session($1,$2,$3)),
                  ended AS (
                    DELETE FROM sessions s USING actor
                    WHERE s.account_id = actor.account_id AND s.id::text = $4
                    RETURNING s.id
                  )
             SELECT EXISTS (SELECT FROM ended WHERE ended.id = actor.id) FROM actor",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.session_id,
            ],
        )
        .await
        .map_err(|_| Unavailable)?
        .ok_or(Failure::Unauthorized)?;
    Ok(row.get(0))
}
