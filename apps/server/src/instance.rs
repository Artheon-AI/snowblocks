use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use anyhow::{Result, ensure};
use tokio::time::timeout;
use tokio_postgres::{Client, Config, NoTls};

const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_installation.sql"),
    include_str!("../migrations/002_single_instance.sql"),
    include_str!("../migrations/003_accounts.sql"),
    include_str!("../migrations/004_claim.sql"),
    include_str!("../migrations/005_sessions.sql"),
    include_str!("../migrations/006_workspaces.sql"),
];

#[derive(Clone, Default)]
pub(crate) struct Database(Arc<OnceLock<Option<Instance>>>);

impl Database {
    pub(crate) fn start(socket: Option<std::path::PathBuf>) -> Self {
        let database = Self::default();
        let state = database.clone();
        tokio::spawn(async move {
            let _ = state.0.set(Instance::open(socket.as_deref()).await);
        });
        database
    }
    pub(crate) fn starting(&self) -> bool {
        self.0.get().is_none()
    }
    pub(crate) fn acquire(&self) -> Option<Instance> {
        self.0.get()?.clone()
    }
}

#[derive(Clone)]
pub(crate) struct Instance {
    db: Arc<Client>,
    pub(crate) attempts: Arc<crate::sessions::Attempts>,
    pub(crate) id: String,
}

impl Instance {
    pub(crate) async fn open(socket: Option<&Path>) -> Option<Self> {
        let socket = socket.filter(|path| path.is_absolute())?;
        if let Ok(Ok(instance)) = timeout(Duration::from_secs(15), Self::connect(socket)).await {
            Some(instance)
        } else {
            tracing::error!(
                "Database startup failed. Check PostgreSQL and the migration history, then restart the server."
            );
            None
        }
    }

    async fn connect(socket: &Path) -> Result<Self> {
        let (mut client, connection) = Config::new()
            .host_path(socket)
            .user("snowblocks")
            .dbname("snowblocks")
            .application_name("snowblocks-server")
            .connect(NoTls)
            .await?;
        tokio::spawn(async move {
            if connection.await.is_err() {
                tracing::error!("Lost PostgreSQL connection. Restart the server after recovery.");
            }
        });

        let txn = client.transaction().await?;
        txn.batch_execute(
            "SELECT pg_advisory_xact_lock(hashtext('snowblocks.migrations'));
             CREATE TABLE IF NOT EXISTS schema_migrations (
                version integer PRIMARY KEY,
                script text NOT NULL
             )",
        )
        .await?;
        let applied = txn
            .query(
                "SELECT version, script FROM schema_migrations ORDER BY version",
                &[],
            )
            .await?;
        ensure!(applied.len() <= MIGRATIONS.len(), "newer database");
        for (index, script) in MIGRATIONS.iter().enumerate() {
            let version = i32::try_from(index + 1)?;
            if let Some(row) = applied.get(index) {
                ensure!(
                    row.try_get::<_, i32>(0)? == version && row.try_get::<_, &str>(1)? == *script,
                    "migration history mismatch"
                );
                continue;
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
        txn.commit().await?;
        Ok(Self {
            db: Arc::new(client),
            attempts: Arc::default(),
            id,
        })
    }

    pub(crate) fn into_client(self) -> Result<Client> {
        Arc::try_unwrap(self.db)
            .map_err(|_| anyhow::anyhow!("Expected a private database connection"))
    }

    pub(crate) fn db(&self) -> &Client {
        &self.db
    }
}
