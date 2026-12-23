//! Lets a native client get its own session after a signed-in person approves
//! it in their browser. The browser only ever sees a short-lived code bound to
//! the client's secret verifier.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    accounts::{digest, secret},
    instance::Instance,
    sessions::{AccountContext, Failure},
};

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
    instance: &Instance,
    input: ApproveClient,
    token: &str,
) -> Result<ClientCode, Failure> {
    if !hex(&input.challenge, 64) || input.port < 1024 {
        return Err(Failure::InvalidRequest);
    }
    let code = secret().map_err(|_| Failure::Unavailable)?;
    let saved = instance
        .db()
        .execute(
            "INSERT INTO client_grants (session_id, code_hash, challenge, port, expires_at)
             SELECT s.id, $4, $5, $6, clock_timestamp() + interval '1 minute'
             FROM active_session($1,$2,$3) actor JOIN sessions s ON s.id = actor.id
             -- Only a browser session may approve another client.
             WHERE s.client_proof IS NULL
             ON CONFLICT (session_id) DO UPDATE SET code_hash = excluded.code_hash,
                challenge = excluded.challenge, port = excluded.port,
                expires_at = excluded.expires_at",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &digest(&code),
                &input.challenge,
                &i32::from(input.port),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    if saved == 1 {
        Ok(ClientCode { code })
    } else {
        Err(Failure::Unauthorized)
    }
}

pub(crate) async fn exchange(
    instance: &Instance,
    input: ExchangeClientCode,
    device: &str,
) -> Result<ClientSession, Failure> {
    // Leave the code intact when it reached the wrong installation.
    if input.instance_id != instance.id || !hex(&input.verifier, 64) {
        return Err(Failure::Forbidden);
    }
    let token = secret().map_err(|_| Failure::Unavailable)?;
    let proof = digest(&input.verifier)
        .iter()
        .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
    let issued: bool = instance
        .db()
        .query_one(
            "SELECT exchange_client_grant($1,$2,$3,$4,$5)",
            &[
                &digest(&input.code),
                &proof,
                &i32::from(input.port),
                &digest(&token),
                &device,
            ],
        )
        .await
        .and_then(|row| row.try_get(0))
        .map_err(|_| Failure::Unavailable)?;
    if issued {
        Ok(ClientSession {
            instance_id: input.instance_id,
            token,
        })
    } else {
        Err(Failure::Forbidden)
    }
}
