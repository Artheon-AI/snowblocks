//! The agents that someone allowed, for that person alone.
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use utoipa::ToSchema;

use crate::accounts::AccountTurn;
use crate::platform::{AccountContext, Database, Failure, digest, id};

#[derive(Serialize, Deserialize, ToSchema)]
pub(crate) struct Agent {
    id: String,
    /// What it calls itself. Nobody checked that.
    name: String,
    /// The website that has the access. None for a program on the person's machine.
    goes_to: Option<String>,
    created_at: String,
    /// When it last asked for something, to about a minute.
    used_at: String,
    /// Whether it is the one that asks.
    current: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DisconnectAgent {
    actor: AccountContext,
    agent_id: String,
}

/// The latest one first. One that nobody used for too long cannot renew its access any more.
pub(super) async fn list(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<Vec<Agent>, Failure> {
    let agents = sqlx::query_scalar!(
        r#"SELECT CASE WHEN g.id IS NOT NULL THEN jsonb_build_object(
                'id', g.id, 'name', c.name, 'goes_to', g.goes_to,
                'created_at', to_char(g.created_at AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'used_at', to_char(g.used_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'current', s.agent_id IS NOT DISTINCT FROM g.id
            ) END AS "agent: Json<Agent>"
        FROM active_session($1,$2,$3) actor JOIN sessions s ON s.id = actor.id
        LEFT JOIN agents g ON g.account_id = actor.account_id
            AND g.used_at > statement_timestamp() - interval '90 days'
        LEFT JOIN agent_clients c ON c.id = g.client_id
        ORDER BY g.created_at DESC, g.id"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_all(db.pool()?)
    .await?;
    if agents.is_empty() {
        return Err(Failure::Unauthorized);
    }
    Ok(agents
        .into_iter()
        .flatten()
        .map(|Json(agent)| agent)
        .collect())
}

/// End everything that an agent holds. Nothing happens if it is gone, or if it is the one of
/// someone else, which nobody is told.
pub(super) async fn disconnect(
    db: &Database,
    input: &DisconnectAgent,
    token: &str,
) -> Result<(), Failure> {
    // Whoever gives it a new access holds the agent, so this waits and ends that one too.
    let (mut turn, person) = AccountTurn::take(db, &input.actor, token).await?;
    sqlx::query!(
        "DELETE FROM agents WHERE id = $1 AND account_id = $2",
        id(&input.agent_id),
        person.id,
    )
    .execute(turn.db())
    .await?;
    turn.commit().await
}
