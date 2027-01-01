//! A round takes an inventory with no transaction open. Committed removals survive
//! a crash and the content ID of a committed removal is never issued again.
use std::fs::File;
use std::io;

use rustix::fs::{self, AtFlags, FileType};
use tokio::task::spawn_blocking;
use uuid::Uuid;

use super::dir::{self, canonical};
use super::store::{Store, folder_error, temporary};
use crate::platform::{Database, Failure, Write};

type Content = (Uuid, Uuid);

fn collect(root: &File) -> io::Result<Vec<Content>> {
    let mut contents = Vec::new();
    dir::entries(root, |name, kind| {
        if kind == FileType::RegularFile && temporary(name) {
            // A second server can be streaming to this file.
            if let Ok(file) = dir::regular(root, name)
                && file.try_lock().is_ok()
            {
                fs::unlinkat(root, name, AtFlags::empty())?;
            }
        }
        let Some(workspace) = canonical(name).filter(|_| kind == FileType::Directory) else {
            return Ok(());
        };
        let listed = dir::workspace(root, workspace).and_then(|dir| {
            dir::entries(&dir, |name, kind| {
                if kind == FileType::RegularFile
                    && let Some(id) = canonical(name)
                {
                    contents.push((workspace, id));
                }
                Ok(())
            })
        });
        // What nobody can list now waits for a later round. The other workspaces do not.
        if let Err(error) = listed {
            tracing::warn!(%workspace, %error, "Could not read a folder of files. Check its permissions. Will try again.");
        }
        Ok(())
    })?;
    Ok(contents)
}

impl Store {
    #[cfg(test)]
    pub(crate) fn running_for_a_day(&self) {
        self.first.set(0).unwrap();
    }

    pub(super) async fn clean_up(&self, instance: &str) -> Result<Vec<Content>, Failure> {
        let (store, owner) = (self.clone(), instance.to_owned());
        spawn_blocking(move || {
            let root = store.lock(&owner)?;
            collect(&root).map_err(folder_error)
        })
        .await
        .map_err(|_| Failure::Unavailable)?
    }

    pub(crate) async fn expire(&self, db: &Database) -> Result<(), Failure> {
        let instance = db.id().ok_or(Failure::Unavailable)?;
        let listed = self.clean_up(instance).await?;
        for batch in listed.chunks(1000) {
            observe(db, batch).await?;
        }
        // An old copy can remember an upload the instant before its save. Give
        // never-used uploads a full day on this running server, even after restore.
        // One that restarts every day removes them after the 15 days of any other content.
        let first = self
            .first
            .get_or_try_init(|| async {
                sqlx::query_scalar!(
                    r#"SELECT ceil(extract(epoch FROM clock_timestamp()))::bigint AS "start!""#
                )
                .fetch_one(db.pool()?)
                .await
                .map_err(Failure::from)
            })
            .await?;
        let mut write = Write::begin(db).await?;
        sqlx::query!(
            "WITH gone AS (DELETE FROM file_contents c
             WHERE unused_since IS NOT NULL AND (
                (used_at IS NULL AND (greatest(sent_at,to_timestamp($1::bigint)) <= statement_timestamp() - interval '24 hours'
                    OR sent_at <= statement_timestamp() - interval '360 hours'))
                OR (used_at IS NOT NULL AND unused_since <= statement_timestamp() - interval '360 hours'))
             AND NOT EXISTS (SELECT FROM files WHERE workspace_id=c.workspace_id AND content_id=c.id)
             RETURNING workspace_id, id)
             INSERT INTO removed_files SELECT workspace_id, id FROM gone ON CONFLICT DO NOTHING",
             *first
        ).execute(write.db()).await?;
        // An upload may have committed between listing and observing its name.
        sqlx::query!(
            "DELETE FROM unknown_files u USING file_contents c
             WHERE (c.workspace_id,c.id)=(u.workspace_id,u.content_id)"
        )
        .execute(write.db())
        .await?;
        sqlx::query!(
            "WITH gone AS (DELETE FROM unknown_files u
             WHERE first_seen <= statement_timestamp() - interval '360 hours'
             AND NOT EXISTS (SELECT FROM file_contents WHERE workspace_id=u.workspace_id AND id=u.content_id)
             RETURNING workspace_id, content_id)
             INSERT INTO removed_files SELECT * FROM gone ON CONFLICT DO NOTHING"
        ).execute(write.db()).await?;
        write.finish().await?;
        self.remove_pending(db).await
    }

    pub(crate) fn remove_after_commit(&self, db: &Database) {
        let (store, db) = (self.clone(), db.clone());
        tokio::spawn(async move {
            // At most one worker on the mount, also when the disk has stopped answering.
            let _alone = store.removals.lock().await;
            let _ = store.remove_pending(&db).await;
        });
    }

    /// May also be called after a save has committed an immediate removal.
    pub(crate) async fn remove_pending(&self, db: &Database) -> Result<(), Failure> {
        let instance = db.id().ok_or(Failure::Unavailable)?;
        let pending = sqlx::query!("SELECT workspace_id, content_id FROM removed_files")
            .fetch_all(db.pool()?)
            .await?;
        for row in pending {
            let (workspace, id) = (row.workspace_id, row.content_id);
            let take = sqlx::query_scalar!(
                "SELECT true FROM removed_files r WHERE workspace_id=$1 AND content_id=$2
                 AND NOT EXISTS (SELECT FROM file_contents WHERE workspace_id=$1 AND id=$2)",
                workspace,
                id
            )
            .fetch_optional(db.pool()?)
            .await?;
            if take.is_none() {
                continue;
            }
            let (store, owner) = (self.clone(), instance.to_owned());
            let removed = spawn_blocking(move || {
                let root = store.lock(&owner)?;
                remove(&root, workspace, id).map_err(folder_error)
            })
            .await
            .map_err(|_| Failure::Unavailable)?;
            if removed.is_err() {
                tracing::warn!(path = ?self.path, %workspace, file = %id, "Could not remove a file. Check the mount and permissions. Will try again.");
            } else {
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

fn remove(root: &File, workspace: Uuid, id: Uuid) -> io::Result<()> {
    let name = id.to_string();
    let dir = match dir::workspace(root, workspace) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(()),
        result => result?,
    };
    let file = match dir::regular(&dir, &name) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => return dir.sync_all(),
        result => result?,
    };
    file.try_lock()?;
    fs::unlinkat(&dir, name, AtFlags::empty())?;
    dir.sync_all()
}

async fn observe(db: &Database, listed: &[Content]) -> Result<(), Failure> {
    let (spaces, ids): (Vec<_>, Vec<_>) = listed.iter().copied().unzip();
    let mut write = Write::begin(db).await?;
    sqlx::query!(
        "INSERT INTO unknown_files (workspace_id,content_id,first_seen)
         SELECT w,i,clock_timestamp() FROM unnest($1::uuid[], $2::uuid[]) AS found(w,i)
         WHERE NOT EXISTS (SELECT FROM file_contents WHERE workspace_id=w AND id=i)
           AND NOT EXISTS (SELECT FROM removed_files WHERE workspace_id=w AND content_id=i)
         ON CONFLICT DO NOTHING",
        &spaces,
        &ids
    )
    .execute(write.db())
    .await?;
    write.finish().await
}
