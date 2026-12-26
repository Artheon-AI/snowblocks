//! How a program asks for access. It sends someone's browser to a page of ours, where they allow it
//! or not. Nobody is sent anywhere before they answered, also not with an error, because anyone can
//! register an address and hand out a link.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use url::Url;
use utoipa::ToSchema;

use super::registrations::{registered, website};
use crate::accounts::{AccountTurn, REQUESTS_OF_AGENTS, guessed, person, reserve};
use crate::origin::Site;
use crate::platform::{AccountContext, Database, Failure, digest, id, secret};

/// How long someone has to allow it.
const SECONDS: f64 = 600.0;
/// How long the program has to collect its access after that. It waits for it.
const CODE_SECONDS: f64 = 60.0;
/// More than any program sends.
const LONGEST_STATE: usize = 2000;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct OpenAgent {
    actor: AccountContext,
    /// The last part of the link.
    request: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AgentPreview {
    /// The program says so, and nobody checked it.
    name: String,
    /// The address of the instance that it wants to use, as a browser shows it.
    address: String,
    /// The website that gets the access. Without one it is a program on the machine of whoever
    /// opened the link.
    goes_to: Option<String>,
    expires_at: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AnswerAgent {
    pub actor: AccountContext,
    /// The last part of the link.
    pub request: String,
    pub allow: bool,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct AnsweredAgent {
    /// Where the browser goes now, so that the program hears of it. Nowhere after a website was
    /// refused, or once the program has its access.
    pub go_to: Option<String>,
}

/// Why a request that is not open gives nothing.
fn refusal(state: &str) -> Failure {
    match state {
        "allowed" | "used" => Failure::SignInUsed,
        "refused" => Failure::SignInRefused,
        _ => Failure::SignInExpired,
    }
}

/// What `/mcp` is called at this address (RFC 8707). Every address of an instance is one of its
/// own.
pub(super) fn resource(site: &Site) -> String {
    format!("{}/mcp", site.origin())
}

/// Whether a program means `/mcp` at this address. Some leave it out, and there is no other.
pub(super) fn is_here(asked: Option<&String>, site: &Site) -> bool {
    asked.is_none_or(|asked| {
        Url::parse(asked).is_ok_and(|asked| Url::parse(&resource(site)) == Ok(asked))
    })
}

/// Keep what a program asks for, and give the last part of the link to it. Nothing if it asks for
/// something that nobody can allow.
pub(super) async fn ask(
    db: &Database,
    site: &Site,
    asked: &HashMap<String, String>,
) -> Result<Option<String>, Failure> {
    let get = |name: &str| asked.get(name).map_or_default(String::as_str);
    let (challenge, state) = (get("code_challenge"), asked.get("state"));
    let is_digest = challenge.len() == 43
        && challenge
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if get("response_type") != "code"
        || get("code_challenge_method") != "S256"
        || !is_digest
        || state.is_some_and(|state| state.len() > LONGEST_STATE)
        || !is_here(asked.get("resource"), site)
    {
        return Ok(None);
    }
    let client = sqlx::query!(
        "SELECT id, redirects FROM agent_clients WHERE id = $1 AND address = $2",
        id(get("client_id")),
        site.origin(),
    )
    .fetch_optional(db.pool()?)
    .await?;
    let redirect = get("redirect_uri");
    let Some(client) = client.filter(|known| registered(&known.redirects, redirect).is_some())
    else {
        return Ok(None);
    };
    let link = secret().map_err(|_| Failure::Unavailable)?;
    reserve(db, REQUESTS_OF_AGENTS, "").await?;
    sqlx::query!(
        "INSERT INTO agent_requests (client_id, link_hash, redirect, challenge, state, expires_at)
        VALUES ($1, $2, $3, $4, $5, clock_timestamp() + make_interval(secs => $6))",
        client.id,
        digest(&link),
        redirect,
        challenge,
        state,
        SECONDS,
    )
    .execute(db.pool()?)
    .await?;
    Ok(Some(link))
}

/// Say what a link asks for. That changes nothing, however often anyone opens it.
pub(crate) async fn preview(
    db: &Database,
    input: &OpenAgent,
    token: &str,
) -> Result<AgentPreview, Failure> {
    person(db, &input.actor, token).await?;
    let found = sqlx::query!(
        r#"SELECT agent_request_state(r) AS "state!", c.name, c.address, r.redirect,
            to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "expires_at!"
        FROM agent_requests r JOIN agent_clients c ON c.id = r.client_id WHERE r.link_hash = $1"#,
        digest(&input.request),
    )
    .fetch_optional(db.pool()?)
    .await?;
    let Some(found) = found else {
        return Err(guessed(db, Failure::SignInUnknown).await);
    };
    if found.state != "open" {
        return Err(refusal(&found.state));
    }
    let (_, address) = found.address.split_once("://").unwrap_or_default();
    Ok(AgentPreview {
        name: found.name,
        address: address.to_owned(),
        goes_to: website(&found.redirect),
        expires_at: found.expires_at,
    })
}

/// Where the browser goes with the answer. `iss` says who answers, so that a program which uses
/// several instances does not mix them up (RFC 9207).
fn way_back(
    redirect: &str,
    address: &str,
    state: Option<&str>,
    answer: (&str, &str),
) -> Option<String> {
    let mut url = Url::parse(redirect).ok()?;
    let mut query = url.query_pairs_mut();
    query.append_pair(answer.0, answer.1);
    if let Some(state) = state {
        query.append_pair("state", state);
    }
    query.append_pair("iss", address);
    drop(query);
    Some(url.into())
}

/// Allow a request or refuse it. The same browser can say the same again, because the first
/// answer to it may have got lost. Until the program has its access, it then gets a new code.
pub(crate) async fn answer(
    db: &Database,
    input: AnswerAgent,
    token: &str,
) -> Result<AnsweredAgent, Failure> {
    let code = secret().map_err(|_| Failure::Unavailable)?;
    let (mut turn, _) = AccountTurn::take(db, &input.actor, token).await?;
    // Otherwise whoever got hold of one agent could let in the next.
    turn.only_a_browser().await?;
    let session = turn.session();
    let link = digest(&input.request);
    let answered = sqlx::query!(
        r#"UPDATE agent_requests r SET
            session_id = CASE WHEN $2 THEN $3::uuid END,
            code_hash = CASE WHEN $2 THEN $4::bytea END,
            code_expires_at = CASE WHEN $2 THEN clock_timestamp() + make_interval(secs => $5) END,
            refused_at = CASE WHEN $2 THEN NULL ELSE clock_timestamp() END
        FROM agent_clients c
        WHERE r.link_hash = $1 AND c.id = r.client_id AND (agent_request_state(r) = 'open'
            OR agent_request_state(r) = 'allowed' AND $2 AND r.session_id = $3
            OR agent_request_state(r) = 'refused' AND NOT $2)
        RETURNING r.redirect, r.state, c.address"#,
        link,
        input.allow,
        session,
        digest(&code),
        CODE_SECONDS,
    )
    .fetch_optional(turn.db())
    .await?;
    if let Some(found) = answered {
        turn.commit().await?;
        let answer = if input.allow {
            ("code", &*code)
        } else {
            ("error", "access_denied")
        };
        // Whoever refused a website is not sent there. It can be anything, and look like us.
        let goes = input.allow || website(&found.redirect).is_none();
        let back = way_back(
            &found.redirect,
            &found.address,
            found.state.as_deref(),
            answer,
        );
        return Ok(AnsweredAgent {
            go_to: back.filter(|_| goes),
        });
    }
    let found = sqlx::query!(
        r#"SELECT agent_request_state(r) AS "state!",
            session_id IS NOT DISTINCT FROM $2
                AND EXISTS (SELECT FROM agents g WHERE g.code_hash = r.code_hash) AS "connected!"
        FROM agent_requests r WHERE link_hash = $1"#,
        link,
        session,
    )
    .fetch_optional(turn.db())
    .await?;
    drop(turn);
    match found {
        None => Err(guessed(db, Failure::SignInUnknown).await),
        // The program was faster than the answer to this page. It got nothing if it could not prove
        // that it had asked.
        Some(found) if found.state == "used" && input.allow && found.connected => {
            Ok(AnsweredAgent { go_to: None })
        }
        Some(found) => Err(refusal(&found.state)),
    }
}
