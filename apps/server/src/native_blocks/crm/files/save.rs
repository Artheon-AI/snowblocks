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
        "UPDATE files f SET version = g.version, name = g.name, own = g.own,
        trashed_at = g.trashed_at, search = fold(g.search)
    FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, name text,
        own jsonb, trashed_at timestamptz, search text)
    WHERE f.workspace_id = $1 AND f.id = g.id",
        workspace,
        rows,
    )
    .execute(&mut *db)
    .await?;
    about::write(db, workspace, kind, records).await
}
