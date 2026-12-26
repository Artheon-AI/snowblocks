//! What an agent holds once someone allowed it: an access for an hour, and something that renews it
//! once. Whatever comes a second time ends all of it, because then two have it.
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use uuid::Uuid;

use super::http::Refusal;
use super::registrations::website;
use crate::accounts::guessed;
use crate::platform::{Database, Failure, Write, digest, id, inside, secret};

/// How long an access works before the agent renews it.
pub(super) const SECONDS: u16 = 3600;

pub(super) struct Issued {
    pub(super) access: String,
    pub(super) renewal: String,
}

/// What a program gives for its first access.
pub(super) struct Exchange<'a> {
    pub(super) client: &'a str,
    pub(super) code: &'a str,
    pub(super) verifier: &'a str,
    pub(super) redirect: &'a str,
}

/// A program that is not registered at this address has to do that first, and hears so before
/// anything else. Many then do it by themselves.
async fn known(db: &Database, client: &str, address: &str) -> Result<Uuid, Refusal> {
    let found = sqlx::query_scalar!(
        "SELECT id FROM agent_clients WHERE id = $1 AND address = $2",
        id(client),
        address,
    )
    .fetch_optional(db.pool()?)
    .await?;
    found.ok_or(Refusal::UnknownClient)
}

/// A code or a renewal that belongs to nothing.
async fn unknown(db: &Database) -> Refusal {
    match guessed(db, Failure::SignInUnknown).await {
        Failure::SignInUnknown => Refusal::InvalidGrant,
        limited => limited.into(),
    }
}

/// Begin a session for an agent. Only `/mcp` can use it, because nothing else knows what it is
/// called inside.
async fn begin(db: &mut PgConnection, agent: Uuid) -> Result<String, Refusal> {
    let token = secret().map_err(|_| Failure::Unavailable)?;
    sqlx::query!(
        "WITH expired AS (
            DELETE FROM sessions WHERE agent_id = $1 AND expires_at <= clock_timestamp())
        INSERT INTO sessions (account_id, token_hash, expires_at, device, kind, agent_id)
        SELECT account_id, $2, clock_timestamp() + make_interval(secs => $3), 'Agent', 'agent', id
        FROM agents WHERE id = $1",
        agent,
        digest(&inside(&token)),
        f64::from(SECONDS),
    )
    .execute(&mut *db)
    .await?;
    sqlx::query!(
        "UPDATE agent_clients c SET had_access_at = clock_timestamp()
        FROM agents g WHERE g.id = $1 AND c.id = g.client_id",
        agent,
    )
    .execute(db)
    .await?;
    Ok(token)
}

/// What an agent renews with: a part that stays the same and one that is new each time.
fn renewal(family: &str) -> Result<String, Refusal> {
    let next = secret().map_err(|_| Failure::Unavailable)?;
    Ok(format!("{family}.{next}"))
}

