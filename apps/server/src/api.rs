use crate::instance::Instance;
use axum::Json;
use axum::extract::State;
use axum::response::IntoResponse;
use http::header;
use serde::{Deserialize, Serialize};
use utoipa::{OpenApi, ToSchema};

/// Reachability status reported by the running Snowblocks server.
///
/// An `ok` response confirms only that this server process answered the HTTP request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Ok,
}

/// JSON payload returned by `GET /api/health`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct HealthResponse {
    pub status: HealthStatus,
}

#[utoipa::path(
    get,
    path = "/api/health",
    operation_id = "getHealth",
    tag = "system",
    responses(
        (status = 200, description = "The running Snowblocks server answered.", body = HealthResponse)
    )
)]
pub async fn get_health() -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(HealthResponse {
            status: HealthStatus::Ok,
        }),
    )
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Readiness {
    SetupRequired { instance_id: String },
    NeedsAttention,
}

#[utoipa::path(
    get,
    path = "/api/readiness",
    operation_id = "getReadiness",
    tag = "system",
    responses(
        (status = 200, description = "Installation is ready for first setup.", body = Readiness),
        (status = 503, description = "Setup is unavailable.", body = Readiness)
    )
)]
pub async fn get_readiness(State(instance): State<Option<Instance>>) -> impl IntoResponse {
    let identity = match instance {
        Some(instance) => instance.identity().await,
        None => None,
    };
    let (status, readiness) = match identity {
        Some(instance_id) => (
            http::StatusCode::OK,
            Readiness::SetupRequired { instance_id },
        ),
        None => (
            http::StatusCode::SERVICE_UNAVAILABLE,
            Readiness::NeedsAttention,
        ),
    };
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(readiness),
    )
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Snowblocks API",
        version = "0.1.0",
        description = "HTTP API exposed by the standalone Snowblocks server."
    ),
    paths(get_health, get_readiness),
    components(schemas(HealthResponse, HealthStatus, Readiness))
)]
struct ApiDoc;

/// Builds the deterministic `OpenAPI` document for the server's HTTP operations.
#[must_use]
pub fn openapi_document() -> utoipa::openapi::OpenApi {
    ApiDoc::openapi()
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
