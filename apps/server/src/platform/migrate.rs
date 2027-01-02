//! Brings the schema up to date with the files in `migrations`, or refuses a database that does
//! not fit this server.
//!
//! SQLx applies each file in a transaction of its own, together with the row that says so in
//! `_sqlx_migrations`. A start that was cut off leaves whole files behind, and the next one goes
//! on from there.
use sqlx::PgConnection;
use sqlx::error::DatabaseError;
use sqlx::migrate::{MigrateError, Migrator};

pub(crate) static MIGRATOR: Migrator = sqlx::migrate!();

/// Why the database cannot be used, and what to do. The log shows it, so it is always a fixed
/// text and never what PostgreSQL said.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub(crate) struct Problem(pub(crate) &'static str);

impl Problem {
    /// Whether it can be over by itself, so that trying again is worth it.
    pub(super) fn passes(&self) -> bool {
        [UNREACHABLE, TIMED_OUT, LOST].contains(self)
    }
}

pub(crate) const EARLIER: Problem = Problem(
    "This database is from an earlier version of Snowblocks and cannot be carried over. \
     Nothing in it was changed. In a development checkout stop Snowblocks, then run \
     just reset-db. Anywhere else give Snowblocks an empty database",
);
pub(crate) const NEWER: Problem = Problem(
    "A newer version of Snowblocks has used this database. Nothing in it was changed. \
     Start that version or a later one, or restore a copy from before it, see docs/restore.md",
);
pub(crate) const OTHER_SCRIPTS: Problem = Problem(
    "This database was made with other migrations than this version of Snowblocks has. \
     Nothing in it was changed. Start the version that made it. In a development checkout \
     you can also stop Snowblocks, then run just reset-db",
);
pub(crate) const FOREIGN: Problem = Problem(
    "This database holds something else than Snowblocks. Nothing in it was changed. \
     Give Snowblocks an empty database",
);
const OTHER_INSTALLATION: Problem = Problem(
    "The database now belongs to another installation than when Snowblocks started. \
     If that is intended, restart Snowblocks",
);
pub(crate) const BEHIND: Problem = Problem(
    "The database is older than when Snowblocks started, as after a copy was restored. \
     Restart Snowblocks to bring it up to date",
);
pub(super) const UNREACHABLE: Problem = Problem(
    "Could not connect. Check that PostgreSQL runs, that SNOWBLOCKS_DATABASE_SOCKET is the \
     folder of its socket, and that it has a user and a database called snowblocks",
);
pub(super) const TIMED_OUT: Problem =
    Problem("PostgreSQL did not answer in time. Check that it works");
pub(crate) const LOST: Problem = Problem(
    "The connection to PostgreSQL ended. A migration that was under way is undone. Check that \
     PostgreSQL keeps running",
);
const UNREADABLE: Problem =
    Problem("Could not read the database. Check that PostgreSQL works, then restart Snowblocks");
pub(crate) const INTERRUPTED: Problem = Problem(
    "A migration did not finish and was undone. Restart Snowblocks to try again. If that does \
     not help, start the version you had before",
);

/// PostgreSQL ends a statement that takes longer than the connection allows.
const CANCELED: &str = "57014";

/// Whether PostgreSQL went away, or has no room at the moment. It says nothing about what was
/// asked.
fn lost(error: &sqlx::Error) -> bool {
    match error {
        sqlx::Error::Io(_) | sqlx::Error::Protocol(_) => true,
        // Connections, resources, and whoever runs PostgreSQL. The last also has `CANCELED`.
        sqlx::Error::Database(error) => error.code().is_some_and(|code| {
            code != CANCELED
                && ["08", "53", "57"]
                    .iter()
                    .any(|class| code.starts_with(class))
        }),
        _ => false,
    }
}

impl From<sqlx::Error> for Problem {
    fn from(error: sqlx::Error) -> Self {
        let code = error.as_database_error().and_then(DatabaseError::code);
        if code.is_some_and(|code| code == CANCELED) {
            TIMED_OUT
        } else if lost(&error) {
            LOST
        } else {
            UNREADABLE
        }
    }
}

struct Applied {
    version: i64,
    checksum: Vec<u8>,
}

async fn applied(db: &mut PgConnection) -> Result<Vec<Applied>, sqlx::Error> {
    sqlx::query_as!(
        Applied,
        "SELECT version, checksum FROM _sqlx_migrations ORDER BY version"
    )
    .fetch_all(db)
    .await
}

/// Refuse anything but the first of our files, in their order and as they are now.
fn compare(applied: &[Applied], ours: &Migrator) -> Result<(), Problem> {
    for (index, theirs) in applied.iter().enumerate() {
        match ours.iter().nth(index) {
            None => return Err(NEWER),
            Some(ours) if ours.version != theirs.version || *ours.checksum != theirs.checksum => {
                return Err(OTHER_SCRIPTS);
            }
            Some(_) => {}
        }
    }
    Ok(())
}

