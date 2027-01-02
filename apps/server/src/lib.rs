mod accounts;
mod actions;
mod address;
mod agents;
mod bank;
mod blocks;
mod config;
#[cfg(test)]
mod database_tests;
mod door;
mod health;
mod native_blocks;
mod origin;
mod pictures;
mod platform;
mod records;
mod router;
mod uploads;
mod versions;
mod web;
mod workspaces;

use std::future::Future;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use thiserror::Error;
use tokio::net::TcpListener;

use crate::bank::Bank;
use crate::native_blocks::crm;
use crate::origin::Origins;
use crate::platform::{Database, Live};
use crate::versions::Versions;

/// Requests and answers of the API, for a client in this repository. Whoever builds a request from
/// these no longer compiles once the operation takes something else.
pub mod api {
    pub use crate::accounts::{
        ChangeAdministrator, ChangeName, Claim, Readiness, SignIn, Underneath,
    };
    pub use crate::agents::{AnswerAgent, AnsweredAgent};
    pub use crate::blocks::{
        AddBlock, ArrangeBlocks, Arrangement, Block, BlockChange, Effect, Folder, Glyph, Layout,
        LayoutEntry, Paint, Point, WorkspaceName,
    };
    pub use crate::pictures::{SetPhoto, SetWorkspacePicture};
    pub use crate::platform::{AccountContext, Role, WorkspaceContext};
    pub use crate::records::{EditField, SaveRecord, SaveRecords};
    pub use crate::workspaces::{
        AcceptInvitation, CreateInvitation, CreateWorkspace, EndWorkspace, JoinWithInvitation,
        Joined, TransferOwnership, Workspace,
    };
}

pub use crate::accounts::{
    Readiness, Underneath, administrators, installed, issue_setup_code, recover_admin, setup_link,
};
pub use crate::agents::tool_for;
pub use crate::config::{DEFAULT_WEB_PORT, ServerConfig};
pub use crate::health::{HealthResponse, HealthStatus, ready};
pub use crate::router::{openapi_document, openapi_json};
pub use crate::uploads::{FileProblem, go_on_without_files};
pub use snowblocks_local::{ConfigError, DEFAULT_HOST, DEFAULT_PORT};

/// Names the source code that this was built from, see `build.rs`.
pub const CODE: &str = env!("SNOWBLOCKS_CODE");

/// Errors returned when binding the server's TCP listener fails.
#[derive(Debug, Error)]
pub enum BindError {
    #[error(
        "address {addr} is already in use; stop the existing process or set SNOWBLOCKS_PORT to an alternate port"
    )]
    PortInUse {
        addr: SocketAddr,
        #[source]
        source: std::io::Error,
    },

    #[error(
        "SNOWBLOCKS_WEB_DIR has no web client; run just web-build and set it to that build, such as apps/web/dist"
    )]
    MissingClient,

    #[error("failed to bind loopback listener on {addr}: {source}")]
    Io {
        addr: SocketAddr,
        #[source]
        source: std::io::Error,
    },
}

/// A Snowblocks HTTP server bound to a concrete local socket address.
pub struct BoundServer {
    listener: TcpListener,
    local_addr: SocketAddr,
    router: Router,
    live: Arc<Live>,
}

impl BoundServer {
    #[must_use]
    pub const fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    #[must_use]
    pub fn base_url(&self) -> String {
        format!("http://{}", self.local_addr)
    }

    /// Serves incoming HTTP requests until `shutdown` resolves.
    ///
    /// # Errors
    ///
    /// Returns [`std::io::Error`] if the underlying listener fails while serving.
    pub async fn serve<F>(self, shutdown: F) -> Result<(), std::io::Error>
    where
        F: Future<Output = ()> + Send + 'static,
    {
        let live = self.live;
        let shutdown = async move {
            shutdown.await;
            live.stop();
        };
        axum::serve(self.listener, self.router)
            .with_graceful_shutdown(shutdown)
            .await
    }
}

/// Binds the standalone Snowblocks server to the configured loopback address.
///
/// # Errors
///
/// Returns [`BindError::PortInUse`] when the configured address is occupied,
/// [`BindError::MissingClient`] when the web client has not been built, or
/// [`BindError::Io`] for other listener bind failures.
pub async fn bind(config: &ServerConfig) -> Result<BoundServer, BindError> {
    let requested_addr = config.socket_addr();
    if let Some(dir) = &config.web_dir
        && !dir.join(web::INDEX).is_file()
    {
        return Err(BindError::MissingClient);
    }
    let listener =
        TcpListener::bind(requested_addr)
            .await
            .map_err(|source| match source.kind() {
                ErrorKind::AddrInUse => BindError::PortInUse {
                    addr: requested_addr,
                    source,
                },
                _ => BindError::Io {
                    addr: requested_addr,
                    source,
                },
            })?;

    let local_addr = listener.local_addr().map_err(|source| BindError::Io {
        addr: requested_addr,
        source,
    })?;

    // A server that includes the web client is where people open it.
    let web = config.web_dir.is_none().then(|| config.web_origin.clone());
    let origins = Origins::new(config.public_origin.clone(), web);
    let (known, followed) = (origins.clone(), origins.clone());
    let versions = Versions::new(config);
    let (looks, bank) = (versions.clone(), Bank::new(config));
    let store = uploads::Store::new(config.files.clone());
    let initial = store.clone();
    let compose = config.runs_in == config::RunsIn::Compose;
    let old_compose = compose && config.files.is_none();
    let database = Database::start(
        config.database_socket.clone(),
        move |pool| async move {
            if !old_compose {
                // A stalled mount must not stop sign-in or other work.
                let _ =
                    tokio::time::timeout(std::time::Duration::from_secs(3), initial.start(&pool))
                        .await;
            }
            // `follow` tries again.
            let _ = address::learn(&pool, &known).await;
        },
        move |database| async move {
            tokio::join!(
                accounts::tidy(database.clone()),
                uploads::tidy(database.clone(), store, compose),
                records::tidy(database.clone(), crm::KINDS),
                records::work_jobs(database.clone(), crm::KINDS),
                platform::count_again(database.clone()),
                address::follow(database.clone(), followed),
                versions::look_daily(database.clone(), looks),
                crm::make_tasks(database.clone()),
                crm::ask_daily(database, bank)
            );
        },
    );
    Ok(BoundServer {
        listener,
        local_addr,
        live: database.live.clone(),
        router: router::router(config, origins, versions, database),
    })
}
