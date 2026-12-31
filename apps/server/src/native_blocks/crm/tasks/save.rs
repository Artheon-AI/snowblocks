//! Save the task and its links together.
use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

use super::{FIELDS, about};
use crate::platform::Failure;
use crate::records::Loaded;

pub(super) async fn write(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &str,
    records: &[&Loaded],
) -> Result<(), Failure> {
    let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($2)
            AS g (id uuid, version bigint, title text, due date, owner uuid,
                finished_at timestamptz, finished_by uuid, added_by uuid, added_with text,
                own jsonb, trashed_at timestamptz, search text)),
            changed AS (UPDATE tasks t SET version = g.version, title = g.title, due = g.due,
                owner = g.owner, finished_by = g.finished_by,
                -- Reading a task gives milliseconds. An unrelated edit must keep the original position.
                finished_at = CASE WHEN date_trunc('milliseconds', t.finished_at) = g.finished_at
                    THEN t.finished_at ELSE g.finished_at END,
                own = g.own, trashed_at = g.trashed_at, search = fold(g.search)
                FROM given g WHERE t.workspace_id = $1 AND t.id = g.id AND g.version > 1)
        INSERT INTO tasks (workspace_id, id, version, title, due, owner, finished_at,
            finished_by, added_by, added_with, by_server, own, trashed_at, search)
        SELECT $1, g.id, g.version, g.title, g.due, g.owner, g.finished_at, g.finished_by,
            g.added_by, g.added_with, g.added_by IS NULL, g.own, g.trashed_at, fold(g.search)
        FROM given g WHERE g.version = 1 ORDER BY g.id",
        workspace,
        rows,
    )
    .execute(&mut *db)
    .await?;
    about::write(db, workspace, kind, records).await
}
