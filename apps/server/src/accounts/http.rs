//! Setup, sign-in and sessions over HTTP, and who may ask for what about accounts. Everything
//! else that somebody can ask is in `http/`.
mod account;
mod administration;
mod clients;

use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::sessions::{self, Revoke, Session, SignIn};
use super::setup::{self, Claim, ClaimError, Readiness, Underneath};
use crate::door::Door;
use crate::platform::{
    AccountContext, Database, Failure, json_request, request, session_cookie, session_token,
};

/// Anyone may ask these, also from another origin that is allowed to.
pub(crate) fn open_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(get_readiness))
        .routes(routes!(clients::get_client_authorization))
}

/// Its refusals are of its own kind.
pub(crate) fn claim_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new().routes(routes!(claim_instance))
}

/// These issue a session or a code for one, or let someone in who has none.
pub(crate) fn credential_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(sign_in))
        .routes(routes!(clients::approve_client))
        .routes(routes!(clients::exchange_client_code))
        .routes(routes!(clients::start_terminal_sign_in))
        .routes(routes!(clients::preview_terminal_sign_in))
        .routes(routes!(clients::answer_terminal_sign_in))
        .routes(routes!(clients::collect_terminal_session))
        .routes(routes!(account::preview_reset))
        .routes(routes!(account::reset_password))
}

/// All that asks for the password again: with what someone signs in, and who administers the
/// instance.
pub(crate) fn password_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(account::change_password))
        .routes(routes!(administration::make_reset_link))
        .routes(routes!(account::change_email))
        .routes(routes!(administration::make_administrator))
        .routes(routes!(administration::remove_administrator))
}

/// What someone does with their own account, and an instance administrator with others.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(list_sessions))
        .routes(routes!(revoke_session))
        .routes(routes!(account::get_account))
        .routes(routes!(account::change_name))
        .routes(routes!(administration::list_accounts))
        .routes(routes!(administration::cancel_reset_link))
}

impl IntoResponse for ClaimError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCode => StatusCode::FORBIDDEN,
            Self::Claimed => StatusCode::CONFLICT,
            Self::Busy => StatusCode::TOO_MANY_REQUESTS,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            _ => StatusCode::UNPROCESSABLE_ENTITY,
        };
        (status, Json(self)).into_response()
    }
}

async fn submit(
    database: &Database,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<Response, ClaimError> {
    if !json_request(headers) {
        return Err(ClaimError::InvalidRequest);
    }
    let instance = database.id().ok_or(ClaimError::Unavailable)?;
    let input = serde_json::from_slice(body).map_err(|_| ClaimError::InvalidRequest)?;
    let token = setup::claim(database, input, &device(headers)).await?;
    Ok(issued(instance, headers, &token))
}

/// Keep an expired proof for one extra day to explain why access ended.
const KEPT: u32 = 31 * 24 * 60 * 60;

pub(crate) fn issued(instance: &str, headers: &HeaderMap, token: &str) -> Response {
    let cookie = session_cookie(instance, headers, token, KEPT);
    (StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response()
}

// Save a coarse label, never a raw user agent or network address.
pub(crate) fn device(headers: &HeaderMap) -> String {
    let agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    let browser = [
        ("Snowblocks/", "Snowblocks desktop"),
        ("Edg/", "Edge"),
        ("Firefox/", "Firefox"),
        ("FxiOS/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"),
        ("Safari/", "Safari"),
    ]
    .into_iter()
    .find_map(|(marker, label)| agent.contains(marker).then_some(label))
    .unwrap_or("Browser");
    for (marker, label) in [
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Macintosh", "Mac"),
        ("Linux", "Linux"),
    ] {
        if agent.contains(marker) {
            return format!("{browser} on {label}");
        }
    }
    browser.to_owned()
}

/// Shows which instance this is, whether it is set up and who is signed in.
#[utoipa::path(
    get,
    path = "/api/readiness",
    operation_id = "getReadiness",
    tag = "system",
    responses(
        (status = 200, description = "Installation and current setup session.", body = Readiness),
        (status = 503, description = "Not ready. `starting` waits for the database and goes on by itself. `updating` ends by itself too, with this version or another. `needs_attention` needs someone, and the log of the server says why.", body = Readiness)
    )
)]
async fn get_readiness(
    State(database): State<Database>,
    Extension(door): Extension<Door>,
    Extension(store): Extension<crate::uploads::Store>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let token = database.id().and_then(|id| session_token(id, &headers));
    let files = match database.id() {
        Some(id) => store.problem(id).await,
        None => None,
    };
    let asked = setup::readiness(&database, token, files);
    let result = tokio::time::timeout(std::time::Duration::from_secs(2), asked)
        .await
        .ok()
        .and_then(Result::ok);
    let (status, readiness) = match result {
        // The one who updates needs to know how it is, and nobody else can do anything yet.
        found if door.is_closed() => {
            let database = match found {
                Some(_) => Underneath::Ready,
                None if database.waits() => Underneath::Starting,
                None => Underneath::NeedsAttention,
            };
            let updating = Readiness::Updating { database };
            (StatusCode::SERVICE_UNAVAILABLE, updating)
        }
        Some(found) => (StatusCode::OK, found),
        None if database.waits() => (StatusCode::SERVICE_UNAVAILABLE, Readiness::Starting),
        None => (StatusCode::SERVICE_UNAVAILABLE, Readiness::NeedsAttention),
    };
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(readiness),
    )
}

/// Creates the first account, the instance administrator, with a setup code.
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
        (status = 429, description = "Others are waiting. Try again.", body = ClaimError),
        (status = 503, description = "Setup unavailable.", body = ClaimError)
    )
)]
async fn claim_instance(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        submit(&database, &headers, &body).await,
    )
}

/// Signs a person in with their username or email address and their password.
#[utoipa::path(
    post,
    path = "/api/sign-in",
    operation_id = "signIn",
    tag = "accounts",
    request_body = SignIn,
    responses(
        (status = 204, description = "Browser session issued."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 409, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn sign_in(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let current = session_token(instance, &headers);
        let device = device(&headers);
        let token = sessions::sign_in(&database, input, current, &device).await?;
        Ok::<_, Failure>(issued(instance, &headers, &token))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists where the person is signed in.
#[utoipa::path(
    post,
    path = "/api/sessions",
    operation_id = "listSessions",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = [Session]),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_sessions(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        sessions::list(&database, &input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Ends one of the person's sessions.
#[utoipa::path(
    post,
    path = "/api/sessions/revoke",
    operation_id = "revokeSession",
    tag = "accounts",
    request_body = Revoke,
    responses(
        (status = 204, description = "Session ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn revoke_session(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let mut response = StatusCode::NO_CONTENT.into_response();
        if sessions::revoke(&database, &input, token).await? {
            let cookie = session_cookie(instance, &headers, "", 0);
            response.headers_mut().insert(
                header::SET_COOKIE,
                cookie.parse().map_err(|_| Failure::Unavailable)?,
            );
        }
        Ok::<_, Failure>(response)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
