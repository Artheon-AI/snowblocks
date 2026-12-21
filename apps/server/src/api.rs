use crate::accounts::{self, Claim, ClaimError, Readiness};
use crate::instance::Instance;
use axum::Json;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use http::{HeaderMap, StatusCode, header};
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

fn session_name(instance: &Instance) -> String {
    format!("__Host-snowblocks-{}", instance.id)
}

fn session_token<'a>(instance: &Instance, headers: &'a HeaderMap) -> Option<&'a str> {
    let name = session_name(instance);
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find_map(|(key, value)| (key == name).then_some(value))
}

#[utoipa::path(
    get,
    path = "/api/readiness",
    operation_id = "getReadiness",
    tag = "system",
    responses(
        (status = 200, description = "Installation and current setup session.", body = Readiness),
        (status = 503, description = "Setup is unavailable.", body = Readiness)
    )
)]
pub async fn get_readiness(
    State(instance): State<Option<Instance>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let result = match instance {
        Some(instance) => tokio::time::timeout(
            std::time::Duration::from_secs(2),
            accounts::readiness(&instance, session_token(&instance, &headers)),
        )
        .await
        .ok()
        .and_then(Result::ok),
        None => None,
    };
    let status = if result.is_some() {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(result.unwrap_or(Readiness::NeedsAttention)),
    )
}

impl IntoResponse for ClaimError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCode => StatusCode::FORBIDDEN,
            Self::Claimed => StatusCode::CONFLICT,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            _ => StatusCode::UNPROCESSABLE_ENTITY,
        };
        (status, Json(self)).into_response()
    }
}

fn local_request(headers: &HeaderMap) -> bool {
    let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    snowblocks_local::is_local_authority("http", host)
        && headers
            .get(header::ORIGIN)
            .is_none_or(|origin| *origin == format!("http://{host}"))
        && headers
            .get("sec-fetch-site")
            .is_none_or(|site| site == "same-origin")
}

async fn submit(
    instance: Option<Instance>,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<Response, ClaimError> {
    if !local_request(headers) {
        return Err(ClaimError::InvalidCode);
    }
    if headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_none_or(|v| v.split(';').next() != Some("application/json"))
    {
        return Err(ClaimError::InvalidRequest);
    }
    let instance = instance.ok_or(ClaimError::Unavailable)?;
    let input = serde_json::from_slice(body).map_err(|_| ClaimError::InvalidRequest)?;
    let token = accounts::claim(&instance, input).await?;
    let cookie = format!(
        "{}={token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000",
        session_name(&instance)
    );
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response())
}

#[utoipa::path(
    post,
    path = "/api/claim",
    operation_id = "claimInstance",
    tag = "accounts",
    request_body = Claim,
    responses(
        (status = 204, description = "Administrator created and browser session issued."),
        (status = 400, description = "Invalid request.", body = ClaimError),
        (status = 403, description = "Invalid or expired setup code.", body = ClaimError),
        (status = 409, description = "Instance already claimed.", body = ClaimError),
        (status = 422, description = "Check the account fields.", body = ClaimError),
        (status = 503, description = "Setup unavailable.", body = ClaimError)
    )
)]
pub async fn claim_instance(
    State(instance): State<Option<Instance>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        submit(instance, &headers, &body).await,
    )
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Snowblocks API",
        version = "0.1.0",
        description = "HTTP API exposed by the standalone Snowblocks server."
    ),
    paths(get_health, get_readiness, claim_instance),
    components(schemas(HealthResponse, HealthStatus, Readiness, Claim, ClaimError))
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
