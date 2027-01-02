//! An erased field is already invisible. Its row reserves the column until
//! the last value is gone, and tells the next server where work remains.
use uuid::Uuid;

use super::enter::By;
use super::options;
use crate::platform::{Database, Failure, Write};
use crate::records::kind::{Kinds, find};

pub(super) fn start(db: Database, kinds: Kinds, workspace: Uuid, id: Uuid) {
    tokio::spawn(async move {
        // A restart or the next round of emptying the trash retries an interruption.
        let _ = clear(&db, kinds, workspace, id).await;
    });
}

pub(super) async fn due(db: &Database, kinds: Kinds) -> Result<(), Failure> {
    let mut reading = Write::reading(db).await?;
    let due = sqlx::query!(
        "SELECT workspace_id,id FROM record_fields
         WHERE erasing OR removed_at <= now() - interval '30 days'"
    )
    .fetch_all(reading.db())
    .await?;
    drop(reading);
    for one in due {
        let _ = clear(db, kinds, one.workspace_id, one.id).await;
    }
    Ok(())
}

async fn clear(db: &Database, kinds: Kinds, workspace: Uuid, id: Uuid) -> Result<(), Failure> {
    let mut after = None;
    loop {
        let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
        By::Server { workspace }.enter(&mut write, "").await?;
        // A restore, a second worker or deletion of the workspace may have come first.
        options::alone(&mut write, workspace).await?;
        let Some(field) = sqlx::query!(
            "UPDATE record_fields SET erasing=true WHERE workspace_id=$1 AND id=$2
             AND (erasing OR removed_at <= now() - interval '30 days') RETURNING kind,key",
            workspace,
            id
        )
        .fetch_optional(write.db())
        .await?
        else {
            return Ok(());
        };
        let own = find(kinds, &field.kind)
            .and_then(|kind| kind.own_fields())
            .ok_or(Failure::Unavailable)?;
        let key = field.key.strip_prefix("own.").ok_or(Failure::Unavailable)?;
        after = (own.clear)(write.db(), workspace, key, after).await?;
        if after.is_none() {
            sqlx::query!(
                "DELETE FROM record_options WHERE workspace_id=$1 AND list=$2",
                workspace,
                format!("{}.{}", field.kind, field.key)
            )
            .execute(write.db())
            .await?;
            sqlx::query!(
                "DELETE FROM record_fields WHERE workspace_id=$1 AND id=$2",
                workspace,
                id
            )
            .execute(write.db())
            .await?;
            return write.commit().await;
        }
        write.commit().await?;
    }
}
