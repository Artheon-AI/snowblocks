//! Since when a deal is in its stage, and in which ones it was before. Each time that it enters one
//! is a row, and the last row that counts is the stage that the deal is in.
use sqlx::PgConnection;
use uuid::Uuid;

use super::STAGE;
use crate::platform::Failure;
use crate::records::Change;

/// Begin a stay for each deal that this change put into another stage. One that takes back a move
/// takes its stay out of the count, or puts it back with its first start.
pub(super) async fn follow(
    db: &mut PgConnection,
    workspace: Uuid,
    change: &Change<'_>,
) -> Result<(), Failure> {
    let stage = STAGE;
    let moved = change
        .says(&stage)
        .filter_map(|(id, stage)| Some((id, stage.as_str()?.parse::<Uuid>().ok()?)));
    let (deals, stages): (Vec<_>, Vec<_>) = moved.unzip();
    if deals.is_empty() {
        return Ok(());
    }
    if let Some(undone) = change.undoes {
        // An undo of an undo puts the first change back in force, and so on.
        sqlx::query!(
            "WITH RECURSIVE undone AS (SELECT $3::bigint AS revision UNION ALL
                SELECT c.undoes FROM undone JOIN record_changes c
                    ON c.workspace_id = $1 AND c.revision = undone.revision
                    WHERE c.undoes IS NOT NULL)
            UPDATE deal_stays s SET counts = in_force($1, s.revision) FROM undone u
            WHERE s.workspace_id = $1 AND s.deal_id = ANY($2) AND s.revision = u.revision",
            workspace,
            &deals,
            undone,
        )
        .execute(&mut *db)
        .await?;
    }
    // Two servers can have different clocks, and still no stay begins before the one that it ends.
    sqlx::query!(
        "INSERT INTO deal_stays (workspace_id, deal_id, number, stage, entered_at, revision)
        SELECT $1, m.deal, coalesce(last.number, 0) + 1, m.stage,
            greatest(c.at, last.entered_at), c.revision
        FROM unnest($2::uuid[], $3::uuid[]) AS m (deal, stage)
        JOIN record_changes c ON c.workspace_id = $1 AND c.revision = $4
        CROSS JOIN LATERAL (SELECT max(s.number) AS number, max(s.entered_at) AS entered_at
            FROM deal_stays s WHERE s.workspace_id = $1 AND s.deal_id = m.deal) last
        WHERE m.stage IS DISTINCT FROM (SELECT s.stage FROM deal_stays s
            WHERE s.workspace_id = $1 AND s.deal_id = m.deal AND s.counts
            ORDER BY s.number DESC LIMIT 1)",
        workspace,
        &deals,
        &stages,
        change.revision,
    )
    .execute(db)
    .await?;
    Ok(())
}
