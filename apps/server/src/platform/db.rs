//! The connections to PostgreSQL. The one that migrates at startup is closed again before
//! anyone else comes.
use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use sqlx::migrate::Migrator;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions, PgSslMode};
use sqlx::{ConnectOptions, Connection, PgPool};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::{sleep, timeout};

use super::failure::Failure;
use super::live::Live;
use super::migrate::{
    INTERRUPTED, MIGRATOR, Problem, TIMED_OUT, UNREACHABLE, check, inspect, installation, migrate,
    reorder,
};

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

/// How long PostgreSQL has at the start to say what it holds.
const ANSWER: Duration = Duration::from_secs(15);
/// How long the migrations may take together. Later ones can go through a large table.
const MIGRATING: Duration = Duration::from_secs(600);
/// How long the server waits before it tries the database again. PostgreSQL is often only a
/// moment later, as after a restart of the machine.
const PAUSE: Duration = Duration::from_millis(500);

/// Where the database is, and what it should look like.
#[derive(Clone)]
pub(crate) struct Place {
    pub(crate) socket: PathBuf,
    pub(crate) name: &'static str,
    pub(crate) migrations: &'static Migrator,
}

impl From<&Path> for Place {
    fn from(socket: &Path) -> Self {
        Self {
            socket: socket.to_owned(),
            name: "snowblocks",
            migrations: &MIGRATOR,
        }
    }
}

#[derive(Clone, Default)]
pub(crate) struct Database {
    pool: Arc<OnceLock<Option<Pool>>>,
    pub(crate) live: Arc<Live>,
}

/// Whether the last connection led to a database that cannot be used, such as another
/// installation. One that is only away changes nothing here.
type Refused = Arc<AtomicBool>;

struct Pool {
    id: String,
    refused: Refused,
    checked: PgPool,
    lines: [Arc<Semaphore>; LINES],
}

impl Pool {
    async fn open(place: &Place) -> Result<Self, Problem> {
        let id = initialize(place).await?;
        let refused = Refused::default();
        Ok(Self {
            checked: checked_pool(place, &id, &refused, CONNECTIONS),
            refused,
            lines: std::array::from_fn(|_| Arc::new(Semaphore::new(WRITERS))),
            id,
        })
    }

    /// The same, for as long as it takes. Nothing only for a reason that no waiting ends.
    async fn wait_for(place: &Place) -> Option<Self> {
        let mut said = None;
        loop {
            match Self::open(place).await {
                Ok(pool) => return Some(pool),
                Err(problem) if problem.passes() => {
                    if said.as_ref() != Some(&problem) {
                        let Problem(reason) = problem;
                        tracing::warn!(reason, "Waiting for the PostgreSQL database.");
                        said = Some(problem);
                    }
                    sleep(PAUSE).await;
                }
                Err(problem) => {
                    report(problem);
                    return None;
                }
            }
        }
    }
}

impl Database {
    /// `first` is what the features read before anyone hears that the database is ready, and
    /// `chores` is what they do in the background from then on.
    pub(crate) fn start<R, F>(
        socket: Option<PathBuf>,
        first: impl FnOnce(PgPool) -> R + Send + 'static,
        chores: impl FnOnce(Self) -> F + Send + 'static,
    ) -> Self
    where
        R: Future<Output = ()> + Send,
        F: Future<Output = ()> + Send,
    {
        let Some(socket) = socket else {
            report(Problem(
                "SNOWBLOCKS_DATABASE_SOCKET is not set. Set it to the folder of the socket of \
                 PostgreSQL, then restart Snowblocks",
            ));
            return Self {
                pool: Arc::new(OnceLock::from(None)),
                ..Self::default()
            };
        };
        let database = Self::default();
        let state = database.clone();
        tokio::spawn(async move {
            let place = Place::from(&*socket);
            let pool = Pool::wait_for(&place).await;
            // A listener keeps its connection for good, so it has one that nobody else counts on.
            let announcements = pool
                .as_ref()
                .map(|pool| checked_pool(&place, &pool.id, &pool.refused, 1));
            if let Some(pool) = &pool {
                first(pool.checked.clone()).await;
            }
            let _ = state.pool.set(pool);
            if let Some(announcements) = announcements {
                tokio::join!(state.live.listen(announcements), chores(state.clone()));
            }
        });
        database
    }

    #[cfg(test)]
    pub(crate) fn starting(&self) -> bool {
        self.pool.get().is_none()
    }

