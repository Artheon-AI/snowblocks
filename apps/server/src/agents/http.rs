//! How a program reaches the OAuth server, and the page where someone allows it.
//!
//! The first part follows RFC 6749, 7591, 8414 and 9728, which decide its names and its refusals.
//! So it is not in the description of our own API.
use std::collections::HashMap;

use axum::body::Bytes;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use http::{HeaderMap, StatusCode, Uri, header};
use serde_json::{Value, json};
use url::form_urlencoded;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::access::{self, Exchange, Issued, SECONDS};
use super::connected::{self, Agent, DisconnectAgent};
use super::registrations::{self, Registration};
use super::requests::{
    self, AgentPreview, AnswerAgent, AnsweredAgent, OpenAgent, is_here, resource,
};
use crate::origin::Site;
use crate::platform::{AccountContext, Database, Failure, json_request, request, session_token};

const NO_STORE: [(header::HeaderName, &str); 1] = [(header::CACHE_CONTROL, "no-store")];

/// These say where to go. Anyone may ask, before they have anything.
pub(crate) fn open_routes() -> Router<Database> {
    Router::new()
        // Programs look for the first, and some only for the second.
        .route("/.well-known/oauth-protected-resource/mcp", get(protected))
        .route("/.well-known/oauth-protected-resource", get(protected))
        .route("/.well-known/oauth-authorization-server", get(server))
        // A browser comes here from anywhere, because a program opened it.
        .route("/oauth/authorize", get(authorize))
}

/// What a program sends itself. No page of another site may.
pub(crate) fn protocol_routes() -> Router<Database> {
    Router::new()
        .route("/oauth/register", post(register))
        .route("/oauth/token", post(token))
}

/// The page in the browser. It lets someone in, so it is behind the same guards as a sign-in.
pub(crate) fn credential_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(preview_agent))
        .routes(routes!(answer_agent))
}

/// What someone does about the agents that they already have. They need no browser for it.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(list_agents))
        .routes(routes!(disconnect_agent))
}

/// Where the first document is, which says how to get access.
pub(super) fn challenge(site: &Site, ended: bool) -> String {
    let at = site.origin();
    let why = if ended {
        "error=\"invalid_token\", "
    } else {
        ""
    };
    format!("Bearer {why}resource_metadata=\"{at}/.well-known/oauth-protected-resource/mcp\"")
}

/// What needs an access here, and who gives it out (RFC 9728).
async fn protected(Extension(site): Extension<Site>) -> impl IntoResponse {
    (
        NO_STORE,
        Json(json!({
            "resource": resource(&site),
            "authorization_servers": [site.origin()],
            "bearer_methods_supported": ["header"],
            "resource_name": "Snowblocks",
        })),
    )
}

