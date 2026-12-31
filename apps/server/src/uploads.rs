//! An upload owns bytes, never a record. Only a save can claim it.
mod http;
mod receive;
mod store;

use std::collections::HashSet;
use std::time::Duration;

use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) use self::http::{routes, transfers};
pub(crate) use self::store::Store;
use crate::platform::{Database, Failure, Write};

impl Store {
    /// Called only inside the records transaction. A concurrent claim or expiry waits for
    /// that transaction to finish and rechecks the row. Another person's ID never locks it.
    pub(crate) async fn claim(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        account: Option<Uuid>,
        ids: &[Uuid],
    ) -> Result<HashSet<Uuid>, Failure> {
        let rows = sqlx::query!(
            "WITH mine AS (SELECT id FROM file_contents
                WHERE workspace_id = $1 AND id = ANY($2) AND sent_by = $3
                    AND used_at IS NULL AND sent_at > statement_timestamp() - interval '24 hours'
                ORDER BY id FOR UPDATE)
            UPDATE file_contents c SET used_at = clock_timestamp(), unused_since = NULL
            FROM mine WHERE c.workspace_id = $1 AND c.id = mine.id
            RETURNING c.id, c.size",
            workspace,
            ids,
            account,
        )
        .fetch_all(db)
        .await?;
        let mut claimed = HashSet::new();
        for row in rows {
            // The folder may have gone away since the upload.
            drop(self.read(workspace, row.id, row.size).await?);
            claimed.insert(row.id);
        }
        Ok(claimed)
    }

    /// Keep a durable list of removals, including while the folder is unavailable.
    pub(crate) async fn expire(&self, db: &Database) -> Result<(), Failure> {
        let mut write = Write::begin(db).await?;
        sqlx::query!(
            "WITH gone AS (DELETE FROM file_contents
                WHERE used_at IS NULL AND unused_since IS NOT NULL
                    AND sent_at <= statement_timestamp() - interval '24 hours'
                RETURNING workspace_id, id)
            INSERT INTO removed_files SELECT workspace_id, id FROM gone"
        )
        .execute(write.db())
        .await?;
        write.finish().await?;

        let pending = sqlx::query!("SELECT workspace_id, content_id FROM removed_files")
            .fetch_all(db.pool()?)
            .await?;
        for row in pending {
            let (workspace, id) = (row.workspace_id, row.content_id);
            if self.remove(workspace, id).await.is_ok() {
                let mut write = Write::begin(db).await?;
                sqlx::query!(
                    "DELETE FROM removed_files WHERE workspace_id = $1 AND content_id = $2",
                    workspace,
                    id
                )
                .execute(write.db())
                .await?;
                write.finish().await?;
            }
        }
        Ok(())
    }
}

pub(crate) async fn tidy(db: Database, store: Store, old_compose: bool) {
    if old_compose {
        tracing::info!(
            "Snowblocks is running without files. In compose.yaml, under services.snowblocks, \
             add SNOWBLOCKS_FILES: /files to environment and - files:/files to volumes. \
             Add files: under the top-level volumes, then run docker compose up --detach --wait."
        );
        return;
    }
    loop {
        if store.clean_up().await.is_err() {
            tracing::warn!(
                "Files unavailable. Set SNOWBLOCKS_FILES to the folder of this instance."
            );
        } else if store.expire(&db).await.is_err() {
            tracing::warn!("Could not finish removing old uploads. Will try again.");
        }
        tokio::select! {
            () = tokio::time::sleep(Duration::from_hours(1)) => {}
            () = db.live.stopped() => return,
        }
    }
}
