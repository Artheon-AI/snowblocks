//! Puts the routes of every feature behind the guards they need, and describes them all.
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use axum::extract::{DefaultBodyLimit, MatchedPath, Request};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Router};
use http::{Method, header};
use snowblocks_actions::{Operation, operations};
use tower::ServiceBuilder;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::Instrument;
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;

use crate::accounts::{self, ClaimError};
use crate::bank::Bank;
use crate::config::ServerConfig;
use crate::door::{self, Door};
use crate::native_blocks::crm;
use crate::origin::{self, Origins};
use crate::platform::{Database, Failure};
use crate::versions::{self, Versions};
use crate::{address, agents, blocks, health, pictures, records, uploads, web, workspaces};

async fn trace_request(request: Request, next: Next) -> Response {
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(MatchedPath::as_str);
    let span = tracing::info_span!("request", id, method = %request.method(), route);
    let limit = patience(route);
    let work = next.run(request).instrument(span.clone());
    let mut response = match limit {
        None => work.await,
        Some(seconds) => tokio::time::timeout(std::time::Duration::from_secs(seconds), work)
            .await
            .unwrap_or_else(|_| {
                tracing::error!(parent: &span, "Request timed out");
                ([(header::CACHE_CONTROL, "no-store")], Failure::Unavailable).into_response()
            }),
    };
    response.headers_mut().insert("x-request-id", id.into());
    let status = response.status();
    if status.is_server_error() {
        tracing::error!(parent: &span, %status, "Request failed");
    } else {
        tracing::debug!(parent: &span, %status, "Request completed");
    }
    response
}

/// How many seconds a request may take. One that ends early changes nothing, so whoever repeats it
/// starts again. What removes or brings back much at once has 30 seconds of its own in the database.
fn patience(route: Option<&str>) -> Option<u64> {
    if route.is_some_and(uploads::transfers) {
        return None;
    }
    let removes = |route: &str| {
        let much = [
            "/records/erase",
            "/records/options/change",
            "/records/undo",
            "/delete",
        ];
        much.iter()
            .any(|end| route.strip_prefix("/api/workspaces/{workspace_id}") == Some(end))
    };
    if route.is_some_and(|route| pictures::brings_a_file(route) || removes(route)) {
        Some(60)
    } else {
        Some(12)
    }
}

#[derive(OpenApi)]
#[openapi(info(
    title = "Snowblocks API",
    version = "0.1.0",
    description = "HTTP API exposed by the standalone Snowblocks server."
))]
struct ApiDoc;

/// Every operation. The guards are added here, so that no feature can forget them.
fn api() -> OpenApiRouter<Database> {
    let claim = accounts::claim_routes()
        .route_layer(middleware::from_fn(|request, next| {
            origin::no_native_credential(ClaimError::InvalidCode, request, next)
        }))
        .route_layer(middleware::from_fn(|request, next| {
            origin::same_origin(ClaimError::InvalidCode, request, next)
        }));
    let private = accounts::credential_routes()
        .merge(agents::credential_routes())
        .merge(workspaces::credential_routes())
        // Applies only to the routes above.
        .route_layer(middleware::from_fn(|request, next| {
            origin::no_native_credential(Failure::Forbidden, request, next)
        }))
        .merge(
            accounts::password_routes()
                .merge(workspaces::owner_routes())
                .merge(records::person_routes())
                .route_layer(middleware::from_fn(origin::no_agent)),
        )
        .merge(accounts::routes())
        .merge(agents::routes())
        .merge(address::routes())
        .merge(versions::routes())
        .merge(workspaces::routes())
        .merge(blocks::routes())
        .merge(pictures::routes())
        .merge(uploads::routes())
        .merge(records::routes())
        .merge(crm::routes())
        // For the routes of records, and for whoever waits for changes to them.
        .layer(Extension(crm::KINDS))
        .route_layer(middleware::from_fn(|request, next| {
            origin::same_origin(Failure::InvalidRequest, request, next)
        }));
    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .merge(health::routes())
        .merge(accounts::open_routes())
        .merge(address::open_routes())
        .merge(claim)
        .merge(private)
}

