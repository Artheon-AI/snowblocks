//! The settings of the CRM over HTTP. Its records have the routes in `src/records`.
use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::rates::ask_if_due;
use super::settings::{self, ChangeCrmSettings, CrmSettings};
use crate::bank::Bank;
use crate::platform::{Database, Failure, WorkspaceContext, request, session_token};

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(get_crm_settings))
        .routes(routes!(change_crm_settings))
}

/// Shows the settings of the CRM to every member of the workspace.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/crm/settings",
    params(("workspace_id" = String, Path)),
    operation_id = "getCrmSettings",
    tag = "crm",
    request_body = WorkspaceContext,
    responses(
        (status = 200, body = CrmSettings),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn get_crm_settings(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(bank): Extension<Bank>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        settings::read(&database, &bank, input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes the settings of the CRM, for the Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/crm/settings/change",
    params(("workspace_id" = String, Path)),
    operation_id = "changeCrmSettings",
    tag = "crm",
    request_body = ChangeCrmSettings,
    responses(
        (status = 204, description = "The CRM has the requested settings."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for the Owner and Admins.", body = Failure),
        (status = 409, description = "Someone else changed the currency, open deals use it, or the workspace has too many.", body = Failure),
        (status = 422, description = "Not a currency beside that of the workspace, or not a rate.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn change_crm_settings(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(bank): Extension<Bank>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        settings::change(&database, input, token, &workspace_id).await?;
        // It may be the first second currency. Whoever added it does not wait for the bank.
        tokio::spawn(async move { ask_if_due(&database, &bank).await });
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