/// Refuse a database that is not ours to migrate. This only reads. SQLx has such a check too,
/// but makes its table first, also in a database that belongs to something else.
pub(super) async fn inspect(db: &mut PgConnection, ours: &Migrator) -> Result<(), Problem> {
    // In this order, because another server may be migrating right now. It makes the table of
    // SQLx before any other, and each file comes with its row.
    let tables = sqlx::query_scalar!(
        r#"SELECT tablename::text AS "name!" FROM pg_tables WHERE schemaname = 'public'"#
    )
    .fetch_all(&mut *db)
    .await?;
    let has = |name: &str| tables.iter().any(|table| table == name);
    let applied = if has("_sqlx_migrations") {
        applied(db).await?
    } else {
        Vec::new()
    };
    if !applied.is_empty() {
        compare(&applied, ours)
    } else if has("schema_migrations") {
        Err(EARLIER)
    } else if tables.iter().any(|table| table != "_sqlx_migrations") {
        Err(FOREIGN)
    } else {
        Ok(())
    }
}

/// Apply what is missing. Two servers that start together take turns.
pub(super) async fn migrate(db: &mut PgConnection, ours: &Migrator) -> Result<(), Problem> {
    // What `Migrator::run` calls. SQLx offers it for a task that may move between threads, where
    // the compiler does not accept `run` itself.
    let applied = ours.run_direct(None, db, false).await;
    applied.map_err(|error| match error {
        MigrateError::VersionMissing(_) => NEWER,
        MigrateError::VersionMismatch(_) => OTHER_SCRIPTS,
        MigrateError::Execute(error) | MigrateError::ExecuteMigration(error, _) if lost(&error) => {
            LOST
        }
        MigrateError::ExecuteMigration(error, version) => {
            let error = error.as_database_error();
            let code = error.and_then(DatabaseError::code).unwrap_or_default();
            tracing::error!(version, %code, "A migration failed.");
            INTERRUPTED
        }
        _ => INTERRUPTED,
    })
}

/// Build the indexes with the order of names again if ICU has another version than when they were
/// made. It may order names otherwise, and an index in the earlier order skips or repeats some.
/// PostgreSQL itself only warns of that.
pub(super) async fn reorder(db: &mut PgConnection) -> Result<(), Problem> {
    let outdated = sqlx::query_scalar!(
        r#"SELECT collversion IS DISTINCT FROM pg_collation_actual_version(oid) AS "outdated!"
        FROM pg_collation
        WHERE collname = 'neutral' AND collnamespace = 'public'::regnamespace"#
    )
    .fetch_optional(&mut *db)
    .await?;
    if outdated != Some(true) {
        return Ok(());
    }
    tracing::info!("ICU has another version. The indexes with the order of names are built again.");
    // One statement, so a start that is cut off leaves the version as it was, and the next one does
    // all of it. An index depends on the order through what it sorts by, or through a column that it
    // only reads.
    sqlx::query!(
        "DO $$
        DECLARE
            ordered oid := 'public.neutral'::regcollation;
            index regclass;
        BEGIN
            FOR index IN SELECT i.oid FROM pg_class i WHERE i.relkind = 'i' AND EXISTS (
                SELECT FROM pg_depend d
                LEFT JOIN pg_attribute a ON d.refclassid = 'pg_class'::regclass
                    AND a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
                WHERE d.classid = 'pg_class'::regclass AND d.objid = i.oid
                  AND (a.attcollation = ordered
                    OR d.refclassid = 'pg_collation'::regclass AND d.refobjid = ordered)
            ) ORDER BY i.oid
            LOOP
                EXECUTE format('REINDEX INDEX %s', index);
            END LOOP;
            -- What two names have in common depends on ICU as well.
            UPDATE public.contacts SET first_name = first_name
            WHERE alike <> public.plain(first_name || ' ' || last_name);
            UPDATE public.companies SET name = name WHERE alike <> public.alike(name);
            UPDATE public.deals SET name = name WHERE alike <> public.plain(name);
            UPDATE public.tasks SET title = title WHERE alike <> public.plain(title);
            UPDATE public.notes SET title = title WHERE alike <> public.plain(name);
            UPDATE public.files SET name = name WHERE alike <> public.plain(name);
            ALTER COLLATION public.neutral REFRESH VERSION;
        END $$"
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Which installation this is.
pub(super) async fn installation(db: &mut PgConnection) -> Result<String, Problem> {
    Ok(
        sqlx::query_scalar!(r#"SELECT id::text AS "id!" FROM installation"#)
            .fetch_one(db)
            .await?,
    )
}

/// Refuse a connection to another installation than `expected`, or to one whose schema is not
/// exactly the one this server brought about when it started.
pub(super) async fn check(
    db: &mut PgConnection,
    ours: &Migrator,
    expected: &str,
) -> Result<(), Problem> {
    inspect(&mut *db, ours).await?;
    if applied(&mut *db).await?.len() != ours.iter().count() {
        Err(BEHIND)
    } else if installation(db).await? != expected {
        Err(OTHER_INSTALLATION)
    } else {
        Ok(())
    }
}
