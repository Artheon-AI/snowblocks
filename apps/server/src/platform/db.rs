use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use tokio::sync::{Mutex, OwnedMappedMutexGuard, OwnedMutexGuard, OwnedSemaphorePermit, Semaphore};
use tokio::time::timeout;
use tokio_postgres::{Client, Config, NoTls};

use super::live::Live;
use super::migrate::{Problem, migrate};

/// How many operations use the database at once, each with a connection of its own.
const CONNECTIONS: usize = 8;
/// How long an operation waits for one of them. Many people can come at the same moment,
/// as after a restart, and each is done in milliseconds. Shorter than a client waits.
const PATIENCE: Duration = Duration::from_secs(2);

#[derive(Clone, Default)]
pub(crate) struct Database {
    pool: Arc<OnceLock<Option<Pool>>>,
    pub(crate) live: Arc<Live>,
}

struct Pool {
    socket: PathBuf,
    id: String,
    slots: [Arc<Mutex<Option<Client>>>; CONNECTIONS],
    /// One for each slot, handed out in the order in which they were asked for.
    turns: Arc<Semaphore>,
}

pub(crate) struct Instance {
    db: OwnedMappedMutexGuard<Option<Client>, Client>,
    pub(crate) id: String,
    /// Dropped after the slot, so whoever has the next turn finds that one free.
    _turn: OwnedSemaphorePermit,
}

impl Instance {
    pub(crate) fn db(&self) -> &Client {
        &self.db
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
            let pool = initialize(&socket).await.map(|(client, id)| {
                let mut first = Some(client);
                Pool {
                    socket: socket.clone(),
                    id,
                    slots: std::array::from_fn(|_| Arc::new(Mutex::new(first.take()))),
                    turns: Arc::new(Semaphore::new(CONNECTIONS)),
                }
            });
            let ready = pool.is_some();
            let _ = state.pool.set(pool);
            if ready {
                tokio::join!(
                    state.live.listen(connection(&socket)),
                    chores(state.clone())
                );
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
            id: pool.id.clone(),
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
    tracing::error!(reason, "Cannot use the PostgreSQL database.");
    None
}

fn connection(socket: &Path) -> Config {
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
    migrate(&txn, expected.is_none()).await?;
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
