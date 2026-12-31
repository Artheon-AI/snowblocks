//! One pass through the deals that predate tasks. A server that goes away
//! leaves the next page, including any unfinished save, for another server.
use sqlx::PgConnection;
use tokio::time::{Duration, sleep};
use uuid::Uuid;

use super::{KINDS, deals::Deals};
use crate::platform::{Database, Failure};
use crate::records::make_for_existing;

const PAGE: u16 = 50;

pub(crate) async fn make_tasks(db: Database) {
    let work = async {
        loop {
            make_missing(&db).await;
            sleep(Duration::from_mins(1)).await;
        }
    };
    tokio::select! {
        () = work => {}
        () = db.live.stopped() => {}
    }
}

pub(crate) async fn make_missing(db: &Database) {
    let Ok(pool) = db.pool() else { return };
    let Ok(mut pending) = sqlx::query_scalar!(
        "SELECT workspace_id FROM crm_settings WHERE made_tasks_at IS NULL ORDER BY workspace_id"
    )
    .fetch_all(pool)
    .await
    else {
        return;
    };
    while !pending.is_empty() {
        let mut more = Vec::new();
        for workspace in pending {
            let page = async |connection: &mut PgConnection| next(connection, workspace).await;
            match make_for_existing(db, workspace, KINDS, &Deals, page).await {
                Ok(true) => more.push(workspace),
                Ok(false) => {}
                Err(_) => tracing::warn!("Could not make tasks in a workspace. Will try again."),
            }
            // Give waiting saves the next place, also on another server.
            sleep(Duration::from_millis(5)).await;
        }
        pending = more;
    }
}

async fn next(db: &mut PgConnection, workspace: Uuid) -> Result<(Vec<Uuid>, bool), Failure> {
    let Some(through) = sqlx::query_scalar!(
        "SELECT made_tasks_through FROM crm_settings WHERE workspace_id=$1 AND made_tasks_at IS NULL
            FOR NO KEY UPDATE SKIP LOCKED",workspace
    )
    .fetch_optional(&mut *db)
    .await?
    else {
        return Ok((Vec::new(), false));
    };
    let page = sqlx::query_scalar!(
        "SELECT id FROM deals WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id > $2)
            AND closed IS NOT NULL AND trashed_at IS NULL
            ORDER BY id LIMIT $3 FOR NO KEY UPDATE",
        workspace,
        through,
        i64::from(PAGE)
    )
    .fetch_all(&mut *db)
    .await?;
    let more = page.len() == usize::from(PAGE);
    sqlx::query!(
        "UPDATE crm_settings SET made_tasks_through=$2,
            made_tasks_at=CASE WHEN NOT $3 THEN clock_timestamp() END WHERE workspace_id=$1",
        workspace,
        page.last().filter(|_| more),
        more
    )
    .execute(&mut *db)
    .await?;
    // A save we just waited for may already have made the task. This
    // statement sees it even if somebody has since finished or erased it.
    let ids = sqlx::query_scalar!(
        r#"SELECT d.id AS "id!" FROM unnest($2::uuid[]) d(id)
        CROSS JOIN LATERAL (SELECT number FROM deal_stays s WHERE s.workspace_id=$1
            AND s.deal_id=d.id AND s.counts ORDER BY number DESC LIMIT 1) stay
        WHERE NOT EXISTS (SELECT FROM made_tasks m WHERE m.workspace_id=$1
            AND m.deal_id=d.id AND m.stay=stay.number)"#,
        workspace,
        &page
    )
    .fetch_all(db)
    .await?;
    Ok((ids, more))
}
