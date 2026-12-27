//! What a start does to a database: it makes an empty one ready, goes on where another start
//! was cut off, and leaves alone what it cannot use.
use std::sync::Arc;
use std::time::Duration;

use sqlx::migrate::{Migration, MigrationType, Migrator};
use sqlx::{AssertSqlSafe, PgPool, SqlStr};
use tokio::sync::oneshot;
use tokio::time::{Instant, sleep};

use super::{Business, add, blocks, team};
use crate::platform::{
    BEHIND, Database, EARLIER, FOREIGN, LOST, MIGRATOR, NEWER, OTHER_SCRIPTS, Place, Problem,
    operator, secret,
};

#[expect(
    clippy::disallowed_methods,
    reason = "These statements change the schema or run in a database without one"
)]
async fn run(pool: &PgPool, sql: impl Into<String>) {
    let sql = AssertSqlSafe(sql.into());
    sqlx::raw_sql(sql).execute(pool).await.unwrap();
}

#[expect(
    clippy::disallowed_methods,
    reason = "These statements run in a database without our schema"
)]
async fn ask(pool: &PgPool, sql: impl Into<String>) -> String {
    let sql = AssertSqlSafe(sql.into());
    let found: Option<String> = sqlx::query_scalar(sql).fetch_one(pool).await.unwrap();
    found.unwrap_or_default()
}

/// A new database, and connections to it that no server knows about.
pub(super) async fn empty(migrations: &'static Migrator) -> (Place, PgPool) {
    let socket = std::env::var("SNOWBLOCKS_TEST_DATABASE")
        .expect("Run just test-database, which starts a disposable PostgreSQL");
    let options = sqlx::postgres::PgConnectOptions::new_without_pgpass()
        .socket(&socket)
        .username("snowblocks");
    let name: &'static str = format!("startup_{}", &secret().unwrap()[..16]).leak();
    let main = PgPool::connect_lazy_with(options.clone().database("snowblocks"));
    run(&main, format!("CREATE DATABASE {name}")).await;
    let place = Place {
        socket: socket.into(),
        name,
        migrations,
    };
    let pool = sqlx::postgres::PgPoolOptions::new().max_connections(2);
    (place, pool.connect_lazy_with(options.database(name)))
}

async fn refused(place: &Place) -> Problem {
    operator(place).await.err().expect("It was accepted")
}

/// Everything in the database: what there is, and every row of every table.
async fn picture(pool: &PgPool) -> String {
    let tables = ask(
        pool,
        "SELECT string_agg(format('SELECT %L, t::text FROM %I t', relname, relname), ' UNION ALL ')
        FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'",
    )
    .await;
    let rows = ask(
        pool,
        format!("SELECT string_agg(r::text, E'\\n' ORDER BY r::text) FROM ({tables}) r"),
    )
    .await;
    let things = ask(
        pool,
        "SELECT string_agg(oid::text || relname, ' ' ORDER BY oid) FROM pg_class
        WHERE relnamespace = 'public'::regnamespace",
    )
    .await;
    rows + &things
}

