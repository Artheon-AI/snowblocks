//! An ordinary save, with authority for exactly one server-built request.
//! A second sender waits for its operation before publishing any bytes.
use super::{Database, Failure, Kinds, Pass, Store};
use crate::platform::{LONGEST, Role, Write};
use crate::records::{self, SaveRecords, Unsaved};
use crate::uploads::{http::register, store::Staged};
use axum::{
    Json,
    body::Body,
    response::{IntoResponse, Response},
};
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

pub(crate) struct Delivery {
    pass: Pass,
    staged: Option<Staged>,
    upload: Uuid,
    writing: Option<tokio::fs::File>,
}

impl Pass {
    pub(super) async fn upload(
        self,
        db: &Database,
        store: &Store,
        kinds: Kinds,
        body: Body,
    ) -> Result<Response, Failure> {
        let instance = db.id().ok_or(Failure::Unavailable)?;
        let name = self.name.clone().ok_or(Failure::Unauthorized)?;
        let upload = crate::uploads::http::new_id()?;
        let request: SaveRecords = serde_json::from_value(json!({
            "workspace":{"workspace_id":self.workspace,"membership_id":self.membership,
                "actor":{"account_id":self.account,"instance_id":instance}},
            "operation_id":self.operation,
            "records":[{"kind":"file","upload":upload,"add":{"name":name,"about":self.about}}]
        }))
        .map_err(|_| Failure::Unavailable)?;
        let staged = store
            .stage(instance, self.workspace, body, Duration::from_secs(30))
            .await?;
        let mut delivery = Delivery {
            pass: self,
            staged: Some(staged),
            upload,
            writing: None,
        };
        let saved = records::deliver(store, db, kinds, request, &mut delivery)
            .await
            .map_err(|why| match why {
                Unsaved::Failed(
                    why @ (Failure::Unavailable
                    | Failure::NoRoom
                    | Failure::NoFileFolder
                    | Failure::FileMissing),
                ) => why,
                _ => Failure::Unauthorized,
            })?;
        let record = saved.records.first().ok_or(Failure::Unavailable)?;
        Ok(
            Json(json!({"id":record.id,"written":{"name":name},"change":saved.mark}))
                .into_response(),
        )
    }
}

impl Delivery {
    pub(crate) async fn enter(
        &mut self,
        write: &mut Write,
        store: &Store,
        instance: &str,
    ) -> Result<(Uuid, Uuid, String), Failure> {
        let p = &self.pass;
        let limit = write.limit();
        sqlx::query!(
            "WITH held AS (SELECT id FROM workspaces WHERE id=$1 FOR KEY SHARE)
            SELECT set_config($2,$3,true) AS longest,
                pg_advisory_xact_lock(hashtextextended(held.id || $4,0))::text AS operation,
                pg_advisory_xact_lock_shared(hashtextextended(held.id || '/currency',0))::text AS currencies
            FROM held",
            p.workspace, limit, LONGEST, p.operation.to_string(),
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Forbidden)?;
        write.waited();
        let actor = sqlx::query!(
            r#"SELECT a.name,m.role AS "role: Role"
            FROM file_passes p JOIN agents g ON g.id=p.agent_id AND g.account_id=p.account_id
            JOIN agent_clients a ON a.id=g.client_id
            JOIN memberships m ON m.id=p.membership_id AND m.account_id=p.account_id AND m.workspace_id=p.workspace_id
            WHERE p.digest=$1 AND p.operation_id=$2 AND p.direction='upload'
            FOR SHARE OF g,m"#,
            p.hash, p.operation,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Forbidden)?;
        if !actor.role.edits() {
            return Err(Failure::Forbidden);
        }
        let staged = self.staged.take().ok_or(Failure::Unavailable)?;
        let (data, writing) = staged
            .publish(store, instance, p.workspace, self.upload)
            .await?;
        self.writing = Some(writing);
        let who = (p.account, p.membership);
        register(write.db(), p.workspace, self.upload, &data, who).await?;
        Ok((p.workspace, p.account, actor.name))
    }

    /// The save now holds all the records this was about, in the ordinary
    /// order. An erase takes them before it removes their passes too.
    pub(crate) async fn consume(&self, write: &mut Write) -> Result<Uuid, Failure> {
        sqlx::query_scalar!(
            r#"DELETE FROM file_passes p
             WHERE digest=$1 AND operation_id=$2 AND direction='upload'
                AND target_count=(SELECT count(*) FROM file_pass_about t WHERE t.digest=p.digest AND t.workspace_id=p.workspace_id)
             RETURNING coalesce(run,gen_random_uuid()) AS "run!""#,
            self.pass.hash, self.pass.operation,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Forbidden)
    }
}
