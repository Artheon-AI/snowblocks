//! Who saves: the locks on the workspace, the operation, the session and the membership.
use uuid::Uuid;

use super::{Actor, Kinds, SaveRecords, Saved, Unsaved, apply};
use crate::platform::Database;
use crate::platform::{Failure, LONGEST, Role, WorkspaceContext, Write, digest, valid_name};

/// Who saves. Nothing after `enter` asks for a session.
pub(super) enum By<'a> {
    /// Somebody who is signed in, or their agent.
    Person {
        workspace: &'a WorkspaceContext,
        token: &'a str,
        /// What a terminal says about the agent in it.
        agent: Option<&'a str>,
        /// Which roles may do this.
        may: fn(Role) -> bool,
    },
    /// The server itself, in this workspace.
    Server { workspace: Uuid },
}

impl By<'_> {
    /// Check that they may change records, and hold on to that until the save ends. It also holds
    /// the operation, so that a request that is repeated meanwhile waits for the first one, and the
    /// currencies: an amount is checked against those that the workspace has, and a deal that closes
    /// keeps a rate to its own. Whoever changes them holds them alone, see `crm/rates.rs`.
    pub(super) async fn enter(&self, write: &mut Write, operation: &str) -> Result<Actor, Failure> {
        let limit = write.limit();
        let (workspace, token, agent, may) = match self {
            Self::Person {
                workspace,
                token,
                agent,
                may,
            } => (workspace, token, agent, may),
            Self::Server { workspace } => {
                let held = sqlx::query!(
                    r#"WITH held AS MATERIALIZED
                        (SELECT w.id FROM workspaces w WHERE w.id = $1 FOR KEY SHARE)
                    SELECT set_config($2, $3, true) AS longest, pg_advisory_xact_lock_shared(
                        hashtextextended(held.id || '/currency', 0))::text AS currencies
                    FROM held"#,
                    workspace,
                    limit,
                    LONGEST,
                );
                let held = held.fetch_optional(write.db()).await?;
                write.waited();
                held.ok_or(Failure::Forbidden)?;
                return Ok(Actor {
                    manages: true,
                    workspace: *workspace,
                    account: None,
                    source: "server".to_owned(),
                    agent: None,
                });
            }
        };
        // Only whoever deletes the workspace is waited for. No row means no session, and a row
        // without a membership means no access.
        let waited = sqlx::query!(
            r#"WITH actor AS MATERIALIZED (SELECT * FROM active_membership($1,$2,$3,$4,$5)),
                held AS (SELECT w.id FROM workspaces w
                    WHERE w.id = (SELECT workspace_id FROM actor) FOR KEY SHARE)
            SELECT actor.session_id AS "session!", actor.membership_id AS "membership?",
                held.id AS "workspace?", set_config($6, $7, true) AS longest,
                pg_advisory_xact_lock(hashtextextended(held.id || $8, 0))::text AS operation,
                pg_advisory_xact_lock_shared(hashtextextended(held.id || '/currency', 0))::text
                    AS currencies
            FROM actor LEFT JOIN held ON true"#,
            digest(token),
            workspace.actor.instance_id,
            workspace.actor.account_id,
            workspace.workspace_id,
            workspace.membership_id,
            limit,
            LONGEST,
            operation,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        write.waited();
        let membership = waited.membership.ok_or(Failure::Forbidden)?;

        // A statement of its own, because only a new one sees what was committed during the wait.
        let now = sqlx::query!(
            r#"WITH live AS (SELECT s.account_id, s.kind, s.agent_id FROM sessions s
                    WHERE s.id = $1 AND s.expires_at > clock_timestamp() FOR SHARE),
                member AS (SELECT m.role FROM memberships m WHERE m.id = $2 FOR SHARE)
            SELECT live.account_id AS "account?", live.kind AS "source?",
                member.role AS "role?: Role", client.name AS "agent?"
            FROM (SELECT) one LEFT JOIN live ON true LEFT JOIN member ON true
            LEFT JOIN agents g ON g.id = live.agent_id
            LEFT JOIN agent_clients client ON client.id = g.client_id"#,
            waited.session,
            membership,
        )
        .fetch_one(write.db())
        .await?;
        // An ended session is reported before missing access.
        let (account, source) = now.account.zip(now.source).ok_or(Failure::Unauthorized)?;
        let (workspace, role) = waited
            .workspace
            .zip(now.role.filter(|role| may(*role)))
            .ok_or(Failure::Forbidden)?;
        let agent = match agent {
            None => now.agent,
            Some(agent) if source == "terminal" && valid_name(agent) => {
                Some(agent.trim().to_owned())
            }
            Some(_) => return Err(Failure::InvalidRequest),
        };
        Ok(Actor {
            manages: role.manages(),
            workspace,
            account: Some(account),
            source,
            agent,
        })
    }
}

pub(crate) async fn save(
    bytes: &crate::uploads::Store,
    db: &Database,
    kinds: Kinds,
    mut input: SaveRecords,
    token: &str,
    destination: &str,
) -> Result<Saved, Unsaved> {
    input.workspace = input.workspace.at(destination)?;
    apply(bytes, db, kinds, input, Authority::Session(token)).await
}

pub(crate) async fn deliver(
    bytes: &crate::uploads::Store,
    db: &Database,
    kinds: Kinds,
    input: SaveRecords,
    delivery: &mut crate::uploads::Delivery,
) -> Result<Saved, Unsaved> {
    apply(bytes, db, kinds, input, Authority::Delivery(delivery)).await
}

pub(super) enum Authority<'a> {
    Session(&'a str),
    Delivery(&'a mut crate::uploads::Delivery),
}

impl Authority<'_> {
    pub(super) fn delivery(&self) -> Option<&crate::uploads::Delivery> {
        match self {
            Self::Session(_) => None,
            Self::Delivery(delivery) => Some(delivery),
        }
    }

    pub(super) async fn enter(
        &mut self,
        write: &mut Write,
        bytes: &crate::uploads::Store,
        input: &SaveRecords,
    ) -> Result<Actor, Failure> {
        let workspace = &input.workspace;
        match self {
            Authority::Session(token) => {
                By::Person {
                    workspace,
                    token,
                    agent: input.agent.as_deref(),
                    may: Role::edits,
                }
                .enter(write, &input.operation_id)
                .await
            }
            Authority::Delivery(delivery) => {
                let (workspace, account, name) = delivery
                    .enter(write, bytes, &workspace.actor.instance_id)
                    .await?;
                Ok(Actor {
                    manages: false,
                    workspace,
                    account: Some(account),
                    source: "agent".to_owned(),
                    agent: Some(name),
                })
            }
        }
    }
}

impl Actor {
    pub(super) async fn run(
        &self,
        write: &mut Write,
        delivery: Option<&crate::uploads::Delivery>,
    ) -> Result<Option<Uuid>, Failure> {
        let reserved = match delivery {
            Some(delivery) => Some(delivery.consume(write).await?),
            None => None,
        };
        let (Some(account), Some(agent)) = (self.account, self.agent.as_deref()) else {
            return Ok(None);
        };
        let run = crate::agents::current_run(
            write.db(),
            self.workspace,
            account,
            &self.source,
            agent,
            reserved,
        )
        .await?;
        Ok(Some(run))
    }
}