/// Everything that is behind every guard, and what it can do. The steps of an agent go in here.
pub(crate) fn inside(
    config: &ServerConfig,
    origins: Origins,
    versions: Versions,
    instance: Database,
) -> (Router, Arc<[Operation]>) {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(config.allowed_origins.clone()))
        .allow_methods([Method::GET, Method::OPTIONS])
        .allow_headers([header::ACCEPT, header::CONTENT_TYPE]);

    let door = Door::new(config.update.clone());
    let middleware = ServiceBuilder::new()
        .layer(middleware::from_fn(trace_request))
        .layer(middleware::from_fn_with_state(origins, origin::known_host))
        .layer(cors)
        .layer(Extension(door.clone()))
        .layer(Extension(versions))
        .layer(Extension(uploads::Store::new(config.files.clone())))
        .layer(Extension(Bank::new(config)))
        .layer(middleware::from_fn_with_state(door, door::keep_out));

    let (router, document) = api().split_for_parts();
    let programs = agents::protocol_routes().route_layer(middleware::from_fn(not_another_page));
    let transfers = uploads::pass_routes()
        .layer(Extension(crm::KINDS))
        .route_layer(middleware::from_fn(not_another_page));
    let router = router
        .merge(agents::open_routes())
        .merge(programs)
        .merge(transfers);
    let router = match &config.web_dir {
        Some(dir) => router.merge(web::client(dir)),
        None => router,
    };
    let router = router
        .layer(DefaultBodyLimit::max(8192))
        .with_state(instance)
        .layer(middleware);
    (router, described(&document))
}

/// Builds the Axum router with structured request tracing and explicit origin policy.
pub(crate) fn router(
    config: &ServerConfig,
    origins: Origins,
    versions: Versions,
    instance: Database,
) -> Router {
    let (inside, operations) = inside(config, origins.clone(), versions, instance.clone());
    let door = Door::new(config.update.clone());
    // An agent works inside, on the same routes with the same guards as everyone else.
    agents::mcp(instance.clone(), inside.clone(), operations)
        .route_layer(middleware::from_fn(not_another_page))
        // It looks up who an agent is before it takes a step inside.
        .route_layer(middleware::from_fn_with_state(door, door::keep_out))
        .layer(middleware::from_fn_with_state(origins, origin::known_host))
        .layer(middleware::from_fn(trace_request))
        .merge(inside)
        .layer(middleware::from_fn_with_state(
            instance,
            origin::from_outside,
        ))
}

/// Programs send no page they came from. A browser does, and then it has to be ours.
async fn not_another_page(request: Request, next: Next) -> Response {
    origin::same_origin(Failure::Forbidden, request, next).await
}

/// What an action needs to know about the operations it runs.
fn described(document: &utoipa::openapi::OpenApi) -> Arc<[Operation]> {
    #[expect(clippy::expect_used, reason = "our own description is always JSON")]
    let document = serde_json::to_value(document).expect("The description of the API is no JSON");
    operations(&document).into()
}

/// Builds the deterministic `OpenAPI` document for the server's HTTP operations.
#[must_use]
pub fn openapi_document() -> utoipa::openapi::OpenApi {
    api().into_openapi()
}

/// Renders the server's `OpenAPI` document as pretty-printed JSON with a trailing newline.
///
/// # Errors
///
/// Returns [`serde_json::Error`] if serialization fails.
pub fn openapi_json() -> Result<String, serde_json::Error> {
    let mut json = serde_json::to_string_pretty(&openapi_document())?;
    json.push('\n');
    Ok(json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_removes_much_gets_its_time() {
        let paths = openapi_document().paths.paths;
        let mut long: Vec<_> = paths
            .keys()
            .filter(|path| patience(Some(path)) == Some(60))
            .collect();
        long.sort();
        assert_eq!(
            long,
            [
                "/api/account/photo",
                "/api/workspaces/{workspace_id}/delete",
                "/api/workspaces/{workspace_id}/picture",
                "/api/workspaces/{workspace_id}/records/erase",
                "/api/workspaces/{workspace_id}/records/options/change",
                "/api/workspaces/{workspace_id}/records/undo",
            ]
        );
        assert_eq!(patience(None), Some(12));
        let transfers = paths.keys().filter(|path| patience(Some(path)).is_none());
        assert_eq!(transfers.count(), 2);
    }
}
