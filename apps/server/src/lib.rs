mod accounts;
mod api;
mod blocks;
mod clients;
mod config;
mod deliveries;
mod hashing;
mod instance;
mod invitations;
mod layouts;
mod limits;
mod live;
mod mail;
mod members;
mod message;
mod origin;
mod ownership;
mod passwords;
mod sessions;
mod web;
mod workspaces;

use std::future::Future;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use axum::Router;
use axum::extract::{MatchedPath, Request};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use http::{Method, header};
use thiserror::Error;
use tokio::net::TcpListener;
use tower::ServiceBuilder;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::Instrument;

use crate::origin::Origins;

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
    live: Arc<live::Live>,
    deliveries: tokio::task::JoinHandle<()>,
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
            .await?;
        // Ends soon by itself. An email that is on its way is then saved for what it is.
        let _ = self.deliveries.await;
        Ok(())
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

/// Who belongs to a workspace, who is invited and who answers for it.
fn team() -> Router<instance::Database> {
    Router::new()
        .route(
            "/api/workspaces/{workspace_id}/members",
            post(api::list_members),
        )
        .route(
            "/api/workspaces/{workspace_id}/members/role",
            post(api::change_member_role),
        )
        .route(
            "/api/workspaces/{workspace_id}/members/remove",
            post(api::remove_member),
        )
        .route(
            "/api/workspaces/{workspace_id}/transfer",
            post(api::transfer_ownership),
        )
        .route(
            "/api/workspaces/{workspace_id}/leave",
            post(api::leave_workspace),
        )
        .route(
            "/api/workspaces/{workspace_id}/delete",
            post(api::delete_workspace),
        )
        .route(
            "/api/workspaces/{workspace_id}/invitations",
            post(api::list_invitations),
        )
        .route(
            "/api/workspaces/{workspace_id}/invitations/create",
            post(api::create_invitation),
        )
        .route(
            "/api/workspaces/{workspace_id}/invitations/replace",
            post(api::replace_invitation),
        )
        .route(
            "/api/workspaces/{workspace_id}/invitations/revoke",
            post(api::revoke_invitation),
        )
        .route(
            "/api/workspaces/{workspace_id}/invitations/resend",
            post(api::resend_invitation),
        )
}

/// What someone does with their own account, and an instance administrator with others.
fn account() -> Router<instance::Database> {
    Router::new()
        .route("/api/account", post(api::get_account))
        .route("/api/account/password", post(api::change_password))
        .route("/api/account/email", post(api::set_email))
        .route("/api/account/email/confirm", post(api::confirm_email))
        .route("/api/accounts", post(api::list_accounts))
        .route("/api/accounts/reset", post(api::make_reset_link))
        .route("/api/accounts/reset/cancel", post(api::cancel_reset_link))
}

/// Builds the Axum router with structured request tracing and explicit origin policy.
fn router(config: &ServerConfig, instance: instance::Database) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(config.allowed_origins.clone()))
        .allow_methods([Method::GET, Method::OPTIONS])
        .allow_headers([header::ACCEPT, header::CONTENT_TYPE]);

    let middleware = ServiceBuilder::new()
        .layer(middleware::from_fn(trace_request))
        .layer(middleware::from_fn_with_state(
            Origins::new(config),
            origin::known_host,
        ))
        .layer(cors);

    let claim = Router::new()
        .route("/api/claim", post(api::claim_instance))
        .route_layer(middleware::from_fn(|request, next| {
            origin::no_native_credential(accounts::ClaimError::InvalidCode, request, next)
        }))
        .route_layer(middleware::from_fn(|request, next| {
            origin::same_origin(accounts::ClaimError::InvalidCode, request, next)
        }));
    let private = Router::new()
        .route("/api/sign-in", post(api::sign_in))
        .route(
            "/api/client-authorization/approve",
            post(api::approve_client),
        )
        .route(
            "/api/client-authorization/exchange",
            post(api::exchange_client_code),
        )
        .route("/api/invitations/join", post(api::join_with_invitation))
        .route("/api/password/forgot", post(api::forgot_password))
        .route("/api/password/link", post(api::preview_reset))
        .route("/api/password/reset", post(api::reset_password))
        // Applies to the routes above, which issue a session or a code for one, or let someone
        // in who has none.
        .route_layer(middleware::from_fn(|request, next| {
            origin::no_native_credential(sessions::Failure::Forbidden, request, next)
        }))
        .route("/api/invitations/preview", post(api::preview_invitation))
        .route("/api/invitations/accept", post(api::accept_invitation))
        .route("/api/sessions", post(api::list_sessions))
        .route("/api/sessions/revoke", post(api::revoke_session))
        .route("/api/workspaces", post(api::list_workspaces))
        .route("/api/workspaces/create", post(api::create_workspace))
        .route(
            "/api/workspaces/{workspace_id}/open",
            post(api::open_workspace),
        )
        .route(
            "/api/workspaces/{workspace_id}/blocks",
            post(api::list_blocks),
        )
        .route(
            "/api/workspaces/{workspace_id}/blocks/changes",
            post(api::follow_blocks),
        )
        .route(
            "/api/workspaces/{workspace_id}/blocks/add",
            post(api::add_block),
        )
        .route(
            "/api/workspaces/{workspace_id}/blocks/edit",
            post(api::edit_block),
        )
        .route(
            "/api/workspaces/{workspace_id}/blocks/remove",
            post(api::remove_block),
        )
        .route(
            "/api/workspaces/{workspace_id}/layout",
            // The largest layout that `layouts.rs` accepts, with every ID and name in it.
            post(api::arrange_blocks).layer(axum::extract::DefaultBodyLimit::max(256 * 1024)),
        )
        .merge(team())
        .merge(account())
        .route_layer(middleware::from_fn(|request, next| {
            origin::same_origin(sessions::Failure::InvalidRequest, request, next)
        }));
    let router = Router::new()
        .route("/api/health", get(api::get_health))
        .route("/api/readiness", get(api::get_readiness))
        .route(
            "/api/client-authorization",
            get(api::get_client_authorization),
        )
        .merge(claim)
        .merge(private);
    let router = match &config.web_dir {
        Some(dir) => router.merge(web::client(dir)),
        None => router,
    };
    router
        .layer(axum::extract::DefaultBodyLimit::max(8192))
        .with_state(instance)
        .layer(middleware)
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

    let site = match (&config.public_origin, &config.web_dir) {
        (Some(public), _) => public.as_str().to_owned(),
        (None, Some(_)) => format!("http://{local_addr}"),
        (None, None) => config.web_origin.clone(),
    };
    let outbox = deliveries::Outbox {
        setting: config.mail.clone(),
        site,
    };
    let database = instance::Database::start(config.database_socket.clone(), outbox);
    Ok(BoundServer {
        listener,
        local_addr,
        live: database.live.clone(),
        deliveries: tokio::spawn(deliveries::run(database.clone())),
        router: router(config, database),
    })
}
