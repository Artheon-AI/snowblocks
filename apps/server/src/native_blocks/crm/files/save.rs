//! Save the file and its links together.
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
            AS g (id uuid, version bigint, name text, content_id uuid, added_by uuid,
                added_with text, own jsonb, trashed_at timestamptz, search text)),
        changed AS (UPDATE files f SET version = g.version, name = g.name, own = g.own,
            trashed_at = g.trashed_at, search = fold(g.search)
            FROM given g WHERE f.workspace_id = $1 AND f.id = g.id AND g.version > 1)
        INSERT INTO files (workspace_id, id, version, name, content_id, added_by, added_with,
            own, search)
        SELECT $1, id, version, name, content_id, added_by, added_with, own, fold(search)
        FROM given WHERE version = 1 ORDER BY id",
        workspace,
        rows,
    )
    .execute(&mut *db)
    .await?;
    about::write(db, workspace, kind, records).await
}
