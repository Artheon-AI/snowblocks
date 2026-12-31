//! Takes out of the history what it says about those who are erased.
use uuid::Uuid;

use super::texts::About;
use crate::platform::{Failure, Write};
use crate::records::field::Description;

/// The records that go, and the texts of others that can have named them.
#[derive(Default)]
pub(super) struct Forgets {
    pub(super) gone: Vec<Uuid>,
    records: Vec<Uuid>,
    fields: Vec<String>,
}

impl Forgets {
    /// Everything that somebody typed in these before. Whatever a text said then can name them in a
    /// way that nobody thought of, and there it could never be corrected.
    pub(super) fn texts(&mut self, about: &About, described: &[Description]) {
        self.records.extend(about.keys());
        let typed = described.iter().filter(|of| of.is_typed());
        self.fields.extend(typed.map(|of| of.key.to_string()));
    }

    /// The digest of a save could tell whether somebody with a certain address was in it.
    pub(super) async fn forget(&self, write: &mut Write, workspace: Uuid) -> Result<(), Failure> {
        // The operation stays used. Nothing it could say about them survives.
        sqlx::query!(
            "UPDATE save_replies SET request = '', replaced = NULL, conflicts = '[]', without_next_step = '{}'
            WHERE workspace_id = $1 AND operation_id IN (
                SELECT operation_id FROM save_replies
                WHERE workspace_id = $1 AND (records && ($2::uuid[] || $3::uuid[]) OR without_next_step && $2)
                ORDER BY operation_id FOR NO KEY UPDATE)",
            workspace,
            &self.gone,
            &self.records
        )
        .execute(write.db())
        .await?;
        // In one order, because two records of one import can be erased by two people at once.
        let revisions = sqlx::query_scalar!(
            "SELECT c.revision FROM record_changes c WHERE c.workspace_id = $1 AND c.revision IN
                (SELECT r.revision FROM changed_records r
                    WHERE r.workspace_id = $1 AND r.record_id = ANY($2)
                UNION ALL SELECT r.revision FROM changed_records r
                    WHERE r.workspace_id = $1 AND r.record_id = ANY($3) AND (r.what = 'added' OR r.stretch > 0
                        OR EXISTS (SELECT FROM jsonb_array_elements(r.fields) f
                            WHERE f->>'field' = ANY($4))))
            ORDER BY c.revision FOR NO KEY UPDATE",
            workspace,
            &self.gone,
            &self.records,
            &self.fields,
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
        sqlx::query!(
            "WITH kept AS (DELETE FROM record_undo_kept
                WHERE workspace_id = $1 AND record_id = ANY($2))
            UPDATE changed_records SET effect=NULL, fields = CASE
                WHEN record_id <> ALL($2) THEN fields WHEN what='edited' THEN '[]'::jsonb END
            WHERE workspace_id=$1 AND revision=ANY($3) AND (
                (record_id=ANY($2) AND (fields IS NOT NULL OR effect IS NOT NULL))
                OR (effect->>'source')::uuid=ANY($2))",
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
            WHERE was.workspace_id = $1 AND was.record_id = ANY($2) AND rest.had
                AND r.workspace_id = $1 AND r.revision = was.revision
                AND r.record_id = was.record_id",
            workspace,
            &self.records,
            &self.fields,
        )
        .execute(write.db())
        .await?;
        Ok(())
    }
}
