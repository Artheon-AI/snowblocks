//! What an undo cannot take back any more, because it was erased for good. Whoever offers an undo asks
//! this first, and whoever says what an undo did says it as well.
use std::collections::HashMap;

use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;

/// How much of one change is gone.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Gone {
    /// Those of its records that were erased since, of which it only changed a text that is gone, or
    /// that it took somebody out of for good.
    pub(super) records: i64,
    /// Whether nothing else is left that it did.
    pub(super) all: bool,
}

/// Those of these changes of which something is gone, by their revision.
pub(super) async fn gone(
    db: &mut PgConnection,
    workspace: Uuid,
    revisions: &[i64],
) -> Result<HashMap<i64, Gone>, Failure> {
    // Those that were erased are read once for all changes, because a run can have thousands.
    let rows = sqlx::query!(
        r#"SELECT r.revision AS "revision!", count(*) AS "records!",
            count(*) = (SELECT count(*) FROM changed_records a
                WHERE a.workspace_id = $1 AND a.revision = r.revision)
                AND (SELECT c.shape IS NULL AND c.options IS NULL FROM record_changes c
                    WHERE c.workspace_id = $1 AND c.revision = r.revision) AS "all!"
        FROM record_versions r LEFT JOIN (SELECT record_id FROM changed_records
            WHERE workspace_id = $1 AND what = 'erased') e ON e.record_id = r.record_id
        WHERE r.workspace_id = $1 AND r.revision = ANY($2)
            AND (e.record_id IS NOT NULL OR r.what = 'edited' AND r.fields = '[]'
                -- Whoever erased somebody took them out of the texts of others. That is as final.
                OR EXISTS (SELECT FROM changed_records a WHERE a.workspace_id = $1
                    AND a.revision = r.revision AND a.what = 'erased'))
        GROUP BY r.revision"#,
        workspace,
        revisions,
    )
    .fetch_all(db)
    .await?;
    let all = rows.into_iter().map(|row| {
        let gone = Gone {
            records: row.records,
            all: row.all,
        };
        (row.revision, gone)
    });
    Ok(all.collect())
}
