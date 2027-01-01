//! An upload owns bytes, never a record. Only a save can claim it.
mod dir;
mod erase;
mod expire;
mod folder;
mod http;
mod operator;
mod pass;
pub(crate) use pass::{Delivery, Sending, expire as expire_passes, routes as pass_routes};
mod receive;
mod store;
mod words;

use std::collections::HashSet;
use std::time::Duration;

use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) use self::erase::{hold_contents, release_contents};
pub use self::folder::FileProblem;
pub(crate) use self::http::{routes, transfers};
#[cfg(test)]
pub(crate) use self::operator::choose;
pub use self::operator::go_on_without_files;
pub(crate) use self::store::Store;
use crate::platform::{Database, Failure};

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
                    AND membership_id = (SELECT id FROM memberships WHERE workspace_id = $1 AND account_id = $3)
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
}

impl Store {
    async fn clean(&self, db: &Database, compose: bool) {
        let problem = self.problem(db.id().unwrap_or_default()).await;
        if let Some(why) = problem {
            tracing::warn!(path = ?self.path, "{}", why.instructions(compose));
        }
        if matches!(problem, None | Some(folder::FileProblem::Full))
            && self.expire(db).await.is_err()
        {
            tracing::warn!("Could not finish removing old uploads. Will try again.");
        }
    }
}

pub(crate) async fn tidy(db: Database, store: Store, compose: bool) {
    let without = compose && store.path.is_none();
    if without {
        tracing::info!(
            "Snowblocks is running without files. In compose.yaml, under services.snowblocks, \
             add SNOWBLOCKS_FILES: /files to environment and - files:/files to volumes. \
             Add files: under the top-level volumes, then run docker compose up --detach --wait."
        );
    }
    loop {
        if expire_passes(&db).await.is_err() {
            tracing::warn!("Could not remove expired file passes.");
        }
        if !without {
            store.clean(&db, compose).await;
        }
        tokio::select! {
            () = tokio::time::sleep(Duration::from_hours(1)) => {}
            () = db.live.stopped() => return,
        }
    }
}
