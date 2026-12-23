//! The connections to PostgreSQL. SQLx has all of them but the one that migrates at startup,
//! which is closed again before anyone else comes.
use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use sqlx::postgres::{PgConnectOptions, PgPoolOptions, PgSslMode};
use sqlx::{ConnectOptions, PgPool};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::timeout;
use tokio_postgres::{Config, NoTls};

use super::failure::Failure;
use super::live::Live;
use super::migrate::{Problem, check, migrate};

/// How many operations go on at once, each with a connection of its own.
const CONNECTIONS: u8 = 8;
/// How long an operation waits for one of them. Many people can come at the same moment,
/// as after a restart, and each is done in milliseconds. Shorter than a client waits.
const PATIENCE: Duration = Duration::from_secs(2);

/// How many writers of one workspace hold a connection: one that works, and one that is next.
/// The others wait before they take one, so that a workspace with a frozen write leaves the
/// rest to everyone else.
const WRITERS: usize = 2;
/// How long a writer waits in that line. Longer than PostgreSQL lets a frozen write live.
const LINE_PATIENCE: Duration = Duration::from_secs(4);
/// Workspaces share this many lines, which costs nothing but a short wait now and then.
const LINES: usize = 64;

#[derive(Clone, Default)]
pub(crate) struct Database {
    pool: Arc<OnceLock<Option<Pool>>>,
    pub(crate) live: Arc<Live>,
}

struct Pool {
    id: String,
    checked: PgPool,
    lines: [Arc<Semaphore>; LINES],
}

impl Pool {
    async fn open(socket: &Path) -> Option<Self> {
        let id = initialize(socket).await?;
        Some(Self {
            checked: checked_pool(socket, &id, CONNECTIONS),
            lines: std::array::from_fn(|_| Arc::new(Semaphore::new(WRITERS))),
            id,
        })
    }
}

impl Database {
    /// `chores` is what the features do in the background once the database is ready.
    pub(crate) fn start<F>(
        socket: Option<PathBuf>,
        chores: impl FnOnce(Self) -> F + Send + 'static,
    ) -> Self
    where
        F: Future<Output = ()> + Send,
    {
        let Some(socket) = socket else {
            return Self {
                pool: Arc::new(OnceLock::from(None)),
                ..Self::default()
            };
        };
        let database = Self::default();
        let state = database.clone();
        tokio::spawn(async move {
            let pool = Pool::open(&socket).await;
            // A listener keeps its connection for good, so it has one that nobody else counts on.
            let announcements = pool.as_ref().map(|pool| checked_pool(&socket, &pool.id, 1));
            let _ = state.pool.set(pool);
            if let Some(announcements) = announcements {
                tokio::join!(state.live.listen(announcements), chores(state.clone()));
            }
        });
        database
    }

    pub(crate) fn starting(&self) -> bool {
        self.pool.get().is_none()
    }

    /// The ID of this installation, once the database is ready.
    pub(crate) fn id(&self) -> Option<&str> {
        Some(&self.ready().ok()?.id)
    }

    /// For a read. A write takes a turn, see `turn.rs`.
    pub(crate) fn pool(&self) -> Result<&PgPool, Failure> {
        Ok(&self.ready()?.checked)
    }

    fn ready(&self) -> Result<&Pool, Failure> {
        let pool = self.pool.get().ok_or(Failure::Unavailable)?;
        pool.as_ref().ok_or(Failure::Unavailable)
    }

    /// Which line the writers of a workspace wait in.
    pub(crate) fn line_of(workspace: &str) -> usize {
        let hash = BuildHasherDefault::<DefaultHasher>::default().hash_one(workspace);
        usize::try_from(hash % LINES as u64).unwrap_or_default()
    }

    /// Wait to be one of the few writers of a workspace that may hold a connection.
    pub(super) async fn line(&self, workspace: &str) -> Result<OwnedSemaphorePermit, Failure> {
        let line = self.ready()?.lines[Self::line_of(workspace)].clone();
        timeout(LINE_PATIENCE, line.acquire_owned())
            .await
            .ok()
            .and_then(Result::ok)
            .ok_or(Failure::Unavailable)
    }
}

/// For a command on the host. It listens to nothing and does no chores.
pub(crate) async fn operator(socket: Option<&Path>) -> Option<Database> {
    let pool = Pool::open(socket?).await?;
    Some(Database {
        pool: Arc::new(OnceLock::from(Some(pool))),
        ..Database::default()
    })
}

/// Bring the schema up to date and say which installation this is.
async fn initialize(socket: &Path) -> Option<String> {
    if !socket.is_absolute() {
        tracing::error!("SNOWBLOCKS_DATABASE_SOCKET must be an absolute path.");
        return None;
    }
    let reason = match timeout(Duration::from_secs(15), prepare(socket)).await {
        Ok(Ok(id)) => return Some(id),
        Ok(Err(Problem(reason))) => reason,
        Err(_) => "database check timed out",
    };
    tracing::error!(reason, "Cannot use the PostgreSQL database.");
    None
}

/// Connections that SQLx makes when they are needed, each checked like the first.
fn checked_pool(socket: &Path, id: &str, connections: u8) -> PgPool {
    let options = PgConnectOptions::new_without_pgpass()
        .socket(socket)
        .port(5432)
        .username("snowblocks")
        .database("snowblocks")
        .application_name("snowblocks-server")
        // Whatever PGSSLMODE says. The socket is private.
        .ssl_mode(PgSslMode::Disable)
        .options([
            ("statement_timeout", "4s"),
            // A write that froze between two statements lets the next one through.
            ("idle_in_transaction_session_timeout", "2s"),
            // A turn relies on it, and an operator can set another default.
            ("default_transaction_isolation", "read committed"),
        ])
        // Only fixed messages leave this boundary, and never a statement.
        .disable_statement_logging();
    let id: Arc<str> = id.into();
    PgPoolOptions::new()
        .max_connections(connections.into())
        .acquire_timeout(PATIENCE)
        .idle_timeout(None)
        .max_lifetime(None)
        .after_connect(move |db, _| {
            let id = id.clone();
            Box::pin(async move {
                check(db, &id)
                    .await
                    .map_err(|problem| sqlx::Error::Configuration(problem.into()))
            })
        })
        .connect_lazy_with(options)
}

fn connection(socket: &Path) -> Config {
    let mut config = Config::new();
    config
        .host_path(socket)
        .user("snowblocks")
        .dbname("snowblocks")
        .application_name("snowblocks-server")
        .options("-c statement_timeout=15000 -c default_transaction_isolation=read\\ committed");
    config
}

async fn prepare(socket: &Path) -> Result<String, Problem> {
    let (mut client, connection) = connection(socket)
        .connect(NoTls)
        .await
        .map_err(|_| Problem("connection failed"))?;
    tokio::spawn(async move {
        if connection.await.is_err() {
            tracing::error!("Lost the PostgreSQL connection that migrates.");
        }
    });

    let txn = client.transaction().await?;
    migrate(&txn, true).await?;
    let id = txn
        .query_one("SELECT id::text FROM installation", &[])
        .await?
        .try_get(0)?;
    txn.commit().await?;
    Ok(id)
}
