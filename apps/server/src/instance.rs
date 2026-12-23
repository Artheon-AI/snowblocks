use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use tokio::sync::{Mutex, OwnedMappedMutexGuard, OwnedMutexGuard, OwnedSemaphorePermit, Semaphore};
use tokio::time::timeout;
use tokio_postgres::{Client, Config, NoTls};

use crate::deliveries::Outbox;
use crate::live::Live;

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
    include_str!("../migrations/013_live_changes.sql"),
    include_str!("../migrations/014_live_roles.sql"),
    include_str!("../migrations/015_layouts.sql"),
    include_str!("../migrations/016_histories.sql"),
    include_str!("../migrations/017_told_changes.sql"),
    include_str!("../migrations/018_invitations.sql"),
    include_str!("../migrations/019_invitation_emails.sql"),
    include_str!("../migrations/020_what_a_link_still_opens.sql"),
    include_str!("../migrations/021_handing_over.sql"),
];

/// How many operations use the database at once, each with a connection of its own.
const CONNECTIONS: usize = 8;
/// How long an operation waits for one of them. Many people can come at the same moment,
/// as after a restart, and each is done in milliseconds. Shorter than a client waits.
const PATIENCE: Duration = Duration::from_secs(2);

#[derive(Clone, Default)]
pub(crate) struct Database {
    pool: Arc<OnceLock<Option<Pool>>>,
    pub(crate) live: Arc<Live>,
    pub(crate) outbox: Arc<Outbox>,
}

struct Pool {
    socket: PathBuf,
    id: String,
    attempts: Arc<crate::sessions::Attempts>,
    guests: Arc<crate::sessions::Attempts>,
    slots: [Arc<Mutex<Option<Client>>>; CONNECTIONS],
    /// One for each slot, handed out in the order in which they were asked for.
    turns: Arc<Semaphore>,
}

pub(crate) struct Instance {
    db: OwnedMappedMutexGuard<Option<Client>, Client>,
    pub(crate) attempts: Arc<crate::sessions::Attempts>,
    /// What people tried who have no account yet. Apart from `attempts`, so that it
    /// slows nobody down who signs in.
    pub(crate) guests: Arc<crate::sessions::Attempts>,
    pub(crate) id: String,
    pub(crate) outbox: Arc<Outbox>,
    /// Dropped after the slot, so whoever has the next turn finds that one free.
    _turn: OwnedSemaphorePermit,
}

impl Instance {
    pub(crate) fn db(&self) -> &Client {
        &self.db
    }
}

impl Database {
    pub(crate) fn start(socket: Option<PathBuf>, outbox: Outbox) -> Self {
        let outbox = Arc::new(outbox);
        let Some(socket) = socket else {
            return Self {
                pool: Arc::new(OnceLock::from(None)),
                outbox,
                ..Self::default()
            };
        };
        let database = Self {
            outbox,
            ..Self::default()
        };
        let state = database.clone();
        tokio::spawn(async move {
            let pool = initialize(&socket).await.map(|(client, id)| {
                let mut first = Some(client);
                Pool {
                    socket: socket.clone(),
                    id,
                    attempts: Arc::default(),
                    guests: Arc::default(),
                    slots: std::array::from_fn(|_| Arc::new(Mutex::new(first.take()))),
                    turns: Arc::new(Semaphore::new(CONNECTIONS)),
                }
            });
            let ready = pool.is_some();
            let _ = state.pool.set(pool);
            if ready {
                state.live.listen(socket).await;
            }
        });
        database
    }

    pub(crate) fn starting(&self) -> bool {
        self.pool.get().is_none()
    }

    // One exclusive connection per operation. A crowd waits for its turn, but not
    // behind blocked statements: who gets none in time is told so and can come back.
    pub(crate) async fn acquire(&self) -> Option<Instance> {
        let pool = self.pool.get()?.as_ref()?;
        let turn = timeout(PATIENCE, pool.turns.clone().acquire_owned())
            .await
            .ok()?
            .ok()?;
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
            guests: pool.guests.clone(),
            id: pool.id.clone(),
            outbox: self.outbox.clone(),
            _turn: turn,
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

pub(crate) fn connection(socket: &Path) -> Config {
    let mut config = Config::new();
    config
        .host_path(socket)
        .user("snowblocks")
        .dbname("snowblocks")
        .application_name("snowblocks-server")
        .options("-c statement_timeout=15000");
    config
}

async fn connect(socket: &Path, expected: Option<&str>) -> Result<(Client, String), Problem> {
    let (mut client, connection) = connection(socket)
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
