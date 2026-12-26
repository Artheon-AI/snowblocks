//! Lets a terminal get its own session. It shows a link and a code, and a signed-in person
//! allows it in a browser on any device. This is RFC 8628, and section 5 says what can go wrong.
//!
//! The terminal draws a secret and sends only its digest at first. The link leads to the
//! request and the code is for comparing, so neither of them collects the session.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::limits::{self, SIGN_INS_OF_TERMINALS};
use super::turn::{AccountTurn, person};
use crate::platform::{AccountContext, Database, Failure, Write, digest, is_secret, secret};

/// How long someone has to allow it.
const SECONDS: u16 = 600;

/// How long a terminal waits before it asks again.
const PAUSE: u16 = 3;
/// How long one waits that asked again too early.
const LONGER_PAUSE: u16 = 10;

/// For the code. Without vowels it spells no word, and nothing looks like a digit.
const LETTERS: &[u8; 20] = b"BCDFGHJKLMNPQRSTVWXZ";

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct StartTerminal {
    instance_id: String,
    /// SHA-256 of the terminal's secret in lowercase hexadecimal.
    challenge: String,
    /// What the terminal calls itself, such as the name of its machine.
    name: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct StartedTerminal {
    /// Where a person allows it, on any device.
    link: String,
    /// The page behind the link shows the same one.
    code: String,
    /// For so many seconds from now.
    expires_in: u16,
    /// Collect after so many seconds.
    ask_again_in: u16,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct OpenTerminal {
    actor: AccountContext,
    /// The last part of the link.
    request: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct TerminalPreview {
    code: String,
    /// The terminal says so, and nobody checked it.
    name: String,
    expires_at: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AnswerTerminal {
    actor: AccountContext,
    /// The last part of the link.
    request: String,
    allow: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CollectTerminal {
    instance_id: String,
    /// What the terminal drew: 128 random bits in lowercase hexadecimal.
    secret: String,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum CollectedTerminal {
    /// Nobody answered yet.
    Waiting {
        /// Ask again after so many seconds.
        ask_again_in: u16,
    },
    /// This is the only time that the session is told.
    Allowed {
        instance_id: String,
        username: String,
        name: String,
        token: String,
    },
}

/// What a terminal calls itself, without anything that acts on a screen or turns text around.
fn shown_name(claimed: &str) -> Result<String, Failure> {
    let kept = claimed
        .chars()
        .filter(|c| c.is_alphanumeric() || " .-_".contains(*c));
    let name: String = kept.collect::<String>().trim().chars().take(64).collect();
    if name.is_empty() {
        Err(Failure::InvalidName)
    } else {
        Ok(name)
    }
}

/// Eight letters are few enough to compare. They protect nothing by themselves.
fn code() -> Result<String, Failure> {
    let drawn = secret().map_err(|_| Failure::Unavailable)?;
    let mut rest = u128::from_str_radix(&drawn, 16).map_err(|_| Failure::Unavailable)?;
    let mut code = String::new();
    for at in 0..8 {
        if at == 4 {
            code.push('-');
        }
        let letter = usize::try_from(rest % 20).map_err(|_| Failure::Unavailable)?;
        code.push(char::from(LETTERS[letter]));
        rest /= 20;
    }
    Ok(code)
}

/// Why a request that is not open gives nothing.
fn refusal(state: &str) -> Failure {
    match state {
        "allowed" | "used" => Failure::SignInUsed,
        "refused" => Failure::SignInRefused,
        _ => Failure::SignInExpired,
    }
}

/// Anyone may ask for a sign-in, so all terminals share one limit. `web` is where people open
/// the web client at the address that the terminal uses.
pub(crate) async fn start(
    db: &Database,
    input: StartTerminal,
    web: &str,
) -> Result<StartedTerminal, Failure> {
    if Some(&*input.instance_id) != db.id() {
        return Err(Failure::Forbidden);
    }
    let digits = |b| matches!(b, b'0'..=b'9' | b'a'..=b'f');
    if input.challenge.len() != 64 || !input.challenge.bytes().all(digits) {
        return Err(Failure::InvalidRequest);
    }
    let name = shown_name(&input.name)?;
    let (link, code) = (secret().map_err(|_| Failure::Unavailable)?, code()?);
    limits::reserve(db, SIGN_INS_OF_TERMINALS, "").await?;
    let saved = sqlx::query!(
        "INSERT INTO terminal_requests (link_hash, code, challenge, name, expires_at)
        VALUES ($1, $2, decode($3, 'hex'), $4, clock_timestamp() + make_interval(secs => $5))
        ON CONFLICT (challenge) DO NOTHING",
        digest(&link),
        code,
        input.challenge,
        name,
        f64::from(SECONDS),
    )
    .execute(db.pool()?)
    .await?;
    if saved.rows_affected() == 0 {
        // Two terminals never draw the same secret.
        return Err(Failure::InvalidRequest);
    }
    Ok(StartedTerminal {
        link: format!("{web}/connect/{link}"),
        code,
        expires_in: SECONDS,
        ask_again_in: PAUSE,
    })
}

/// Say what a link asks for. That changes nothing, however often anyone opens it.
pub(crate) async fn preview(
    db: &Database,
    input: &OpenTerminal,
    token: &str,
) -> Result<TerminalPreview, Failure> {
    person(db, &input.actor, token).await?;
    let found = sqlx::query!(
        r#"SELECT terminal_request_state(r) AS "state!", code, name,
            to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "expires_at!"
        FROM terminal_requests r WHERE link_hash = $1"#,
        digest(&input.request),
    )
    .fetch_optional(db.pool()?)
    .await?;
    let Some(found) = found else {
        return Err(limits::guessed(db, Failure::SignInUnknown).await);
    };
    if found.state != "open" {
        return Err(refusal(&found.state));
    }
    Ok(TerminalPreview {
        code: found.code,
        name: found.name,
        expires_at: found.expires_at,
    })
}

/// Allow a request or refuse it. The same browser can say the same again, because the first
/// answer to it may have got lost.
pub(crate) async fn answer(
    db: &Database,
    input: AnswerTerminal,
    token: &str,
) -> Result<(), Failure> {
    let (mut turn, _) = AccountTurn::take(db, &input.actor, token).await?;
    let session = turn.session();
    let browser = sqlx::query_scalar!(
        r#"SELECT client_proof IS NULL AS "browser!" FROM sessions WHERE id = $1"#,
        session,
    )
    .fetch_optional(turn.db())
    .await?;
    // Otherwise whoever got hold of one terminal could let in the next.
    if browser != Some(true) {
        return Err(Failure::Forbidden);
    }
    let link = digest(&input.request);
    let answered = sqlx::query!(
        "UPDATE terminal_requests r SET session_id = CASE WHEN $2 THEN $3::uuid END,
            refused_at = CASE WHEN $2 THEN NULL ELSE clock_timestamp() END
        WHERE link_hash = $1 AND terminal_request_state(r) = 'open'",
        link,
        input.allow,
        session,
    )
    .execute(turn.db())
    .await?;
    if answered.rows_affected() == 1 {
        return turn.commit().await;
    }
    let found = sqlx::query!(
        r#"SELECT terminal_request_state(r) AS "state!",
            session_id IS NOT DISTINCT FROM $2 AS "own!"
        FROM terminal_requests r WHERE link_hash = $1"#,
        link,
        session,
    )
    .fetch_optional(turn.db())
    .await?;
    drop(turn);
    let Some(found) = found else {
        return Err(limits::guessed(db, Failure::SignInUnknown).await);
    };
    match &*found.state {
        "allowed" | "used" if input.allow && found.own => Ok(()),
        "refused" if !input.allow => Ok(()),
        state => Err(refusal(state)),
    }
}

/// Give a terminal its session once, for the secret that only it has.
pub(crate) async fn collect(
    db: &Database,
    input: CollectTerminal,
) -> Result<CollectedTerminal, Failure> {
    if Some(&*input.instance_id) != db.id() {
        return Err(Failure::Forbidden);
    }
    if !is_secret(&input.secret) {
        return Err(limits::guessed(db, Failure::SignInUnknown).await);
    }
    let challenge = digest(&input.secret);
    // Marks the session with the secret, in another way than the request has it.
    let proof = digest(&format!("terminal:{}", input.secret));
    // Anyone can ask, so this comes first and only reads. Most of the time nobody answered yet.
    let found = sqlx::query!(
        r#"SELECT (SELECT terminal_request_state(r) FROM terminal_requests r
                WHERE challenge = $1) AS state,
            EXISTS (SELECT FROM terminal_requests WHERE challenge = $1
                AND asked_at > clock_timestamp() - make_interval(secs => $3)) AS "hasty!",
            EXISTS (SELECT FROM sessions WHERE client_proof = $2) AS "collected!""#,
        challenge,
        proof,
        // An answer on its way can take a second off the pause.
        f64::from(PAUSE - 1),
    )
    .fetch_one(db.pool()?)
    .await?;
    match found.state.as_deref() {
        Some("open") if found.hasty => {
            return Ok(CollectedTerminal::Waiting {
                ask_again_in: LONGER_PAUSE,
            });
        }
        Some("open") => {
            // Nobody waits here for whoever answers at this moment.
            sqlx::query!(
                "UPDATE terminal_requests SET asked_at = clock_timestamp() WHERE id IN (
                    SELECT id FROM terminal_requests WHERE challenge = $1 FOR UPDATE SKIP LOCKED)",
                challenge,
            )
            .execute(db.pool()?)
            .await?;
            return Ok(CollectedTerminal::Waiting {
                ask_again_in: PAUSE,
            });
        }
        Some("allowed") => {}
        _ if found.collected => {}
        Some(state) => return Err(refusal(state)),
        None => return Err(limits::guessed(db, Failure::SignInUnknown).await),
    }
    let token = secret().map_err(|_| Failure::Unavailable)?;

    let mut write = Write::begin(db).await?;
    // Wait for whoever changes the password or collects the same request, and look for it
    // again in the next statement.
    let person = sqlx::query!(
        "SELECT a.id, a.username, a.name FROM terminal_requests r JOIN sessions s ON s.id = r.session_id
        JOIN accounts a ON a.id = s.account_id
        WHERE r.challenge = $1 FOR NO KEY UPDATE OF a",
        challenge,
    )
    .fetch_optional(write.db())
    .await?;
    let name = sqlx::query_scalar!(
        "UPDATE terminal_requests r SET collected_at = clock_timestamp() FROM sessions s
        WHERE r.challenge = $1 AND terminal_request_state(r) = 'allowed'
            AND s.id = r.session_id AND s.expires_at > clock_timestamp()
        RETURNING r.name",
        challenge,
    )
    .fetch_optional(write.db())
    .await?;
    let (Some(person), Some(name)) = (person, name) else {
        // The terminal never received its session, or someone else has the secret too. Either
        // way the session ends, also when the request itself is gone by now.
        let ended = sqlx::query!("DELETE FROM sessions WHERE client_proof = $1", proof)
            .execute(write.db())
            .await?;
        let state = sqlx::query_scalar!(
            r#"SELECT terminal_request_state(r) AS "state!"
            FROM terminal_requests r WHERE challenge = $1"#,
            challenge,
        )
        .fetch_optional(write.db())
        .await?;
        write.commit().await?;
        return Err(match state {
            _ if ended.rows_affected() > 0 => Failure::SignInUsed,
            // Whoever allowed it is not signed in there any more.
            Some(state) if state == "allowed" => Failure::SignInExpired,
            Some(state) => refusal(&state),
            None => limits::guessed(db, Failure::SignInUnknown).await,
        });
    };
    sqlx::query!(
        "INSERT INTO sessions (account_id, token_hash, expires_at, device, client_proof)
        VALUES ($1, $2, clock_timestamp() + interval '30 days', $3, $4)",
        person.id,
        digest(&token),
        format!("CLI on {name}"),
        proof,
    )
    .execute(write.db())
    .await?;
    write.commit().await?;
    Ok(CollectedTerminal::Allowed {
        instance_id: input.instance_id,
        username: person.username,
        name: person.name,
        token,
    })
}

#[cfg(test)]
mod tests {
    use super::{Failure, shown_name};

    #[test]
    fn a_name_cannot_act_on_a_screen() {
        for (claimed, shown) in [
            ("aspen-vps", "aspen-vps"),
            ("Büro_1.local", "Büro_1.local"),
            (" \u{1b}[2Jaspen\r\n", "2Jaspen"),
            ("\u{202e}spv\u{200b}", "spv"),
            ("<b>&amp;", "bamp"),
        ] {
            assert_eq!(shown_name(claimed).as_deref(), Ok(shown));
        }
        assert_eq!(shown_name("\u{7}\u{2028}"), Err(Failure::InvalidName));
        assert_eq!(
            shown_name(&"é".repeat(99)).map(|n| n.chars().count()),
            Ok(64)
        );
    }
}
