//! Setup, sign-in, sessions, the desktop app, terminals and passwords over HTTP.
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::administrators::{ChangeAdministrator, set_administrator};
use super::clients::{
    self, ApproveClient, ClientAuthorization, ClientCode, ClientSession, ExchangeClientCode,
};
use super::names::{self, ChangeName};
use super::passwords::{
    self, AccountDetails, Accounts, CancelReset, ChangeEmail, ChangePassword, MadeReset, MakeReset,
    OpenReset, ResetPassword, ResetPreview,
};
use super::sessions::{self, Revoke, Session, SignIn};
use super::setup::{self, Claim, ClaimError, Readiness, Underneath};
use super::terminals::{
    self, AnswerTerminal, CollectTerminal, CollectedTerminal, OpenTerminal, StartTerminal,
    StartedTerminal, TerminalPreview,
};
use crate::door::Door;
use crate::origin::Site;
use crate::platform::{
    AccountContext, Database, Failure, json_request, request, session_name, session_token,
};

/// Anyone may ask these, also from another origin that is allowed to.
pub(crate) fn open_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(get_readiness))
        .routes(routes!(get_client_authorization))
}

/// Its refusals are of its own kind.
pub(crate) fn claim_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new().routes(routes!(claim_instance))
}

/// These issue a session or a code for one, or let someone in who has none.
pub(crate) fn credential_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(sign_in))
        .routes(routes!(approve_client))
        .routes(routes!(exchange_client_code))
        .routes(routes!(start_terminal_sign_in))
        .routes(routes!(preview_terminal_sign_in))
        .routes(routes!(answer_terminal_sign_in))
        .routes(routes!(collect_terminal_session))
        .routes(routes!(preview_reset))
        .routes(routes!(reset_password))
}

/// These decide with which password someone signs in, also someone else.
pub(crate) fn password_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(change_password))
        .routes(routes!(make_reset_link))
}

/// What someone does with their own account, and an instance administrator with others.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(list_sessions))
        .routes(routes!(revoke_session))
        .routes(routes!(get_account))
        .routes(routes!(change_email))
        .routes(routes!(change_name))
        .routes(routes!(list_accounts))
        .routes(routes!(cancel_reset_link))
        .routes(routes!(make_administrator))
        .routes(routes!(remove_administrator))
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
    Ok(issued(instance, &token))
}