/// How to get one (RFC 8414). Everything is at the address that was asked, because each address
/// of an instance is one of its own.
async fn server(Extension(site): Extension<Site>) -> impl IntoResponse {
    let at = site.origin();
    (
        NO_STORE,
        Json(json!({
            "issuer": at,
            "authorization_endpoint": format!("{at}/oauth/authorize"),
            "token_endpoint": format!("{at}/oauth/token"),
            "registration_endpoint": format!("{at}/oauth/register"),
            "response_types_supported": ["code"],
            "response_modes_supported": ["query"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "token_endpoint_auth_methods_supported": ["none"],
            "code_challenge_methods_supported": ["S256"],
            "authorization_response_iss_parameter_supported": true,
        })),
    )
}

/// Why a program gets nothing, in the words of the standards. Programs act on `error`, and the
/// description is for whoever looks into their log.
#[derive(Debug)]
pub(super) enum Refusal {
    InvalidRequest,
    InvalidRedirect,
    /// It is not registered here, or was not for a long time. It can register again.
    UnknownClient,
    InvalidGrant,
    /// It means another address than the one it asked.
    InvalidTarget,
    UnsupportedGrant,
    /// It can try again.
    Later(Failure),
}

impl From<Failure> for Refusal {
    fn from(failure: Failure) -> Self {
        Self::Later(failure)
    }
}

impl From<sqlx::Error> for Refusal {
    fn from(error: sqlx::Error) -> Self {
        Self::Later(error.into())
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let (status, error, about) = match self {
            Self::InvalidRequest => (
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Something is missing, twice there or not in the right form.",
            ),
            Self::InvalidRedirect => (
                StatusCode::BAD_REQUEST,
                "invalid_redirect_uri",
                "Each redirect URI has to use https, or http on localhost, 127.0.0.1 or [::1].",
            ),
            Self::UnknownClient => (
                StatusCode::UNAUTHORIZED,
                "invalid_client",
                "This client is not registered at this address. Register it again.",
            ),
            Self::InvalidGrant => (
                StatusCode::BAD_REQUEST,
                "invalid_grant",
                "It was used before, it ended, or it is for another client. Ask for access again.",
            ),
            Self::InvalidTarget => (
                StatusCode::BAD_REQUEST,
                "invalid_target",
                "The resource is not the one at this address.",
            ),
            Self::UnsupportedGrant => (
                StatusCode::BAD_REQUEST,
                "unsupported_grant_type",
                "Use authorization_code or refresh_token.",
            ),
            Self::Later(failure) => {
                let status = failure.into_response().status();
                let body = json!({
                    "error": "temporarily_unavailable",
                    "error_description": "Try again in a minute.",
                });
                let retry = [(header::RETRY_AFTER, "60")];
                return (status, NO_STORE, retry, Json(body)).into_response();
            }
        };
        let body = json!({ "error": error, "error_description": about });
        (status, NO_STORE, Json(body)).into_response()
    }
}

/// Every field of a query or a form. Nothing if one is there twice, which RFC 6749 forbids,
/// because two readers can then understand it differently.
fn fields(raw: &[u8]) -> Option<HashMap<String, String>> {
    let mut fields = HashMap::new();
    for (name, value) in form_urlencoded::parse(raw).into_owned() {
        if fields.insert(name, value).is_some() {
            return None;
        }
    }
    Some(fields)
}

async fn register(
    State(database): State<Database>,
    Extension(site): Extension<Site>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, Refusal> {
    let input: Registration = json_request(&headers)
        .then(|| serde_json::from_slice(&body).ok())
        .flatten()
        .ok_or(Refusal::InvalidRequest)?;
    let made = registrations::register(&database, input, site.origin()).await?;
    let body = json!({
        "client_id": made.id.to_string(),
        "client_id_issued_at": made.at,
        "client_name": made.name,
        "redirect_uris": made.redirects,
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    });
    Ok((StatusCode::CREATED, NO_STORE, Json(body)).into_response())
}

/// Send someone's browser to our page. It goes there also with a request that nobody can allow,
/// and never back to an address in it.
async fn authorize(
    State(database): State<Database>,
    Extension(site): Extension<Site>,
    uri: Uri,
) -> Response {
    let asked = fields(uri.query().unwrap_or_default().as_bytes());
    let link = match asked {
        Some(asked) => requests::ask(&database, &site, &asked).await,
        None => Ok(None),
    };
    match link {
        Ok(link) => {
            let link = link.unwrap_or_else(|| "invalid".to_owned());
            let page = format!("{}/agent/{link}", site.web);
            (StatusCode::SEE_OTHER, NO_STORE, [(header::LOCATION, page)]).into_response()
        }
        Err(failure) => {
            let text = "Snowblocks cannot take this request now. Wait a minute and load this page \
                        again.\n";
            (failure.into_response().status(), NO_STORE, text).into_response()
        }
    }
}

async fn token(
    State(database): State<Database>,
    Extension(site): Extension<Site>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, Refusal> {
    let form = headers
        .get(header::CONTENT_TYPE)
        .and_then(|kind| kind.to_str().ok()?.split(';').next())
        .is_some_and(|kind| kind.eq_ignore_ascii_case("application/x-www-form-urlencoded"));
    let given = form
        .then(|| fields(&body))
        .flatten()
        .ok_or(Refusal::InvalidRequest)?;
    let get = |name: &str| given.get(name).map(String::as_str);
    let need = |name: &str| get(name).ok_or(Refusal::InvalidRequest);
    if !is_here(given.get("resource"), &site) {
        return Err(Refusal::InvalidTarget);
    }
    let Issued { access, renewal } = match need("grant_type")? {
        "authorization_code" => {
            let input = Exchange {
                client: need("client_id")?,
                code: need("code")?,
                verifier: need("code_verifier")?,
                redirect: need("redirect_uri")?,
            };
            access::exchange(&database, input, site.origin()).await?
        }
        "refresh_token" => {
            let (client, renewal) = (need("client_id")?, need("refresh_token")?);
            access::renew(&database, client, renewal, site.origin()).await?
        }
        _ => return Err(Refusal::UnsupportedGrant),
    };
    let body: Value = json!({
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": SECONDS,
        "refresh_token": renewal,
    });
    Ok((NO_STORE, Json(body)).into_response())
}

/// Shows which agent asks to work as the person, and where its access goes. Changes nothing.
#[utoipa::path(
    post,
    path = "/api/agent-access/preview",
    operation_id = "previewAgent",
    tag = "clients",
    request_body = OpenAgent,
    responses(
        (status = 200, body = AgentPreview),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn preview_agent(
    State(database): State<Database>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        requests::preview(&database, &input, token).await.map(Json)
    }
    .await;
    (NO_STORE, result)
}

/// Lets an agent work as the person, or refuses it.
#[utoipa::path(
    post,
    path = "/api/agent-access/answer",
    operation_id = "answerAgent",
    tag = "clients",
    request_body = AnswerAgent,
    responses(
        (status = 200, description = "Allowed or refused, now or by the same answer before.", body = AnsweredAgent),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only a browser session may allow an agent.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn answer_agent(
    State(database): State<Database>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        requests::answer(&database, input, token).await.map(Json)
    }
    .await;
    (NO_STORE, result)
}

/// Lists the agents that work for the person.
#[utoipa::path(
    post,
    path = "/api/agents",
    operation_id = "listAgents",
    tag = "clients",
    request_body = AccountContext,
    responses(
        (status = 200, body = [Agent]),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_agents(
    State(database): State<Database>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        connected::list(&database, &input, token).await.map(Json)
    }
    .await;
    (NO_STORE, result)
}

/// Disconnects one of the person's agents. It can do nothing from then on.
#[utoipa::path(
    post,
    path = "/api/agents/disconnect",
    operation_id = "disconnectAgent",
    tag = "clients",
    request_body = DisconnectAgent,
    responses(
        (status = 204, description = "None of the person's agents has this ID any more."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn disconnect_agent(
    State(database): State<Database>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        connected::disconnect(&database, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    (NO_STORE, result)
}

#[cfg(test)]
mod tests {
    use super::fields;

    #[test]
    fn a_field_that_is_there_twice_is_understood_by_nobody() {
        let read = fields(b"state=a+b&code=%31").unwrap();
        assert_eq!((&*read["state"], &*read["code"]), ("a b", "1"));
        assert!(fields(b"redirect_uri=a&state=x&redirect_uri=b").is_none());
    }
}
