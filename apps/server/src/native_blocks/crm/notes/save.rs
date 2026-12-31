//! Save the note and its links together.
use std::collections::BTreeSet;

use serde_json::{Value, json};
use snowblocks_actions::document;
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
    let rows: Value = records
        .iter()
        .map(|one| {
            let mut row = one.columns(FIELDS);
            let blocks = document::read(row["text"].as_str().unwrap_or_default());
            let words = document::words(&blocks);
            let mentions: BTreeSet<_> = document::mentions(&blocks).collect();
            row["excerpt"] = words.excerpt.into();
            row["mentions"] = json!(mentions);
            row["search"] = format!(
                "{} {}",
                row["search"].as_str().unwrap_or_default(),
                words.search
            )
            .into();
            row
        })
        .collect();
    sqlx::query!(
        "WITH given AS (SELECT g.*,
                fold(CASE WHEN title IS NULL THEN 'Untitled ' ELSE '' END || g.search) AS words
            FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, title text, text text,
                excerpt jsonb, mentions jsonb,
                added_by uuid, added_with text, own jsonb, trashed_at timestamptz, search text)),
            changed AS (UPDATE notes n SET version = g.version, title = g.title, text = g.text,
                excerpt = g.excerpt, mentions = g.mentions,
                own = g.own, trashed_at = g.trashed_at, search = g.words
                FROM given g WHERE n.workspace_id = $1 AND n.id = g.id AND g.version > 1)
        INSERT INTO notes (workspace_id, id, version, title, text, added_by, added_with,
            own, trashed_at, search, excerpt, mentions)
        SELECT $1, g.id, g.version, g.title, g.text, g.added_by, g.added_with, g.own,
            g.trashed_at, g.words, g.excerpt, g.mentions
        FROM given g WHERE g.version = 1 ORDER BY g.id",
        workspace,
        rows,
    )
    .execute(&mut *db)
    .await?;
    about::write(db, workspace, kind, records).await
}
