//! Invitations over HTTP: for the managers of a workspace, and for whoever has a link.
use axum::Json;
use axum::extract::State;
use axum::response::IntoResponse;
use http::{HeaderMap, StatusCode, header};

use crate::accounts::{device, issued};
use crate::origin::Site;
use crate::platform::{Database, Failure, WorkspaceContext, request, session_token};
use crate::workspaces::invitations::{
    self, AcceptInvitation, CreateInvitation, Invitation, InvitationPreview, Invitations,
    JoinWithInvitation, Joined, PreviewInvitation, ReplaceInvitation, RevokeInvitation, Welcome,
};

/// Lists the open and recently ended invitations to a workspace, for its Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations",
    params(("workspace_id" = String, Path)),
    operation_id = "listInvitations",
    tag = "invitations",
    request_body = WorkspaceContext,
    responses(
        (status = 200, description = "Open and recently ended invitations, for the Owner and Admins.", body = Invitations),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn list_invitations(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    axum::Extension(site): axum::Extension<Site>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        let address = format!("{}/join", site.shared);
        invitations::list(&database, input, token, address)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Invites someone to a workspace with a role.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/create",
    params(("workspace_id" = String, Path)),
    operation_id = "createInvitation",
    tag = "invitations",
    request_body = CreateInvitation,
    responses(
        (status = 200, description = "The invitation this operation made, also when it is repeated.", body = Invitation),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The operation ID or the secret already stands for something else, or too many invitations are open.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn create_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::create(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Gives an invitation a new link and a new expiry, and stops the earlier link.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/replace",
    params(("workspace_id" = String, Path)),
    operation_id = "replaceInvitation",
    tag = "invitations",
    request_body = ReplaceInvitation,
    responses(
        (status = 200, description = "The new invitation, also when the operation is repeated. The earlier link stopped working.", body = Invitation),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The invitation already ended, the operation ID or the secret stands for something else, or too many invitations are open. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn replace_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::replace(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Stops the link of an invitation.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/revoke",
    params(("workspace_id" = String, Path)),
    operation_id = "revokeInvitation",
    tag = "invitations",
    request_body = RevokeInvitation,
    responses(
        (status = 204, description = "The link does not work any more."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The invitation was used or replaced. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn revoke_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::revoke(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Shows where an invitation leads, without using it.
#[utoipa::path(
    post,
    path = "/api/invitations/preview",
    operation_id = "previewInvitation",
    tag = "invitations",
    request_body = PreviewInvitation,
    responses(
        (status = 200, description = "Where the invitation leads. Asking changes nothing.", body = InvitationPreview),
        (status = 400, body = Failure),
        (status = 401, description = "`actor` is not signed in here.", body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn preview_invitation(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers);
        invitations::preview(&database, input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Joins a workspace with the account the person already has.
#[utoipa::path(
    post,
    path = "/api/invitations/accept",
    operation_id = "acceptInvitation",
    tag = "invitations",
    request_body = AcceptInvitation,
    responses(
        (status = 200, description = "The membership this account has in the workspace, also when it is repeated.", body = Joined),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn accept_invitation(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::accept(&database, &input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Creates an account, joins a workspace with it and signs the person in.
#[utoipa::path(
    post,
    path = "/api/invitations/join",
    operation_id = "joinWithInvitation",
    tag = "invitations",
    request_body = JoinWithInvitation,
    responses(
        (status = 200, description = "Account made, joined and signed in, also when the same person repeats it.", body = Joined),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 409, description = "The username or the email address is taken, or this browser is already signed in.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 422, description = "Check the username, the email address and the password.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn join_with_invitation(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let current = session_token(instance, &headers);
        let device = device(&headers);
        let Welcome { token, joined } =
            invitations::join(&database, input, current, &device).await?;
        let mut response = issued(instance, &headers, &token);
        *response.status_mut() = StatusCode::OK;
        let (head, _) = response.into_parts();
        Ok::<_, Failure>((head.headers, Json(joined)))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
