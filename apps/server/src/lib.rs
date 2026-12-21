mod accounts;
mod api;
mod clients;
mod config;
mod instance;
mod sessions;
mod workspaces;

use std::future::Future;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};

use axum::Router;
use axum::extract::{MatchedPath, Request};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use http::{Method, header};
use thiserror::Error;
use tokio::net::TcpListener;
use tower::ServiceBuilder;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::Instrument;

pub use crate::accounts::{Readiness, issue_setup_code, recover_admin};
pub use crate::api::{HealthResponse, HealthStatus, openapi_document, openapi_json};
pub use crate::config::{DEFAULT_WEB_PORT, ServerConfig};
pub use snowblocks_local::{ConfigError, DEFAULT_HOST, DEFAULT_PORT};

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
        axum::serve(self.listener, self.router)
            .with_graceful_shutdown(shutdown)
            .await
    }
}

async fn trace_request(request: Request, next: Next) -> Response {
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(MatchedPath::as_str);
    let span = tracing::info_span!("request", id, method = %request.method(), route);
    let mut response = tokio::time::timeout(
        std::time::Duration::from_secs(12),
        next.run(request).instrument(span.clone()),
    )
    .await
    .unwrap_or_else(|_| {
        tracing::error!(parent: &span, "Request timed out");
        (
            [(header::CACHE_CONTROL, "no-store")],
            sessions::Failure::Unavailable,
        )
            .into_response()
    });
    response.headers_mut().insert("x-request-id", id.into());
    let status = response.status();
    if status.is_server_error() {
        tracing::error!(parent: &span, %status, "Request failed");
    } else {
        tracing::debug!(parent: &span, %status, "Request completed");
    }
    response
}

/// Builds the Axum router with structured request tracing and explicit origin policy.
pub fn router(config: &ServerConfig) -> Router {
    let instance = instance::Database::start(config.database_socket.clone());
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(config.allowed_origins.clone()))
        .allow_methods([Method::GET, Method::OPTIONS])
        .allow_headers([header::ACCEPT, header::CONTENT_TYPE]);

    let middleware = ServiceBuilder::new()
        .layer(middleware::from_fn(trace_request))
        .layer(cors);

    Router::new()
        .route("/api/health", get(api::get_health))
        .route("/api/readiness", get(api::get_readiness))
        .route("/api/claim", axum::routing::post(api::claim_instance))
        .route("/api/sign-in", axum::routing::post(api::sign_in))
        .route("/api/sessions", axum::routing::post(api::list_sessions))
        .route(
            "/api/sessions/revoke",
            axum::routing::post(api::revoke_session),
        )
        .route("/api/workspaces", axum::routing::post(api::list_workspaces))
        .route(
            "/api/workspaces/create",
            axum::routing::post(api::create_workspace),
        )
        .route(
            "/api/workspaces/{workspace_id}/open",
            axum::routing::post(api::open_workspace),
        )
        .route(
            "/api/client-authorization",
            get(api::get_client_authorization),
        )
        .route(
            "/api/client-authorization/approve",
            axum::routing::post(api::approve_client),
        )
        .route(
            "/api/client-authorization/exchange",
            axum::routing::post(api::exchange_client_code),
        )
        .layer(axum::Extension(api::WebOrigin(config.web_origin.clone())))
        .layer(axum::extract::DefaultBodyLimit::max(8192))
        .with_state(instance)
        .layer(middleware)
}

/// Binds the standalone Snowblocks server to the configured loopback address.
///
/// # Errors
///
/// Returns [`BindError::PortInUse`] when the configured address is occupied, or
/// [`BindError::Io`] for other listener bind failures.
pub async fn bind(config: &ServerConfig) -> Result<BoundServer, BindError> {
    let requested_addr = config.socket_addr();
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

    Ok(BoundServer {
        listener,
        local_addr,
        router: router(config),
    })
}