/// Our migrations and one that only exists here.
fn with_later(sql: &'static str) -> &'static Migrator {
    let mut migrations: Vec<_> = MIGRATOR.iter().cloned().collect();
    let version = migrations.last().unwrap().version + 1;
    let sql = SqlStr::from_static(sql);
    let simple = MigrationType::Simple;
    migrations.push(Migration::new(version, "later".into(), simple, sql, false));
    Box::leak(Box::new(Migrator::with_migrations(migrations)))
}

/// Start, and end the connection right before the file with this number is saved.
async fn cut_off(place: &Place, pool: &PgPool, version: i64) {
    run(
        pool,
        format!(
            "CREATE FUNCTION pause() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN PERFORM pg_sleep(60); RETURN NEW; END $$;
            CREATE TRIGGER pause BEFORE INSERT ON _sqlx_migrations FOR EACH ROW
            WHEN (NEW.version = {version}) EXECUTE FUNCTION pause()"
        ),
    )
    .await;
    let cutting = async {
        let sleeping = "SELECT count(pg_terminate_backend(pid))::text FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event = 'PgSleep'";
        while ask(pool, sleeping).await == "0" {
            sleep(Duration::from_millis(5)).await;
        }
    };
    let (problem, ()) = tokio::join!(refused(place), cutting);
    assert_eq!(problem, LOST);
    let saved = ask(pool, "SELECT count(*)::text FROM _sqlx_migrations").await;
    // Numbers can be left out.
    let mut files = place.migrations.iter();
    let before = files.position(|file| file.version == version).unwrap();
    assert_eq!(saved, before.to_string());
    run(pool, "DROP FUNCTION pause CASCADE").await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_restart_keeps_the_installation_and_what_is_in_it() {
    let (place, _) = empty(&MIGRATOR).await;
    let first = operator(&place).await.unwrap();
    let business = Business::start(&first).await;
    add(&first, &business.owner, "Customers").await.unwrap();

    let second = operator(&place).await.unwrap();
    assert_eq!(second.id(), first.id());
    add(&second, &business.admin, "Invoices").await.unwrap();
    assert_eq!(blocks(&second, &business).await, ["Customers", "Invoices"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn servers_that_start_together_share_one_installation() {
    let (place, _) = empty(&MIGRATOR).await;
    let started = tokio::join!(operator(&place), operator(&place), operator(&place));
    let ids = [started.0, started.1, started.2].map(|db| db.unwrap().id().unwrap().to_owned());
    assert_eq!(ids[0], ids[1]);
    assert_eq!(ids[1], ids[2]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_first_start_that_was_cut_off_is_finished_by_the_next() {
    for version in MIGRATOR.iter().map(|migration| migration.version) {
        let (place, pool) = empty(&MIGRATOR).await;
        // As SQLx makes it, so that the pause can be there before the first file.
        run(
            &pool,
            "CREATE TABLE _sqlx_migrations (version bigint PRIMARY KEY, description text NOT NULL,
            installed_on timestamptz NOT NULL DEFAULT now(), success boolean NOT NULL,
            checksum bytea NOT NULL, execution_time bigint NOT NULL)",
        )
        .await;
        cut_off(&place, &pool, version).await;
        let db = operator(&place).await.unwrap();
        let business = Business::start(&db).await;
        add(&db, &business.owner, "Customers").await.unwrap();
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_later_migration_that_was_cut_off_loses_nothing() {
    let (mut place, pool) = empty(&MIGRATOR).await;
    let db = operator(&place).await.unwrap();
    let business = Business::start(&db).await;
    add(&db, &business.owner, "Customers").await.unwrap();
    let before = (team(&db, &business).await, picture(&pool).await);
    assert!(before.1.contains("Customers"));

    place.migrations = with_later(
        "ALTER TABLE blocks ADD COLUMN note text NOT NULL DEFAULT 'from later';
        CREATE TABLE notes (id bigint PRIMARY KEY)",
    );
    let version = place.migrations.iter().last().unwrap().version;
    cut_off(&place, &pool, version).await;
    assert_eq!(picture(&pool).await, before.1, "Half of it was saved");

    let later = operator(&place).await.unwrap();
    assert_eq!(later.id(), db.id());
    let note = ask(&pool, "SELECT note FROM blocks").await;
    assert_eq!(note, "from later");
    // Everyone is still signed in and goes on where they were.
    assert_eq!(team(&later, &business).await, before.0);
    add(&later, &business.admin, "Invoices").await.unwrap();
    assert_eq!(blocks(&later, &business).await, ["Customers", "Invoices"]);

    let newer = picture(&pool).await;
    place.migrations = &MIGRATOR;
    assert_eq!(refused(&place).await, NEWER);
    assert_eq!(picture(&pool).await, newer);
}

/// Whoever had an account before people had names is called what everyone knew them by.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_earlier_account_is_called_by_its_username() {
    let earlier = MIGRATOR.iter().filter(|file| file.version < 11).cloned();
    let earlier = Migrator::with_migrations(earlier.collect());
    let (mut place, pool) = empty(Box::leak(Box::new(earlier))).await;
    drop(operator(&place).await.unwrap());
    run(
        &pool,
        "INSERT INTO accounts (username, email, password_hash) VALUES
            ('nora', 'nora@example.test', 'none'), ('Felix.B', 'felix@example.test', 'none')",
    )
    .await;
    place.migrations = &MIGRATOR;
    operator(&place).await.unwrap();
    let names = "SELECT string_agg(username || '=' || name, ' ' ORDER BY email) FROM accounts";
    assert_eq!(ask(&pool, names).await, "Felix.B=Felix.B nora=nora");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_migration_may_take_longer_than_an_ordinary_statement() {
    let (mut place, _) = empty(&MIGRATOR).await;
    operator(&place).await.unwrap();
    // An ordinary statement has four seconds.
    place.migrations = with_later("SELECT pg_sleep(4.5)");
    operator(&place).await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_cannot_be_used_is_refused_and_left_alone() {
    let (earlier, foreign, changed) =
        tokio::join!(empty(&MIGRATOR), empty(&MIGRATOR), empty(&MIGRATOR));
    run(
        &earlier.1,
        "CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL);
        INSERT INTO schema_migrations VALUES (1, 'CREATE TABLE installation');
        CREATE TABLE installation (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
        INSERT INTO installation DEFAULT VALUES",
    )
    .await;
    run(&foreign.1, "CREATE TABLE recipes AS SELECT 'soup' AS name").await;
    operator(&changed.0).await.unwrap();
    run(
        &changed.1,
        "UPDATE _sqlx_migrations SET checksum = 'other' WHERE version = 2",
    )
    .await;
    for ((place, pool), problem) in [
        (earlier, EARLIER),
        (foreign, FOREIGN),
        (changed, OTHER_SCRIPTS),
    ] {
        let before = picture(&pool).await;
        assert_eq!(refused(&place).await, problem);
        assert_eq!(picture(&pool).await, before);
    }
    // Whoever reads this in a checkout has to know what to do.
    assert!(EARLIER.to_string().contains("run just reset-db"));
}

/// End every connection of the server, so that it has to make new ones.
async fn hang_up(pool: &PgPool) {
    let others = "SELECT count(pg_terminate_backend(pid, 5000))::text FROM pg_stat_activity
        WHERE datname = current_database() AND application_name = 'snowblocks-server'";
    ask(pool, others).await;
}

/// Whether the server gets an answer from its database.
async fn answers(db: &Database) -> bool {
    let answer = sqlx::query_scalar!("SELECT id FROM installation");
    answer.fetch_one(db.pool().unwrap()).await.is_ok()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_running_server_talks_only_to_the_database_it_started_with() {
    let (place, pool) = empty(&MIGRATOR).await;
    let db = operator(&place).await.unwrap();
    let own = db.id().unwrap().to_owned();
    for (other, back) in [
        (
            "UPDATE installation SET id = gen_random_uuid()".to_owned(),
            format!("UPDATE installation SET id = '{own}'"),
        ),
        // As after an older copy was restored.
        (
            "CREATE TABLE kept AS SELECT * FROM _sqlx_migrations WHERE version = 4;
            DELETE FROM _sqlx_migrations WHERE version = 4"
                .to_owned(),
            "INSERT INTO _sqlx_migrations SELECT * FROM kept; DROP TABLE kept".to_owned(),
        ),
    ] {
        assert!(answers(&db).await);
        run(&pool, other).await;
        hang_up(&pool).await;
        assert!(!answers(&db).await, "It uses another database");
        run(&pool, back).await;
        let returned = Instant::now();
        assert!(answers(&db).await);
        assert!(returned.elapsed() < Duration::from_secs(1));
    }
    assert!(BEHIND.to_string().contains("Restart Snowblocks"));
}

/// A `VOLATILE` function looks at the database again, so one statement would mix two moments.
/// And nothing in the database may write but a turn.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_function_but_a_trigger_is_volatile() {
    let db = super::connect().await;
    let volatile = sqlx::query_scalar!(
        r#"SELECT p.proname::text AS "name!" FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.provolatile = 'v'
          AND p.prorettype <> 'trigger'::regtype
          -- Those of an extension are not ours.
          AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
              AND d.objid = p.oid AND d.deptype = 'e')"#
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(volatile, [""; 0], "Say STABLE, or do it in Rust");
}

/// SQLx has an open report that its pool can lose a place when whoever holds it goes away at
/// the wrong moment (launchbadge/sqlx#4349). Then the server would slowly stop answering.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn cut_connections_and_requests_use_up_no_place() {
    const ROUNDS: u64 = 20;
    let (place, pool) = empty(&MIGRATOR).await;
    let db = operator(&place).await.unwrap();
    let business = Arc::new(Business::start(&db).await);
    for round in 0..ROUNDS {
        // More than there are places, each gone after another short while.
        let asking: Vec<_> = (0..24)
            .map(|at| {
                let (db, business) = (db.clone(), business.clone());
                tokio::spawn(async move {
                    if at % 2 == 0 {
                        answers(&db).await;
                    } else {
                        let _ = add(&db, &business.owner, &format!("cut {round} {at}")).await;
                    }
                })
            })
            .collect();
        for (at, request) in asking.iter().enumerate() {
            if at.is_multiple_of(3) {
                sleep(Duration::from_micros(round * 37 % 1500)).await;
                request.abort();
            }
        }
        if round.is_multiple_of(5) {
            hang_up(&pool).await;
        }
        for request in asking {
            let _ = request.await;
        }
    }
    let connections = db.pool().unwrap();
    let mut held = Vec::new();
    for place in 0..connections.options().get_max_connections() {
        let connection = connections.acquire().await;
        held.push(connection.unwrap_or_else(|error| panic!("Place {place} is gone: {error}")));
    }
}

/// Someone who comes as soon as the instance says that it is ready finds it at its domain.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn is_ready_only_after_the_first_read() {
    let socket = std::env::var("SNOWBLOCKS_TEST_DATABASE").unwrap();
    let (begins, begun) = oneshot::channel();
    let (goes_on, held) = oneshot::channel();
    let first = |_| async move {
        begins.send(()).unwrap();
        held.await.unwrap();
    };
    let db = Database::start(Some(socket.into()), first, |_| async {});
    begun.await.unwrap();
    assert!(db.starting());
    goes_on.send(()).unwrap();
    while db.starting() {
        sleep(Duration::from_millis(5)).await;
    }
    assert!(db.id().is_some());
}
