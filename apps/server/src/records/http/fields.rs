//! Changes to the fields and options of a workspace.
use crate::platform::{Database, Failure, request, session_token};
use crate::records::kind::Kinds;
use crate::records::options::{ChangeOption, OptionChanged};
use crate::records::own::{ChangeField, FieldChanged};
use crate::records::save;
use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, header};

/// Adds, changes or removes one field of the team, for Editors, Admins and the Owner.
///
/// Remove without a count first to learn how many records have a value.
/// Repeat with that count to remove it. No record changes.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/fields/change",
    params(("workspace_id" = String, Path)),
    operation_id = "changeField",
    tag = "records",
    request_body = ChangeField,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = FieldChanged),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for Editors, Admins and the Owner.", body = Failure),
        (status = 404, description = "This field is gone.", body = Failure),
        (status = 409, description = "A name is taken, the limit was reached, something changed, or the count needs confirmation.", body = Failure),
        (status = 422, description = "Give the field and its options names.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn change_field(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<ChangeField>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::change_field(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Adds, changes or removes one option of a choice, for the Owner and Admins.
///
/// Whoever removes one gives its records another one in the same change, however many there are.
/// `undoRecords` takes all of it back.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/options/change",
    params(("workspace_id" = String, Path)),
    operation_id = "changeOption",
    tag = "records",
    request_body = ChangeOption,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = OptionChanged),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for the Owner and Admins.", body = Failure),
        (status = 404, description = "The list has no such option any more.", body = Failure),
        (status = 409, description = "The list does not allow it, records have the option, or the operation ID already stands for something else.", body = Failure),
        (status = 422, description = "Not a name of an option.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub(super) async fn change_option(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<ChangeOption>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::change_option(&database, kinds, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
