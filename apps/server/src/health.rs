use anyhow::{Context, Result, ensure};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::header;
use serde::{Deserialize, Serialize};
use snowblocks_local::levels::{API_LEVEL, OLDEST_CLIENT};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use crate::config::ServerConfig;
use crate::origin::Site;
use crate::platform::Database;

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new().routes(routes!(get_health))
}

/// Reachability status reported by the running Snowblocks server.
///
/// An `ok` response confirms only that this server process answered the HTTP request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Ok,
}

/// JSON payload returned by `GET /api/health`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct HealthResponse {
    pub status: HealthStatus,
    /// What this server can do, as a whole number. It names no version of the product.
    pub api_level: u32,
    /// Clients below this level have to be updated before they can go on here.
    pub oldest_client_level: u32,
    /// Names the source code of the server, for developers. It is missing on an instance with a
    /// public address, where it would tell strangers which version runs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schema(value_type = String, required = false)]
    pub code: Option<String>,
}

/// Tells whether the server answers.
#[utoipa::path(
    get,
    path = "/api/health",
    operation_id = "getHealth",
    tag = "system",
    responses(
        (status = 200, description = "The running Snowblocks server answered.", body = HealthResponse)
    )
)]
async fn get_health(Extension(site): Extension<Site>) -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(HealthResponse {
            status: HealthStatus::Ok,
            api_level: API_LEVEL,
            oldest_client_level: OLDEST_CLIENT,
            code: (!site.has_public_address()).then(|| crate::CODE.to_owned()),
        }),
    )
}

/// Ask the server that runs beside this program with the same settings whether it is ready. The
/// image has no other program that could.
///
/// # Errors
/// Fails if it does not answer, or with what it says while it is not ready.
pub async fn ready(config: &ServerConfig) -> Result<()> {
    let addr = config.beside();
    let mut server = TcpStream::connect(addr)
        .await
        .context("Snowblocks does not answer")?;
    let request =
        format!("GET /api/readiness HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
    server.write_all(request.as_bytes()).await?;
    let mut answer = String::new();
    server.read_to_string(&mut answer).await?;
    let body = answer.split_once("\r\n\r\n").map_or("", |(_, body)| body);
    ensure!(
        answer.starts_with("HTTP/1.1 200 "),
        "Snowblocks is not ready: {body}"
    );
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(body)
        && let Ok(problem) = serde_json::from_value::<crate::FileProblem>(value["files"].clone())
    {
        tracing::warn!(
            "{}",
            problem.instructions(config.runs_in == crate::config::RunsIn::Compose)
        );
    }
    Ok(())
}
