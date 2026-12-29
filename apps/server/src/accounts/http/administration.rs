//! What an instance administrator does with the accounts of the instance over HTTP.
use axum::Json;
use axum::extract::State;
use axum::response::IntoResponse;
use http::{HeaderMap, StatusCode, header};

use crate::accounts::administrators::{ChangeAdministrator, set_administrator};
use crate::accounts::passwords::{self, Accounts, CancelReset, MadeReset, MakeReset};
use crate::origin::Site;
use crate::platform::{AccountContext, Database, Failure, request, session_token};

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
pub(super) async fn list_accounts(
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
pub(super) async fn make_reset_link(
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
pub(super) async fn cancel_reset_link(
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
pub(super) async fn make_administrator(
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
pub(super) async fn remove_administrator(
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