    /// Whether a database that does not answer now is only waited for. Otherwise someone has to
    /// do something about it.
    pub(crate) fn waits(&self) -> bool {
        self.pool.get().is_none_or(|pool| {
            pool.as_ref()
                .is_some_and(|pool| !pool.refused.load(Ordering::Relaxed))
        })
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
        let place = timeout(LINE_PATIENCE, line.acquire_owned()).await;
        #[cfg(test)]
        if place.is_err() {
            super::failure::explain(&"Too many writers waited in line");
        }
        place.ok().and_then(Result::ok).ok_or(Failure::Unavailable)
    }
}

/// For a command on the host. It listens to nothing and does no chores.
pub(crate) async fn operator(place: &Place) -> Result<Database, Problem> {
    let pool = Pool::open(place).await?;
    Ok(Database {
        pool: Arc::new(OnceLock::from(Some(pool))),
        ..Database::default()
    })
}

/// Only read which installation this is.
pub(crate) async fn installation_at(place: &Place) -> Result<String, Problem> {
    let read = async {
        let mut db = connection(place).connect().await.map_err(|_| UNREACHABLE)?;
        installation(&mut db).await
    };
    timeout(ANSWER, read).await.map_err(|_| TIMED_OUT)?
}

pub(crate) fn report(Problem(reason): Problem) {
    tracing::error!(reason, "Cannot use the PostgreSQL database.");
}

/// Bring the schema and its indexes up to date and say which installation this is.
async fn initialize(place: &Place) -> Result<String, Problem> {
    if !place.socket.is_absolute() {
        return Err(Problem(
            "SNOWBLOCKS_DATABASE_SOCKET must be an absolute path",
        ));
    }
    let options = connection(place).options([
        ("statement_timeout", MIGRATING.as_millis().to_string()),
        // SQLx always asks for its table, and PostgreSQL would say each time that it is there.
        ("client_min_messages", "warning".to_owned()),
    ]);
    let ours = place.migrations;
    let connect = async {
        let mut db = options.connect().await.map_err(|_| UNREACHABLE)?;
        inspect(&mut db, ours).await?;
        Ok::<_, Problem>(db)
    };
    let mut db = timeout(ANSWER, connect).await.map_err(|_| TIMED_OUT)??;
    let id = timeout(MIGRATING, async {
        migrate(&mut db, ours).await?;
        reorder(&mut db).await?;
        installation(&mut db).await
    })
    .await
    .map_err(|_| INTERRUPTED)??;
    // Nothing depends on how it closes.
    let _ = db.close().await;
    Ok(id)
}

fn connection(place: &Place) -> PgConnectOptions {
    PgConnectOptions::new_without_pgpass()
        .socket(&place.socket)
        .port(5432)
        .username("snowblocks")
        .database(place.name)
        .application_name("snowblocks-server")
        // Whatever PGSSLMODE says. The socket is private.
        .ssl_mode(PgSslMode::Disable)
        // A turn relies on it, and an operator can set another default.
        .options([("default_transaction_isolation", "read committed")])
        // Only fixed messages leave this boundary, and never a statement.
        .disable_statement_logging()
}

/// Connections that SQLx makes when they are needed, each checked like the first.
fn checked_pool(place: &Place, id: &str, refused: &Refused, connections: u8) -> PgPool {
    let options = connection(place).options([
        ("statement_timeout", "4s"),
        // A write that froze between two statements lets the next one through.
        ("idle_in_transaction_session_timeout", "2s"),
        // PostgreSQL compiles a statement that looks expensive, each time anew. That took ten
        // times as long as a search through 100,000 contacts itself.
        ("jit", "off"),
        // More processes for one list take longer together, and everybody else waits for them.
        ("max_parallel_workers_per_gather", "0"),
    ]);
    let id: Arc<str> = id.into();
    let refused = refused.clone();
    let ours = place.migrations;
    PgPoolOptions::new()
        .max_connections(connections.into())
        .acquire_timeout(PATIENCE)
        .idle_timeout(None)
        .max_lifetime(None)
        .after_connect(move |db, _| {
            let (id, refused) = (id.clone(), refused.clone());
            Box::pin(async move {
                let checked = check(db, ours, &id).await;
                match &checked {
                    Err(problem) if problem.passes() => {}
                    checked => refused.store(checked.is_err(), Ordering::Relaxed),
                }
                checked.map_err(|problem| sqlx::Error::Configuration(problem.into()))
            })
        })
        .connect_lazy_with(options)
}