/// Give a program its access for the code of an approval. Any attempt uses up the code, also one
/// with the wrong proof. So every refusal that comes after the code was looked for saves that
/// first.
pub(super) async fn exchange(
    db: &Database,
    input: Exchange<'_>,
    address: &str,
) -> Result<Issued, Refusal> {
    let client = known(db, input.client, address).await?;
    let code = digest(input.code);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(input.verifier));
    let family = secret().map_err(|_| Failure::Unavailable)?;
    let renewal = renewal(&family)?;

    let mut write = Write::begin(db).await?;
    // Wait for whoever changes the password or uses the same code, and look for it again in the
    // next statement.
    let person = sqlx::query_scalar!(
        "SELECT a.id FROM agent_requests r JOIN sessions s ON s.id = r.session_id
        JOIN accounts a ON a.id = s.account_id
        WHERE r.code_hash = $1 FOR NO KEY UPDATE OF a",
        code,
    )
    .fetch_optional(write.db())
    .await?;
    let spent = sqlx::query!(
        r#"UPDATE agent_requests r SET used_at = clock_timestamp() FROM sessions s
        WHERE r.code_hash = $1 AND agent_request_state(r) = 'allowed'
            AND s.id = r.session_id AND s.expires_at > clock_timestamp()
        RETURNING r.redirect, r.code_expires_at > clock_timestamp() AND r.challenge = $2
            AND r.client_id = $3 AND r.redirect = $4 AS "proven!""#,
        code,
        challenge,
        client,
        input.redirect,
    )
    .fetch_optional(write.db())
    .await?;
    let (Some(person), Some(spent)) = (person, spent) else {
        // RFC 6749, section 4.1.2. The program never got its access, or someone else has the code
        // too. Either way it ends.
        let ended = sqlx::query!("DELETE FROM agents WHERE code_hash = $1", code)
            .execute(write.db())
            .await?;
        write.commit().await?;
        if ended.rows_affected() == 0 {
            return Err(unknown(db).await);
        }
        tracing::warn!("A code of an agent came twice, so its access ended.");
        return Err(Refusal::InvalidGrant);
    };
    if !spent.proven {
        write.commit().await?;
        return Err(Refusal::InvalidGrant);
    }
    let agent = sqlx::query_scalar!(
        "INSERT INTO agents (account_id, client_id, goes_to, code_hash, family_hash, renewal_hash)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        person,
        client,
        website(&spent.redirect),
        code,
        digest(&family),
        digest(&renewal),
    )
    .fetch_one(write.db())
    .await?;
    let access = begin(write.db(), agent).await?;
    write.commit().await?;
    Ok(Issued { access, renewal })
}

/// Renew an access. The one before goes on until its hour is over, because another part of the
/// same program may be using it.
pub(super) async fn renew(
    db: &Database,
    client: &str,
    given: &str,
    address: &str,
) -> Result<Issued, Refusal> {
    let client = known(db, client, address).await?;
    let (family, _) = given.split_once('.').ok_or(Refusal::InvalidGrant)?;
    let renewal = renewal(family)?;
    let mut write = Write::begin(db).await?;
    // Two that come at once wait for each other here, and the second sees what the first did.
    let agent = sqlx::query!(
        r#"SELECT id, renewal_hash = $3 AS "current!",
            used_at > clock_timestamp() - interval '90 days' AS "live!"
        FROM agents WHERE family_hash = $1 AND client_id = $2 FOR UPDATE"#,
        digest(family),
        client,
        digest(given),
    )
    .fetch_optional(write.db())
    .await?;
    let Some(agent) = agent else {
        drop(write);
        return Err(unknown(db).await);
    };
    if !agent.current || !agent.live {
        sqlx::query!("DELETE FROM agents WHERE id = $1", agent.id)
            .execute(write.db())
            .await?;
        write.commit().await?;
        if !agent.current {
            tracing::warn!("A renewal of an agent came twice, so its access ended.");
        }
        return Err(Refusal::InvalidGrant);
    }
    sqlx::query!(
        "UPDATE agents SET renewal_hash = $2, used_at = clock_timestamp() WHERE id = $1",
        agent.id,
        digest(&renewal),
    )
    .execute(write.db())
    .await?;
    let access = begin(write.db(), agent.id).await?;
    write.commit().await?;
    Ok(Issued { access, renewal })
}

/// Whether this is the access of an agent that someone allowed at this address. Notes that it was
/// used.
pub(super) async fn works(db: &Database, token: &str, address: &str) -> Result<bool, Failure> {
    let found = sqlx::query!(
        r#"SELECT g.id, g.used_at < statement_timestamp() - interval '1 minute' AS "stale!"
        FROM sessions s JOIN agents g ON g.id = s.agent_id JOIN agent_clients c ON c.id = g.client_id
        WHERE s.token_hash = $1 AND s.expires_at > statement_timestamp() AND c.address = $2"#,
        digest(&inside(token)),
        address,
    )
    .fetch_optional(db.pool()?)
    .await?;
    let Some(found) = found else {
        return Ok(false);
    };
    if found.stale {
        // Whoever renews or ends it at this moment does not have to wait.
        sqlx::query!(
            "UPDATE agents SET used_at = clock_timestamp() WHERE id IN (
                SELECT id FROM agents WHERE id = $1 FOR UPDATE SKIP LOCKED)",
            found.id,
        )
        .execute(db.pool()?)
        .await?;
    }
    Ok(true)
}