pub(crate) fn issued(instance: &str, token: &str) -> Response {
    // Keep an expired proof for one extra day to explain why access ended.
    let cookie = format!(
        "{}={token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2678400",
        session_name(instance)
    );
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
    headers: HeaderMap,
) -> impl IntoResponse {
    let token = database.id().and_then(|id| session_token(id, &headers));
    let asked = setup::readiness(&database, token);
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
        Ok::<_, Failure>(issued(instance, &token))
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
            let cookie = format!(
                "{}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
                session_name(instance)
            );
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

/// Shows where someone approves the sign-in of a desktop app.
#[utoipa::path(
    get,
    path = "/api/client-authorization",
    operation_id = "getClientAuthorization",
    tag = "clients",
    responses(
        (status = 200, body = ClientAuthorization),
        (status = 503, body = Failure)
    )
)]
async fn get_client_authorization(
    State(database): State<Database>,
    axum::Extension(site): axum::Extension<Site>,
) -> impl IntoResponse {
    let result = async {
        // Nobody can sign in while the database does not answer, so say so before they try.
        drop(database.pool()?.acquire().await?);
        Ok::<_, Failure>(Json(ClientAuthorization {
            instance_id: database.id().ok_or(Failure::Unavailable)?.to_owned(),
            authorize_url: format!("{}/authorize", site.web),
        }))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lets a desktop app sign in as the person.
#[utoipa::path(
    post,
    path = "/api/client-authorization/approve",
    operation_id = "approveClient",
    tag = "clients",
    request_body = ApproveClient,
    responses(
        (status = 200, body = ClientCode),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only a browser session may approve a client.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn approve_client(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        clients::approve(&database, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Browsers always identify themselves like this. Keep the credential out of pages.
fn not_from_a_page(headers: &HeaderMap) -> Result<(), Failure> {
    if headers.contains_key(header::ORIGIN) || headers.contains_key("sec-fetch-site") {
        Err(Failure::InvalidRequest)
    } else {
        Ok(())
    }
}

/// Gives a desktop app its own session for the code of an approval.
#[utoipa::path(
    post,
    path = "/api/client-authorization/exchange",
    operation_id = "exchangeClientCode",
    tag = "clients",
    request_body = ExchangeClientCode,
    responses(
        (status = 200, description = "Session for the native client that started the request.", body = ClientSession),
        (status = 400, body = Failure),
        (status = 403, description = "The code is spent or was not issued to this client. Repeating a proven code also ends its session.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn exchange_client_code(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        not_from_a_page(&headers)?;
        let (_, input) = request(database.id(), &headers, &body)?;
        clients::exchange(&database, input, &device(&headers))
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Asks for a sign-in of a terminal, which shows the link and the code to a person.
#[utoipa::path(
    post,
    path = "/api/terminal-sign-in/start",
    operation_id = "startTerminalSignIn",
    tag = "clients",
    request_body = StartTerminal,
    responses(
        (status = 200, description = "Nobody is signed in by this. Someone has to allow it in a browser.", body = StartedTerminal),
        (status = 400, body = Failure),
        (status = 403, description = "Another instance, or a request with a session.", body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn start_terminal_sign_in(
    State(database): State<Database>,
    axum::Extension(site): axum::Extension<Site>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        not_from_a_page(&headers)?;
        let (_, input) = request(database.id(), &headers, &body)?;
        terminals::start(&database, input, &site.web)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Shows which terminal asks to sign in as the person. Changes nothing.
#[utoipa::path(
    post,
    path = "/api/terminal-sign-in/preview",
    operation_id = "previewTerminalSignIn",
    tag = "clients",
    request_body = OpenTerminal,
    responses(
        (status = 200, body = TerminalPreview),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn preview_terminal_sign_in(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        terminals::preview(&database, &input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lets a terminal sign in as the person, or refuses it.
#[utoipa::path(
    post,
    path = "/api/terminal-sign-in/answer",
    operation_id = "answerTerminalSignIn",
    tag = "clients",
    request_body = AnswerTerminal,
    responses(
        (status = 204, description = "Allowed or refused, now or by the same answer before."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only a browser session may allow a terminal.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn answer_terminal_sign_in(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        terminals::answer(&database, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Gives a terminal its own session for its secret, once someone allowed it.
#[utoipa::path(
    post,
    path = "/api/terminal-sign-in/collect",
    operation_id = "collectTerminalSession",
    tag = "clients",
    request_body = CollectTerminal,
    responses(
        (status = 200, body = CollectedTerminal),
        (status = 400, body = Failure),
        (status = 403, description = "Another instance, or a request with a session.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, description = "It gives no session. Collecting a second time also ends the first one.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn collect_terminal_session(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        not_from_a_page(&headers)?;
        let (_, input) = request(database.id(), &headers, &body)?;
        terminals::collect(&database, input).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Shows the person's email address and the recent changes to their account.
#[utoipa::path(
    post,
    path = "/api/account",
    operation_id = "getAccount",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = AccountDetails),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn get_account(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input: AccountContext = input;
        passwords::details(&database, &input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes the person's password and signs them out everywhere else.
#[utoipa::path(
    post,
    path = "/api/account/password",
    operation_id = "changePassword",
    tag = "accounts",
    request_body = ChangePassword,
    responses(
        (status = 204, description = "Changed. Every other session of the account ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, body = Failure),
        (status = 422, description = "The current password is wrong, or the new one is not allowed.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_password(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::change(&database, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes the email address the person signs in with.
#[utoipa::path(
    post,
    path = "/api/account/email",
    operation_id = "changeEmail",
    tag = "accounts",
    request_body = ChangeEmail,
    responses(
        (status = 204, description = "The new address signs in, and the one before does not."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, description = "Another account has this address, or the one to replace is not in place any more.", body = Failure),
        (status = 422, description = "The password is wrong, or this is no address.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_email(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::change_email(&database, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes what the person is called, for everyone who sees them.
#[utoipa::path(
    post,
    path = "/api/account/name",
    operation_id = "changeName",
    tag = "accounts",
    request_body = ChangeName,
    responses(
        (status = 204, description = "Everyone sees the new name. The username is as before."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, description = "The name to replace is not in place any more.", body = Failure),
        (status = 422, description = "It is empty, longer than 100 characters, or has characters that a name cannot have.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_name(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        names::change_name(&database, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists every account of the instance, for an instance administrator.
#[utoipa::path(
    post,
    path = "/api/accounts",
    operation_id = "listAccounts",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = Accounts),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_accounts(
    State(database): State<Database>,
    axum::Extension(site): axum::Extension<Site>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input: AccountContext = input;
        let address = format!("{}/reset", site.shared);
        passwords::list(&database, &input, token, address)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Makes a link that sets a new password for someone, for an instance administrator.
#[utoipa::path(
    post,
    path = "/api/accounts/reset",
    operation_id = "makeResetLink",
    tag = "accounts",
    request_body = MakeReset,
    responses(
        (status = 200, description = "The link works, and earlier ones do not.", body = MadeReset),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator, and not for themselves.", body = Failure),
        (status = 409, body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn make_reset_link(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::make_link(&database, input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Stops the link that an instance administrator made for someone's new password.
#[utoipa::path(
    post,
    path = "/api/accounts/reset/cancel",
    operation_id = "cancelResetLink",
    tag = "accounts",
    request_body = CancelReset,
    responses(
        (status = 204, description = "No link that an administrator made works."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn cancel_reset_link(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::cancel_link(&database, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Makes someone an instance administrator, who then has the same powers as the others.
#[utoipa::path(
    post,
    path = "/api/accounts/administrators",
    operation_id = "makeAdministrator",
    tag = "accounts",
    request_body = ChangeAdministrator,
    responses(
        (status = 204, description = "They are an administrator, now or since before. It gives access to no workspace."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn make_administrator(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        set_administrator(&database, input, token, true).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Ends that someone administers the instance, also the person who asks.
#[utoipa::path(
    post,
    path = "/api/accounts/administrators/remove",
    operation_id = "removeAdministrator",
    tag = "accounts",
    request_body = ChangeAdministrator,
    responses(
        (status = 204, description = "They are no administrator, now or since before, and links that they made do not work."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "The last administrator stays, or the password of whoever asks changed.", body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn remove_administrator(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        set_administrator(&database, input, token, false).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Shows whose password a link sets and until when it works.
#[utoipa::path(
    post,
    path = "/api/password/link",
    operation_id = "previewReset",
    tag = "accounts",
    request_body = OpenReset,
    responses(
        (status = 200, body = ResetPreview),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn preview_reset(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (_, input) = request(database.id(), &headers, &body)?;
        passwords::preview(&database, &input).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Sets a new password with a link and signs that person out everywhere.
#[utoipa::path(
    post,
    path = "/api/password/reset",
    operation_id = "resetPassword",
    tag = "accounts",
    request_body = ResetPassword,
    responses(
        (status = 204, description = "Set. Every session of the account ended, and none began."),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn reset_password(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (_, input) = request(database.id(), &headers, &body)?;
        passwords::reset(&database, input).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
