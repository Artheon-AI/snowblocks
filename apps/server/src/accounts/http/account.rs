//! What someone does with their own account over HTTP, also with a link that resets their password.
use axum::Json;
use axum::extract::State;
use axum::response::IntoResponse;
use http::{HeaderMap, StatusCode, header};

use crate::accounts::names::{self, ChangeName};
use crate::accounts::passwords::{
    self, AccountDetails, ChangeEmail, ChangePassword, OpenReset, ResetPassword, ResetPreview,
};
use crate::platform::{AccountContext, Database, Failure, request, session_token};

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
pub(super) async fn get_account(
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
pub(super) async fn change_password(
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
pub(super) async fn change_email(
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
pub(super) async fn change_name(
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
pub(super) async fn preview_reset(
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
pub(super) async fn reset_password(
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
