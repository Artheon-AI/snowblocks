//! Workspaces and their members over HTTP, and who may ask for what about them. Invitations are in
//! `http/invitations.rs`.
mod invitations;

use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::directory::{self, CreateWorkspace, Directory, Workspace};
use super::members::{self, ChangeRole, Member, RemoveMember};
use super::name::{self, RenameWorkspace};
use super::ownership::{self, EndWorkspace, TransferOwnership};
use super::settings::{self, ChangeSettings};
use crate::blocks::BlockChange;
use crate::platform::{
    AccountContext, Database, Failure, WorkspaceContext, request, session_token,
};
use crate::records::Kinds;

/// It lets someone in who has no session.
pub(crate) fn credential_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new().routes(routes!(invitations::join_with_invitation))
}

/// What no agent does for the Owner, because they could not take it back alone.
pub(crate) fn owner_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(transfer_ownership))
        .routes(routes!(delete_workspace))
}

/// The workspaces, who belongs to one, who is invited and who answers for it.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(list_workspaces))
        .routes(routes!(create_workspace))
        .routes(routes!(open_workspace))
        .routes(routes!(rename_workspace))
        .routes(routes!(change_workspace_settings))
        .routes(routes!(list_members))
        .routes(routes!(change_member_role))
        .routes(routes!(remove_member))
        .routes(routes!(leave_workspace))
        .routes(routes!(invitations::list_invitations))
        .routes(routes!(invitations::create_invitation))
        .routes(routes!(invitations::replace_invitation))
        .routes(routes!(invitations::revoke_invitation))
        .routes(routes!(invitations::preview_invitation))
        .routes(routes!(invitations::accept_invitation))
}

/// Lists the workspaces the person belongs to, with their role in each.
#[utoipa::path(
    post,
    path = "/api/workspaces",
    operation_id = "listWorkspaces",
    tag = "workspaces",
    request_body = AccountContext,
    responses(
        (status = 200, body = Directory),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_workspaces(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        directory::list(&database, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Shows the name of one workspace and the person's role in it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/open",
    params(("workspace_id" = String, Path)),
    operation_id = "openWorkspace",
    tag = "workspaces",
    request_body = WorkspaceContext,
    responses(
        (status = 200, body = Workspace),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn open_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        directory::open(&database, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Renames a workspace for everyone in it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/rename",
    params(("workspace_id" = String, Path)),
    operation_id = "renameWorkspace",
    tag = "workspaces",
    request_body = RenameWorkspace,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "Someone saved another name, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the name.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn rename_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        name::rename(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes the time zone and the currency of a workspace, for its Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/settings",
    params(("workspace_id" = String, Path)),
    operation_id = "changeWorkspaceSettings",
    tag = "workspaces",
    request_body = ChangeSettings,
    responses(
        (status = 204, description = "The workspace has the requested settings."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for the Owner and Admins.", body = Failure),
        (status = 409, description = "Someone else changed one of them, or nobody knows a rate between the two currencies.", body = Failure),
        (status = 422, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_workspace_settings(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        settings::change(&database, kinds, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists who belongs to a workspace, for every member of it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members",
    params(("workspace_id" = String, Path)),
    operation_id = "listMembers",
    tag = "workspaces",
    request_body = WorkspaceContext,
    responses(
        (status = 200, description = "Everyone in the workspace, for its members.", body = [Member]),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_members(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        members::list(&database, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Gives a member of a workspace another role.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members/role",
    params(("workspace_id" = String, Path)),
    operation_id = "changeMemberRole",
    tag = "workspaces",
    request_body = ChangeRole,
    responses(
        (status = 204, description = "The member has the requested role."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The member left or their role changed. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_member_role(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        members::change_role(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Removes a member from a workspace.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members/remove",
    params(("workspace_id" = String, Path)),
    operation_id = "removeMember",
    tag = "workspaces",
    request_body = RemoveMember,
    responses(
        (status = 204, description = "That membership ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That membership already ended. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn remove_member(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        members::remove(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Makes another member the Owner of a workspace and the person an Admin.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/transfer",
    params(("workspace_id" = String, Path)),
    operation_id = "transferOwnership",
    tag = "workspaces",
    request_body = TransferOwnership,
    responses(
        (status = 204, description = "That member is the Owner now, and the person asking an Admin."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That member left or has another role by now. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn transfer_ownership(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::transfer(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Ends the person's own membership of a workspace.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/leave",
    params(("workspace_id" = String, Path)),
    operation_id = "leaveWorkspace",
    tag = "workspaces",
    request_body = EndWorkspace,
    responses(
        (status = 204, description = "The person asking is no longer a member."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The Owner has to transfer ownership first.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn leave_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::leave(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Deletes a workspace and everything in it, for everyone.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/delete",
    params(("workspace_id" = String, Path)),
    operation_id = "deleteWorkspace",
    tag = "workspaces",
    request_body = EndWorkspace,
    responses(
        (status = 204, description = "The workspace and everything in it is gone, for everyone."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That operation was another request.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn delete_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::delete(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Creates a workspace with the person as its Owner.
#[utoipa::path(
    post,
    path = "/api/workspaces/create",
    operation_id = "createWorkspace",
    tag = "workspaces",
    request_body = CreateWorkspace,
    responses(
        (status = 200, body = Workspace),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, body = Failure),
        (status = 422, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn create_workspace(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        directory::create(&database, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
