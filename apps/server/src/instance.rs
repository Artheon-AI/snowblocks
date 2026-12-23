use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use tokio::sync::{Mutex, OwnedMappedMutexGuard, OwnedMutexGuard};
use tokio::time::timeout;
use tokio_postgres::{Client, Config, NoTls};

const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_installation.sql"),
    include_str!("../migrations/002_single_instance.sql"),
    include_str!("../migrations/003_accounts.sql"),
    include_str!("../migrations/004_claim.sql"),
    include_str!("../migrations/005_sessions.sql"),
    include_str!("../migrations/006_workspaces.sql"),
    include_str!("../migrations/007_session_expiry.sql"),
    include_str!("../migrations/008_client_grants.sql"),
    include_str!("../migrations/009_membership_lifetimes.sql"),
    include_str!("../migrations/010_blocks.sql"),
    include_str!("../migrations/011_block_edits.sql"),
    include_str!("../migrations/012_repeated_client_codes.sql"),
];

#[derive(Clone, Default)]
pub(crate) struct Database(Arc<OnceLock<Option<Pool>>>);

struct Pool {
    socket: PathBuf,
    id: String,
    attempts: Arc<crate::sessions::Attempts>,
    slots: [Arc<Mutex<Option<Client>>>; 8],
}

pub(crate) struct Instance {
    db: OwnedMappedMutexGuard<Option<Client>, Client>,
    pub(crate) attempts: Arc<crate::sessions::Attempts>,
    pub(crate) id: String,
}

impl Instance {
    pub(crate) fn db(&self) -> &Client {
        &self.db
    }
}

impl Database {
    pub(crate) fn start(socket: Option<PathBuf>) -> Self {
        let Some(socket) = socket else {
            return Self(Arc::new(OnceLock::from(None)));
        };
        let database = Self::default();
        let state = database.clone();
        tokio::spawn(async move {
            let pool = initialize(&socket).await.map(|(client, id)| {
                let mut first = Some(client);
                Pool {
                    socket,
                    id,
                    attempts: Arc::default(),
                    slots: std::array::from_fn(|_| Arc::new(Mutex::new(first.take()))),
                }
            });
            let _ = state.0.set(pool);
        });
        database
    }

    pub(crate) fn starting(&self) -> bool {
        self.0.get().is_none()
    }

    // One exclusive connection per operation. Fail fast at capacity instead
    // of queuing unbounded work behind a blocked statement.
    pub(crate) async fn acquire(&self) -> Option<Instance> {
        let pool = self.0.get()?.as_ref()?;
        let mut slot = pool
            .slots
            .iter()
            .find_map(|s| s.clone().try_lock_owned().ok())?;
        if slot.as_ref().is_none_or(Client::is_closed) {
            let (client, _) = checked_connect(&pool.socket, Some(&pool.id), 2).await?;
            *slot = Some(client);
        }
        let db = OwnedMutexGuard::try_map(slot, Option::as_mut).ok()?;
        Some(Instance {
            db,
            attempts: pool.attempts.clone(),
            id: pool.id.clone(),
        })
    }
}

pub(crate) async fn operator(socket: Option<&Path>) -> Option<Client> {
    Some(initialize(socket?).await?.0)
}

async fn initialize(socket: &Path) -> Option<(Client, String)> {
    if !socket.is_absolute() {
        tracing::error!("SNOWBLOCKS_DATABASE_SOCKET must be an absolute path.");
        return None;
    }
    checked_connect(socket, None, 15).await
}

async fn checked_connect(
    socket: &Path,
    expected: Option<&str>,
    seconds: u64,
) -> Option<(Client, String)> {
    let reason = match timeout(Duration::from_secs(seconds), connect(socket, expected)).await {
        Ok(Ok(connection)) => return Some(connection),
        Ok(Err(Problem(reason))) => reason,
        Err(_) => "database check timed out",
    };
    tracing::error!(
        reason,
        "PostgreSQL unavailable. Check the server and migration history."
    );
    None
}

// Only fixed operator messages may leave the database boundary.
struct Problem(&'static str);

impl From<tokio_postgres::Error> for Problem {
    fn from(error: tokio_postgres::Error) -> Self {
        if error.code() == Some(&tokio_postgres::error::SqlState::QUERY_CANCELED) {
            Self("database check timed out")
        } else {
            Self("migration or installation check failed")
        }
    }
}

async fn connect(socket: &Path, expected: Option<&str>) -> Result<(Client, String), Problem> {
    let (mut client, connection) = Config::new()
        .host_path(socket)
        .user("snowblocks")
        .dbname("snowblocks")
        .application_name("snowblocks-server")
        .options("-c statement_timeout=15000")
        .connect(NoTls)
        .await
        .map_err(|_| Problem("connection failed"))?;
    tokio::spawn(async move {
        if connection.await.is_err() {
            tracing::error!("Lost PostgreSQL connection. Will reconnect on the next request.");
        }
    });

    let txn = client.transaction().await?;
    if expected.is_none() {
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
        if expected.is_some() {
            return Err(Problem("incomplete migration history"));
        }
        txn.batch_execute(script).await?;
        txn.execute(
            "INSERT INTO schema_migrations VALUES ($1, $2)",
            &[&version, script],
        )
        .await?;
    }
    let id = txn
        .query_one("SELECT id::text FROM installation", &[])
        .await?
        .try_get(0)?;
    if expected.is_some_and(|pinned| pinned != id) {
        return Err(Problem("installation identity changed"));
    }
    txn.commit().await?;
    client.batch_execute("SET statement_timeout = '4s'").await?;
    Ok((client, id))
}
