use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, header};

use crate::platform::{Database, Failure, request, session_token};
use crate::records::{
    kind::Kinds,
    save::jobs::{self, ChangeRecords, Job, ShowJob, StopJob},
};
/// Changes the selected records, in parts above 500.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/change",
    params(("workspace_id" = String, Path)),
    operation_id = "changeRecords",
    tag = "records",
    request_body = ChangeRecords,
    responses(
        (status = 200, description = "Changes the selected records, in parts above 500.", body = Job),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn change_records(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<ChangeRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        jobs::start(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Reports how far a job has got.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/jobs/show",
    params(("workspace_id" = String, Path)),
    operation_id = "showJob",
    tag = "records",
    request_body = ShowJob,
    responses(
        (status = 404, body = Failure),
        (status = 200, description = "Reports how far a job has got.", body = Job),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn show_job(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<ShowJob>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        jobs::show(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Stops a job and leaves completed parts in place.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/jobs/stop",
    params(("workspace_id" = String, Path)),
    operation_id = "stopJob",
    tag = "records",
    request_body = StopJob,
    responses(
        (status = 404, body = Failure),
        (status = 200, description = "Stops a job and leaves completed parts in place.", body = Job),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn stop_job(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<StopJob>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        jobs::stop(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
