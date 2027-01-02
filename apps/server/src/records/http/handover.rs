//! Count assignments and hand them over one save at a time.
use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, header};

use crate::platform::{Database, Failure, WorkspaceContext, request, session_token};
use crate::records::assigned::{self, Assigned, CountAssigned, Gone};
use crate::records::kind::Kinds;
use crate::records::save::{self, HandOver, HandedOver};

/// Counts what a manager can hand over when somebody leaves.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/assigned",
    params(("workspace_id" = String, Path)),
    operation_id = "countAssigned",
    tag = "records",
    request_body = CountAssigned,
    responses(
        (status = 200, description = "Counts what a manager can hand over when somebody leaves.", body = Assigned),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn count_assigned(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<CountAssigned>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        assigned::count(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists who left and still has records or open tasks, for the Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/left",
    params(("workspace_id" = String, Path)),
    operation_id = "listLeft",
    tag = "records",
    request_body = WorkspaceContext,
    responses(
        (status = 200, description = "Everybody who is no member any more, with what nobody took over.", body = Vec<Gone>),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub(super) async fn list_left(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<WorkspaceContext>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        assigned::left(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Hands over up to 500 records of somebody who left. Repeat with a new operation until none are left.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/hand-over",
    params(("workspace_id" = String, Path)),
    operation_id = "handOverRecords",
    tag = "records",
    request_body = HandOver,
    responses(
        (status = 200, description = "Hands over up to 500 records of somebody who left. Repeat with a new operation until none are left.", body = HandedOver),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The operation was reused, the person came back or the recipient is no longer eligible.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn hand_over(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<HandOver>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::hand_over(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
