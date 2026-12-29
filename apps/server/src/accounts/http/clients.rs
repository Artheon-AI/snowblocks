//! The desktop app and terminals over HTTP, which each get a session of their own.
use axum::Json;
use axum::extract::State;
use axum::response::IntoResponse;
use http::{HeaderMap, StatusCode, header};

use super::device;
use crate::accounts::clients::{
    self, ApproveClient, ClientAuthorization, ClientCode, ClientSession, ExchangeClientCode,
};
use crate::accounts::terminals::{
    self, AnswerTerminal, CollectTerminal, CollectedTerminal, OpenTerminal, StartTerminal,
    StartedTerminal, TerminalPreview,
};
use crate::origin::Site;
use crate::platform::{Database, Failure, request, session_token};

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
pub(super) async fn get_client_authorization(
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
pub(super) async fn approve_client(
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
pub(super) async fn exchange_client_code(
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
pub(super) async fn start_terminal_sign_in(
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
pub(super) async fn preview_terminal_sign_in(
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
pub(super) async fn answer_terminal_sign_in(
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
pub(super) async fn collect_terminal_session(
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
