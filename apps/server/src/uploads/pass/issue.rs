//! Only a call inside the guarded API can request a pass. Its links are the
//! records resolved by the action. The terminal cannot supply or alter them.
use super::command::commands;
use crate::origin::Site;
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest, id, secret};
use crate::uploads::Store;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Clone)]
pub(crate) struct Sending {
    pub name: String,
    pub about: Value,
}

pub(crate) struct Issuer<'a> {
    pub db: &'a Database,
    pub context: &'a WorkspaceContext,
    pub token: &'a str,
    pub site: &'a Site,
}

impl Issuer<'_> {
    /// Without a folder the terminal would bring the whole file before it hears so.
    pub async fn upload(self, store: &Store, sending: Sending) -> Result<Value, Failure> {
        if let Some(why) = store.problem(self.db.id().unwrap_or_default()).await {
            return Err(why.failure());
        }
        let mut reply = json!({"written":{"name":sending.name}});
        self.issue(None, Some(sending), &mut reply).await?;
        Ok(reply)
    }

    pub async fn download(self, record: &str, reply: &mut Value) -> Result<(), Failure> {
        self.issue(
            Some(id(record).ok_or(Failure::FileUnavailable)?),
            None,
            reply,
        )
        .await
    }

    async fn issue(
        self,
        file: Option<Uuid>,
        sending: Option<Sending>,
        reply: &mut Value,
    ) -> Result<(), Failure> {
        let ctx = self.context;
        let mut write = Write::begin(self.db).await?;
        // Serialize the limit across all of this agent's workspaces.
        let actor = sqlx::query!(
            r#"SELECT g.id, g.account_id, a.name, m.workspace_id AS "workspace!",
                m.membership_id AS "membership!", m.role AS "role!: Role"
            FROM active_membership($1,$2,$3,$4,$5) m
            JOIN sessions s ON s.id=m.session_id JOIN agents g ON g.id=s.agent_id
            JOIN agent_clients a ON a.id=g.client_id
            WHERE m.membership_id IS NOT NULL AND a.address=$6
            FOR NO KEY UPDATE OF g"#,
            digest(self.token),
            ctx.actor.instance_id,
            ctx.actor.account_id,
            ctx.workspace_id,
            ctx.membership_id,
            self.site.origin()
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::FileUnavailable)?;
        if sending.is_some() && !actor.role.edits() {
            return Err(Failure::Forbidden);
        }
        let limited = sqlx::query_scalar!(
            r#"WITH gone AS (DELETE FROM file_passes
                WHERE agent_id=$1 AND expires_at<statement_timestamp()-interval '1 hour')
            SELECT count(*)>=32 AS "limited!" FROM file_passes
                WHERE agent_id=$1 AND expires_at>statement_timestamp()"#,
            actor.id,
        )
        .fetch_one(write.db())
        .await?;
        if limited {
            return Err(Failure::RateLimited);
        }
        let token = secret().map_err(|_| Failure::Unavailable)?;
        let hash = digest(&token);
        let direction = if sending.is_some() {
            "upload"
        } else {
            "download"
        };
        let name = sending.as_ref().map(|one| one.name.as_str());
        let targets = sending
            .as_ref()
            .and_then(|one| one.about.as_array())
            .map_or(0, Vec::len);
        let count = i32::try_from(targets).map_err(|_| Failure::InvalidRequest)?;
        sqlx::query!(
            "INSERT INTO file_passes (digest,workspace_id,membership_id,account_id,agent_id,
                direction,file_id,name,target_count,expires_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp()+interval '10 minutes')",
            hash,
            actor.workspace,
            actor.membership,
            actor.account_id,
            actor.id,
            direction,
            file,
            name,
            count
        )
        .execute(write.db())
        .await?;
        if let Some(sending) = sending {
            let links = sqlx::query!(
                "INSERT INTO file_pass_about (workspace_id,digest,company_id,contact_id,deal_id)
                SELECT $1,$2,b.id,c.id,d.id FROM jsonb_to_recordset($3) t(kind text,id uuid)
                LEFT JOIN companies b ON t.kind='company' AND b.workspace_id=$1 AND b.id=t.id AND b.trashed_at IS NULL
                LEFT JOIN contacts c ON t.kind='contact' AND c.workspace_id=$1 AND c.id=t.id AND c.trashed_at IS NULL
                LEFT JOIN deals d ON t.kind='deal' AND d.workspace_id=$1 AND d.id=t.id AND d.trashed_at IS NULL
                WHERE coalesce(b.id,c.id,d.id) IS NOT NULL",
                actor.workspace, hash, sending.about,
            )
            .execute(write.db())
            .await?;
            if count == 0 || links.rows_affected() != targets as u64 {
                return Err(Failure::FileUnavailable);
            }
            // A target exists, so there is already a revision. The next save
            // will see this reservation even when no change has a run yet.
            sqlx::query!(
                "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",
                actor.workspace
            )
            .fetch_one(write.db())
            .await?;
            let run = crate::agents::current_run(
                write.db(),
                actor.workspace,
                actor.account_id,
                "agent",
                &actor.name,
                None,
            )
            .await?;
            sqlx::query!("UPDATE file_passes SET run=$2 WHERE digest=$1", hash, run)
                .execute(write.db())
                .await?;
        }
        commands(self.site.origin(), &token, file.is_none(), reply)?;
        write.commit().await
    }
}
