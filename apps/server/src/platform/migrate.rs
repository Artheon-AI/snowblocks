//! Brings the schema up to date, or refuses a database that does not fit this server.
use sqlx::PgConnection;
use tokio_postgres::Transaction;

const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/001_installation.sql"),
    include_str!("../../migrations/002_single_instance.sql"),
    include_str!("../../migrations/003_accounts.sql"),
    include_str!("../../migrations/004_claim.sql"),
    include_str!("../../migrations/005_sessions.sql"),
    include_str!("../../migrations/006_workspaces.sql"),
    include_str!("../../migrations/007_session_expiry.sql"),
    include_str!("../../migrations/008_client_grants.sql"),
    include_str!("../../migrations/009_membership_lifetimes.sql"),
    include_str!("../../migrations/010_blocks.sql"),
    include_str!("../../migrations/011_block_edits.sql"),
    include_str!("../../migrations/012_repeated_client_codes.sql"),
    include_str!("../../migrations/013_live_changes.sql"),
    include_str!("../../migrations/014_live_roles.sql"),
    include_str!("../../migrations/015_layouts.sql"),
    include_str!("../../migrations/016_histories.sql"),
    include_str!("../../migrations/017_told_changes.sql"),
    include_str!("../../migrations/018_invitations.sql"),
    include_str!("../../migrations/019_invitation_emails.sql"),
    include_str!("../../migrations/020_what_a_link_still_opens.sql"),
    include_str!("../../migrations/021_handing_over.sql"),
    include_str!("../../migrations/022_passwords.sql"),
    include_str!("../../migrations/023_links_by_hand.sql"),
    include_str!("../../migrations/024_either_name.sql"),
];

// Only fixed operator messages may leave the database boundary.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub(super) struct Problem(pub(super) &'static str);

/// Raised by `024_either_name.sql`.
const NO_ADDRESS: &str = "SB001";

impl From<tokio_postgres::Error> for Problem {
    fn from(error: tokio_postgres::Error) -> Self {
        if error.code().is_some_and(|code| code.code() == NO_ADDRESS) {
            Self(
                "Accounts from an earlier version have no email address of their own. \
                 They cannot be carried over, and nothing was changed. \
                 Reset the database: stop Snowblocks, then run just reset-db",
            )
        } else if error.code() == Some(&tokio_postgres::error::SqlState::QUERY_CANCELED) {
            Self("database check timed out")
        } else {
            Self("migration or installation check failed")
        }
    }
}

impl From<sqlx::Error> for Problem {
    fn from(_: sqlx::Error) -> Self {
        Self("installation check failed")
    }
}

/// Refuse a connection to another installation than `expected`, or to one whose schema is not
/// exactly the one this server brought about when it started.
pub(super) async fn check(db: &mut PgConnection, expected: &str) -> Result<(), Problem> {
    let found = sqlx::query!(
        r#"SELECT (SELECT id::text FROM installation) AS id,
            ARRAY(SELECT script FROM schema_migrations ORDER BY version) AS "scripts!""#
    )
    .fetch_one(db)
    .await?;
    if found.scripts != MIGRATIONS {
        Err(Problem("migration history mismatch"))
    } else if found.id.as_deref() != Some(expected) {
        Err(Problem("installation identity changed"))
    } else {
        Ok(())
    }
}

/// Check what was applied so far. Only with `apply` the rest follows, and otherwise its
/// absence is a problem.
pub(super) async fn migrate(txn: &Transaction<'_>, apply: bool) -> Result<(), Problem> {
    if apply {
        txn.batch_execute(
            "SELECT pg_advisory_xact_lock(hashtext('snowblocks.migrations'));
             CREATE TABLE IF NOT EXISTS schema_migrations (
                version integer PRIMARY KEY,
                script text NOT NULL
             )",
        )
        .await?;
    }
    let applied = txn
        .query(
            "SELECT version, script FROM schema_migrations ORDER BY version",
            &[],
        )
        .await?;
    if applied.len() > MIGRATIONS.len() {
        return Err(Problem("newer schema"));
    }
    for (index, script) in MIGRATIONS.iter().enumerate() {
        let version = i32::try_from(index + 1).map_err(|_| Problem("invalid migration version"))?;
        if let Some(row) = applied.get(index) {
            if row.try_get::<_, i32>(0)? != version || row.try_get::<_, &str>(1)? != *script {
                return Err(Problem("migration history mismatch"));
            }
            continue;
        }
        if !apply {
            return Err(Problem("incomplete migration history"));
        }
        txn.batch_execute(script).await?;
        txn.execute(
            "INSERT INTO schema_migrations VALUES ($1, $2)",
            &[&version, script],
        )
        .await?;
    }
    Ok(())
}
