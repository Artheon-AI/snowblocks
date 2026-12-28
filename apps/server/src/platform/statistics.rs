//! PostgreSQL plans a query from what it last counted in a table. It counts again by itself, but up
//! to a minute late, and until then a workspace that was just filled is read as if it were empty.
use sqlx::AssertSqlSafe;
use tokio::time::{Duration, Instant, sleep};

use super::db::Database;
use super::failure::Failure;
use super::turn::Write;

const LOOK: Duration = Duration::from_secs(5);
/// It rests this many times as long as it worked, so an import that goes on costs little.
const REST: u32 = 50;
/// After a failure, such as a disk that is too slow for it.
const PAUSE: Duration = Duration::from_secs(600);

/// Have PostgreSQL count again in each table of which much changed, until the server stops.
/// However many saves changed it, that happens once, and none of them waits for it.
pub(crate) async fn count_again(db: Database) {
    loop {
        let from = Instant::now();
        let next = match changed(&db).await {
            Ok(()) => LOOK.max(from.elapsed() * REST),
            Err(_) => PAUSE,
        };
        tokio::select! {
            () = sleep(next) => {}
            () = db.live.stopped() => return,
        }
    }
}

async fn changed(db: &Database) -> Result<(), Failure> {
    let tables = sqlx::query_scalar!(
        r#"SELECT format('ANALYZE (SKIP_LOCKED) %I.%I', schemaname, relname) AS "count!"
        FROM pg_stat_user_tables WHERE n_mod_since_analyze > 500 + n_live_tup / 50"#
    )
    .fetch_all(db.pool()?)
    .await;
    // A database that is away has nothing to count.
    for count in tables.unwrap_or_default() {
        // A table that PostgreSQL is busy with is skipped, and the next round comes back to it.
        let mut write = Write::begin(db).await?;
        write.extend().await?;
        #[expect(
            clippy::disallowed_methods,
            reason = "PostgreSQL quoted the name of its own table"
        )]
        sqlx::query(AssertSqlSafe(count))
            .persistent(false)
            .execute(write.db())
            .await?;
        write.finish().await?;
    }
    Ok(())
}
