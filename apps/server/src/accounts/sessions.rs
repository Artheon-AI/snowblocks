use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::PgExecutor;
use utoipa::ToSchema;
use uuid::Uuid;

use super::credentials::possible_name;
use super::hashing::STRANGERS;
use super::limits::{self, PASSWORDS_FOR_A_NAME, PASSWORDS_FOR_AN_ACCOUNT};
use super::turn::person;
use crate::platform::{AccountContext, Database, Failure, digest, id, is_secret, secret};
use Failure::{InvalidCredentials, Unavailable};

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SignIn {
    pub instance_id: String,
    /// The username or the email address of the account.
    pub username: String,
    pub password: String,
    /// Only from an app that keeps its session itself: 128 random bits in lowercase hexadecimal,
    /// drawn for this sign-in and repeated when it is sent again. The session is then the one of
    /// an app, which lets no other app and no terminal in. The same bits again end the session
    /// that they began before, because its answer got lost.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_proof: Option<String>,
}

/// What is kept of the proof of an app that asked for the password itself. A session that begins
/// with one says from the start that it is the one of an app, and never counts as one of a browser.
pub(crate) fn app(proof: Option<&str>) -> Result<Option<Vec<u8>>, Failure> {
    match proof {
        Some(proof) if !is_secret(proof) => Err(Failure::InvalidRequest),
        proof => Ok(proof.map(|proof| digest(&format!("app:{proof}")))),
    }
}

/// How long each sign-in waits while many names are tried. Together with the places in
/// `hashing::STRANGERS` this bounds how many passwords strangers can test in a second.
/// Everyone waits by themselves, so that a few of them do not hold up the others.
const PACE: Duration = Duration::from_secs(4);

pub(crate) async fn sign_in(
    db: &Database,
    input: SignIn,
    current: Option<&str>,
    device: &str,
) -> Result<String, Failure> {
    if Some(&*input.instance_id) != db.id() || !possible_name(&input.username) {
        return Err(InvalidCredentials);
    }
    let app = app(input.app_proof.as_deref())?;
    // Taken before the attempt is counted, so that only passwords that are checked count.
    let place = STRANGERS.enter()?;
    let account = sqlx::query!(
        "SELECT id, password_hash FROM accounts
        WHERE lower(username) = lower($1) OR lower(email) = lower($1)",
        input.username,
    )
    .fetch_optional(db.pool()?)
    .await?;
    let name = input.username.to_ascii_lowercase();
    let mut attempt = limits::reserve(db, PASSWORDS_FOR_A_NAME, &name).await?;
    // Both names of an account share a limit. Saying that it is used up would tell that they
    // belong to one account, so the answer is then the one for a wrong password. An unknown
    // name takes the same steps.
    let whom = account.as_ref().map_or(name, |found| found.id.to_string());
    let checks = match limits::reserve(db, PASSWORDS_FOR_AN_ACCOUNT, &whom).await {
        Ok(shared) => {
            attempt.join(shared);
            true
        }
        Err(Failure::RateLimited) => false,
        Err(failure) => return Err(failure),
    };
    if attempt.crowded {
        tokio::time::sleep(PACE).await;
    }
    let hash = account.as_ref().filter(|_| checks);
    let hash = hash.map(|found| found.password_hash.clone());
    let checked = place.matches(hash, input.password).await;
    drop(place);
    attempt.settle(db, checked, InvalidCredentials).await?;
    // Without an account no password is right.
    let account = account.ok_or(InvalidCredentials)?;
    begin(
        db.pool()?,
        account.id,
        &account.password_hash,
        current,
        device,
        app,
    )
    .await
}

/// A session for an account whose password was right a moment ago. None begins if the password
/// changed since, or for a browser whose session `current` still goes on. It also works inside a
/// write, such as the one that made the account. With `app` it is the one of an app.
pub(crate) async fn begin(
    db: impl PgExecutor<'_>,
    account: Uuid,
    password_hash: &str,
    current: Option<&str>,
    device: &str,
    app: Option<Vec<u8>>,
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
        INSERT INTO sessions (account_id, token_hash, expires_at, device, client_proof, kind)
        SELECT id, $3, clock_timestamp() + interval '30 days', $4, $6,
            CASE WHEN $6::bytea IS NULL THEN 'browser' ELSE 'desktop' END FROM accounts
        WHERE id = $1 AND password_hash = $2 AND NOT EXISTS (
            SELECT FROM sessions WHERE token_hash = $5 AND expires_at > clock_timestamp()
        ) FOR NO KEY UPDATE
        ON CONFLICT (client_proof) DO UPDATE SET account_id = excluded.account_id,
            token_hash = excluded.token_hash, expires_at = excluded.expires_at,
            device = excluded.device, created_at = excluded.created_at",
        account,
        password_hash,
        digest(&token),
        device,
        current.map(digest),
        app,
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
    created_at: String,
}

/// Where the person themselves is signed in. Agents are not among them, because theirs come and go
/// by the hour.
pub(crate) async fn list(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<Vec<Session>, Failure> {
    let sessions = sqlx::query_as!(
        Session,
        r#"SELECT s.id::text AS "id!", s.id = actor.id AS "current!", s.device,
            to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "created_at!"
        FROM active_session($1,$2,$3) actor
        JOIN sessions s ON s.account_id = actor.account_id
        WHERE s.expires_at > statement_timestamp() AND s.kind <> 'agent'
        ORDER BY 2 DESC, s.created_at DESC, s.id"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_all(db.pool()?)
    .await?;
    // An agent can ask while the person is signed in nowhere.
    if sessions.is_empty() {
        person(db, actor, token).await?;
    }
    Ok(sessions)
}

/// Only a successful deletion of this very session can clear the browser cookie.
pub(crate) async fn revoke(db: &Database, input: &Revoke, token: &str) -> Result<bool, Failure> {
    sqlx::query_scalar!(
        r#"WITH actor AS (SELECT * FROM active_session($1,$2,$3)),
            ended AS (
                DELETE FROM sessions s USING actor
                WHERE s.account_id = actor.account_id AND s.id = $4
                RETURNING s.id
            )
        SELECT EXISTS (SELECT FROM ended WHERE ended.id = actor.id) AS "own!" FROM actor"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        id(&input.session_id),
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)
}
