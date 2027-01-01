//! Takes out of the history what it says about those who are erased.
use uuid::Uuid;

use super::texts::About;
use crate::platform::{Database, Failure, Write};
use crate::records::field::Description;

/// The records that go, and the texts of others that can have named them.
#[derive(Default)]
pub(super) struct Forgets {
    pub(super) gone: Vec<Uuid>,
    records: Vec<Uuid>,
    fields: Vec<String>,
    clear: Vec<Uuid>,
}

impl Forgets {
    /// Everything that somebody typed in these before. Whatever a text said then can name them in a
    /// way that nobody thought of, and there it could never be corrected.
    pub(super) fn texts(&mut self, about: &About, described: &[Description], entry: bool) {
        self.records.extend(about.keys());
        if !entry {
            self.clear.extend(about.keys());
        }
        let typed = described.iter().filter(|of| of.is_typed());
        self.fields.extend(typed.map(|of| of.key.to_string()));
    }

    /// The digest of a save could tell whether somebody with a certain address was in it.
    pub(super) async fn forget(&self, write: &mut Write, workspace: Uuid) -> Result<(), Failure> {
        // A mention on a disputed line may never have reached the document, so the replies say
        // themselves whom they mention. Of the operation only the fact that it was used stays.
        let cleared = sqlx::query_scalar!(
            "UPDATE save_replies SET request = '', replaced = NULL, conflicts = '[]', without_next_step = '{}', mentions = '{}'
            WHERE workspace_id = $1 AND operation_id IN (
                SELECT operation_id FROM save_replies
                WHERE workspace_id = $1 AND (records && ($2::uuid[] || $3::uuid[]) OR without_next_step && $2
                    OR mentions && $2)
                ORDER BY operation_id FOR NO KEY UPDATE) RETURNING operation_id",
            workspace,
            &self.gone,
            &self.records
        )
        .fetch_all(write.db())
        .await?;
        // In one order, because two records of one import can be erased by two people at once.
        // A long list of sources can make PostgreSQL scan the whole history.
        // As a set it can be joined to the index of effects alone.
        let revisions = sqlx::query_scalar!(
            "SELECT c.revision FROM record_changes c WHERE c.workspace_id = $1 AND c.revision IN
                (SELECT revision FROM record_changes WHERE workspace_id=$1 AND operation_id=ANY($5)
                UNION ALL SELECT r.revision FROM changed_records r
                    WHERE r.workspace_id = $1 AND r.record_id = ANY($2)
                UNION ALL SELECT revision FROM changed_records
                    WHERE workspace_id=$1 AND effect IS NOT NULL AND (effect->>'source')::uuid IN (SELECT unnest($2::uuid[]))
                UNION ALL SELECT r.revision FROM changed_records r
                    WHERE r.workspace_id = $1 AND r.record_id = ANY($3) AND (r.what = 'added' OR r.stretch > 0
                        OR EXISTS (SELECT FROM jsonb_array_elements(r.fields) f
                            WHERE f->>'field' = ANY($4))))
            ORDER BY c.revision FOR NO KEY UPDATE",
            workspace,
            &self.gone,
            &self.records,
            &self.fields,
            &cleared,
        )
        .fetch_all(write.db())
        .await?;
        sqlx::query!(
            "UPDATE record_changes SET request = ''
            WHERE workspace_id = $1 AND revision = ANY($2) AND request <> ''",
            workspace,
            &revisions,
        )
        .execute(write.db())
        .await?;
        // A single revision may have hundreds of unrelated records. Use the
        // source index for effects on other records and the record index
        // for the ones erased. The two sets must be disjoint.
        sqlx::query!(
            "WITH kept AS (DELETE FROM record_undo_kept
                WHERE workspace_id = $1 AND record_id = ANY($2)),
            indirect AS (UPDATE changed_records SET effect=NULL
                WHERE workspace_id=$1 AND revision=ANY($3) AND record_id <> ALL($2)
                    AND effect IS NOT NULL AND (effect->>'source')::uuid IN (SELECT unnest($2::uuid[])))
            UPDATE changed_records SET effect=NULL, fields = CASE WHEN what='edited' THEN '[]'::jsonb END
            WHERE workspace_id=$1 AND revision=ANY($3) AND record_id=ANY($2)
                AND (fields IS NOT NULL OR effect IS NOT NULL)",
            workspace,
            &self.gone,
            &revisions,
        )
        .execute(write.db())
        .await?;
        if self.records.is_empty() {
            return Ok(());
        }
        // An undo still says that it left something there, and no longer what it wanted.
        sqlx::query!(
            "WITH kept AS (UPDATE record_undo_kept SET want = NULL
                WHERE workspace_id = $1 AND record_id = ANY($2) AND field = ANY($3))
            UPDATE changed_records r SET fields = CASE WHEN rest.fields IS NOT NULL THEN rest.fields
                WHEN r.what = 'edited' THEN '[]'::jsonb END
            FROM changed_records was CROSS JOIN LATERAL (SELECT jsonb_agg(f.said ORDER BY f.place)
                    FILTER (WHERE f.said->>'field' <> ALL($3)), bool_or(f.said->>'field' = ANY($3))
                FROM jsonb_array_elements(was.fields) WITH ORDINALITY f (said, place))
                AS rest (fields, had)
            WHERE was.workspace_id = $1 AND was.record_id = ANY($4) AND rest.had
                AND r.workspace_id = $1 AND r.revision = was.revision
                AND r.record_id = was.record_id",
            workspace,
            &self.records,
            &self.fields,
            &self.clear,
        )
        .execute(write.db())
        .await?;
        Ok(())
    }
}

