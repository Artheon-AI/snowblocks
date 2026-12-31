//! The erase transaction already holds the records. Hold their contents in ID
//! order as well: two simultaneous erases must see which removed the last name.
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;

pub(crate) async fn only_about(
    db: &mut PgConnection,
    workspace: Uuid,
    linked: &[Uuid],
    gone: &[Uuid],
) -> Result<Vec<Uuid>, Failure> {
    Ok(sqlx::query_scalar!(
        r#"SELECT file_id AS "id!" FROM entry_about
        WHERE workspace_id=$1 AND file_id=ANY($2)
        GROUP BY file_id HAVING bool_and(target=ANY($3))"#,
        workspace,
        linked,
        gone
    )
    .fetch_all(db)
    .await?)
}

pub(crate) async fn hold_contents(
    db: &mut PgConnection,
    workspace: Uuid,
    records: &[Uuid],
) -> Result<Vec<Uuid>, Failure> {
    Ok(sqlx::query_scalar!(
        "SELECT id FROM file_contents WHERE workspace_id=$1 AND id IN (
            SELECT content_id FROM files WHERE workspace_id=$1 AND id=ANY($2)
        ) ORDER BY id FOR NO KEY UPDATE",
        workspace,
        records
    )
    .fetch_all(db)
    .await?)
}

/// A new statement after the wait and after the delete. A record in the trash
/// still names its content. A used upload can never become claimable again.
pub(crate) async fn release_contents(
    db: &mut PgConnection,
    workspace: Uuid,
    held: &[Uuid],
    immediate: bool,
) -> Result<(), Failure> {
    if immediate {
        // The caller can drain the queue after commit. A crash leaves it for the next round.
        sqlx::query!(
            "WITH gone AS (DELETE FROM file_contents c
             WHERE workspace_id=$1 AND id=ANY($2) AND used_at IS NOT NULL
             AND NOT EXISTS (SELECT FROM files WHERE workspace_id=$1 AND content_id=c.id)
             RETURNING workspace_id, id)
             INSERT INTO removed_files SELECT * FROM gone ON CONFLICT DO NOTHING",
            workspace,
            held
        )
        .execute(db)
        .await?;
        return Ok(());
    }
    sqlx::query!(
        "UPDATE file_contents c SET unused_since=clock_timestamp()
         WHERE workspace_id=$1 AND id=ANY($2) AND unused_since IS NULL
           AND NOT EXISTS (SELECT FROM files WHERE workspace_id=$1 AND content_id=c.id)",
        workspace,
        held
    )
    .execute(db)
    .await?;
    Ok(())
}
