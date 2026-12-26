//! Lets a native client get its own session after a signed-in person approves
//! it in their browser. The browser only ever sees a short-lived code bound to
//! the client's secret verifier.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use utoipa::ToSchema;

use crate::platform::{AccountContext, Database, Failure, Write, digest, secret};

/// Where this instance asks a signed-in person to approve a native client.
#[derive(Serialize, ToSchema)]
pub(crate) struct ClientAuthorization {
    pub(crate) instance_id: String,
    pub(crate) authorize_url: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ApproveClient {
    actor: AccountContext,
    /// SHA-256 of the client's verifier in lowercase hexadecimal.
    challenge: String,
    /// The client's temporary listener on 127.0.0.1.
    port: u16,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ClientCode {
    code: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ExchangeClientCode {
    instance_id: String,
    code: String,
    verifier: String,
    port: u16,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ClientSession {
    instance_id: String,
    token: String,
}

fn hex(value: &str, len: usize) -> bool {
    value.len() == len
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub(crate) async fn approve(
    db: &Database,
    input: ApproveClient,
    token: &str,
) -> Result<ClientCode, Failure> {
    if !hex(&input.challenge, 64) || input.port < 1024 {
        return Err(Failure::InvalidRequest);
    }
    let code = secret().map_err(|_| Failure::Unavailable)?;
    let saved = sqlx::query!(
        "INSERT INTO client_grants (session_id, code_hash, challenge, port, expires_at)
        SELECT s.id, $4, $5, $6, clock_timestamp() + interval '1 minute'
        FROM active_session($1,$2,$3) actor JOIN sessions s ON s.id = actor.id
        -- Only a browser session may approve another client.
        WHERE s.kind = 'browser'
        ON CONFLICT (session_id) DO UPDATE SET code_hash = excluded.code_hash,
            challenge = excluded.challenge, port = excluded.port,
            expires_at = excluded.expires_at",
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        digest(&code),
        input.challenge,
        i32::from(input.port),
    )
    .execute(db.pool()?)
    .await?;
    if saved.rows_affected() == 1 {
        Ok(ClientCode { code })
    } else {
        Err(Failure::Unauthorized)
    }
}

/// Any attempt uses up the code, also one with the wrong proof. So every refusal below that
/// comes after the code was looked for saves that first.
pub(crate) async fn exchange(
    db: &Database,
    input: ExchangeClientCode,
    device: &str,
) -> Result<ClientSession, Failure> {
    // Leave the code intact when it reached the wrong installation.
    if Some(&*input.instance_id) != db.id() || !hex(&input.verifier, 64) {
        return Err(Failure::Forbidden);
    }
    let token = secret().map_err(|_| Failure::Unavailable)?;
    let code = digest(&input.code);
    let port = i32::from(input.port);
    let challenge = digest(&input.verifier)
        .iter()
        .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
    // Marks the session with the code and the client that it was issued for.
    let proof = Sha256::new()
        .chain_update(&code)
        .chain_update(format!("{challenge}:{port}"))
        .finalize()
        .to_vec();

    let mut write = Write::begin(db).await?;
    // Wait for whoever changes the password or uses the same code, and look for it again in
    // the next statement.
    let approver = sqlx::query_scalar!(
        "SELECT a.id FROM client_grants g JOIN sessions s ON s.id = g.session_id
        JOIN accounts a ON a.id = s.account_id
        WHERE g.code_hash = $1 FOR NO KEY UPDATE OF a",
        code,
    )
    .fetch_optional(write.db())
    .await?;
    let spent = sqlx::query!(
        r#"DELETE FROM client_grants g USING sessions s
        WHERE g.code_hash = $1 AND s.id = g.session_id AND s.expires_at > clock_timestamp()
        RETURNING g.expires_at > clock_timestamp() AND g.challenge = $2 AND g.port = $3
            AS "proven!""#,
        code,
        challenge,
        port,
    )
    .fetch_optional(write.db())
    .await?;
    let Some(spent) = spent else {
        // RFC 6749, section 4.1.2. The same client asking again never received the session,
        // or someone else holds its secrets. Either way it ends.
        sqlx::query!("DELETE FROM sessions WHERE client_proof = $1", proof)
            .execute(write.db())
            .await?;
        write.commit().await?;
        return Err(Failure::Forbidden);
    };
    if !spent.proven {
        write.commit().await?;
        return Err(Failure::Forbidden);
    }
    sqlx::query!(
        "INSERT INTO sessions (account_id, token_hash, expires_at, device, kind, client_proof)
        VALUES ($1, $2, clock_timestamp() + interval '30 days', $3, 'desktop', $4)",
        approver.ok_or(Failure::Unavailable)?,
        digest(&token),
        device,
        proof,
    )
    .execute(write.db())
    .await?;
    write.commit().await?;
    Ok(ClientSession {
        instance_id: input.instance_id,
        token,
    })
}