/// A reply can hold a whole note. Nobody asks for it again after the days that the trash keeps
/// something, and with the history that has the same words it would be there twice for good.
pub(super) async fn replies(db: &Database) -> Result<(), Failure> {
    loop {
        let mut write = Write::begin(db).await?;
        let emptied = sqlx::query!(
            "UPDATE save_replies r SET request = '', replaced = NULL, conflicts = '[]', without_next_step = '{}', mentions = '{}'
            FROM (SELECT workspace_id, operation_id FROM save_replies
                WHERE request <> '' AND at < statement_timestamp() - interval '30 days'
                ORDER BY at LIMIT 500 FOR NO KEY UPDATE SKIP LOCKED) old
            WHERE r.workspace_id = old.workspace_id AND r.operation_id = old.operation_id"
        )
        .execute(write.db())
        .await?;
        write.finish().await?;
        if emptied.rows_affected() < 500 {
            return Ok(());
        }
    }
}

/// Entries keep the other words in every version. Deal with both ends of a
/// change, including the last save of a joined stretch. One update per batch.
pub(super) async fn history(
    write: &mut Write,
    workspace: Uuid,
    kind: &dyn crate::records::kind::Kind,
    fields: &[Description],
    people: &super::People,
    about: &About,
) -> Result<(), Failure> {
    let ids: Vec<_> = about.keys().copied().collect();
    let keys: Vec<_> = fields
        .iter()
        .filter(|of| of.is_typed())
        .map(|of| of.key.to_string())
        .collect();
    for batch in ids.chunks(250) {
        let rows = sqlx::query!(
            r#"SELECT record_id,revision,place,fields AS "fields!" FROM changed_records r
            WHERE workspace_id=$1 AND record_id=ANY($2) AND fields IS NOT NULL AND EXISTS
                (SELECT FROM jsonb_array_elements(fields) f WHERE f->>'field'=ANY($3))"#,
            workspace,
            batch,
            &keys
        )
        .fetch_all(write.db())
        .await?;
        let mut changes = Vec::new();
        for row in rows {
            let mut values: Vec<crate::records::save::Replaced> =
                serde_json::from_value(row.fields).map_err(|_| Failure::Unavailable)?;
            let mut redacted = false;
            for part in &mut values {
                let Some(of) =
                    crate::records::field::find(fields, &part.field).filter(|of| of.is_typed())
                else {
                    continue;
                };
                for value in part.before.iter_mut().chain(&mut part.after) {
                    if let serde_json::Value::String(text) = value
                        && let Some(clean) =
                            people.clean(of, text, &about[&row.record_id], kind.needs_upload())
                    {
                        *text = clean;
                        redacted = true;
                    }
                }
            }
            if redacted {
                changes.push(
                    serde_json::json!({"revision":row.revision,"place":row.place,"fields":values}),
                );
            }
        }
        if !changes.is_empty() {
            sqlx::query!(
                "UPDATE changed_records r SET fields=g.fields
                FROM jsonb_to_recordset($2) g(revision bigint,place int,fields jsonb)
                WHERE r.workspace_id=$1 AND r.revision=g.revision AND r.place=g.place",
                workspace,
                serde_json::Value::Array(changes)
            )
            .execute(write.db())
            .await?;
        }
    }
    Ok(())
}
