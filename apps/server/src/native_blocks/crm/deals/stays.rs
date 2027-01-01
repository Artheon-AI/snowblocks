//! Since when a deal is in its stage, and in which ones it was before. Each time that it enters one
//! is a row, and the last row that counts is the stage that the deal is in.
use sqlx::PgConnection;
use uuid::Uuid;

use super::STAGE;
use crate::platform::Failure;
use crate::records::{Change, Description, Elsewhere, Type};

/// For how many days a deal is in its stage, as `days_since` counts them. All of them are read at once,
/// and not for each deal. What day it is now, and when a stay began, takes a while to say in another
/// time zone. So the first is worked out once, and the second only for the last stay of each deal.
pub(super) const DAYS: Description = Description::new("days_in_stage", "Days in stage", Type::Days)
    .follows()
    .elsewhere(Elsewhere {
        joins: &["LEFT JOIN (SELECT l.deal_id,
                    w.today - (l.entered_at AT TIME ZONE w.time_zone)::date AS days
                FROM (SELECT time_zone, (now() AT TIME ZONE time_zone)::date AS today
                        FROM workspaces WHERE id = $1 OFFSET 0) w,
                    (SELECT DISTINCT ON (s.deal_id) s.deal_id, s.entered_at FROM deal_stays s
                        WHERE s.workspace_id = $1 AND s.counts
                        ORDER BY s.deal_id, s.number DESC) l) stay
                ON stay.deal_id = r.id"],
        // A board sorts only open or recently closed records, often filtered further.
        // Look up their latest stay in the primary key instead of sorting every stay twice.
        of_few: Some(
            "(SELECT (now() AT TIME ZONE w.time_zone)::date
                    - (s.entered_at AT TIME ZONE w.time_zone)::date
                FROM deal_stays s JOIN workspaces w ON w.id = s.workspace_id
                WHERE s.workspace_id = $1 AND s.deal_id = r.id AND s.counts
                ORDER BY s.number DESC LIMIT 1)",
        ),
        ..Elsewhere::value("stay.days")
    });

/// Begin a stay for each deal that this change put into another stage. One that takes back a move
/// takes its stay out of the count, or puts it back with its first start. An old one stays out if a
/// later one counts: the deal was elsewhere since, so it begins a new stay.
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
    if change.takes_back {
        sqlx::query!(
            "WITH known AS (SELECT s.deal_id, s.number, s.counts, u.depth IS NOT NULL AS undone,
                        coalesce(u.depth % 2 = 0, s.counts) AS holds
                    FROM deal_stays s LEFT JOIN undone_by($1, $3) u ON u.revision = s.revision
                    WHERE s.workspace_id = $1 AND s.deal_id = ANY($2)),
                later AS (SELECT *, coalesce(bool_or(holds) OVER (PARTITION BY deal_id
                        ORDER BY number DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
                        false) AS was_left
                    FROM known)
            UPDATE deal_stays s SET counts = t.holds AND (t.counts OR NOT t.was_left) FROM later t
            WHERE s.workspace_id = $1 AND s.deal_id = t.deal_id AND s.number = t.number
                AND t.undone",
            workspace,
            &deals,
            change.revision,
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
