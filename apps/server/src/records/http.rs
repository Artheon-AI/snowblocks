//! The records of a workspace over HTTP.
use axum::extract::{DefaultBodyLimit, State};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::{OpenApiRouter, UtoipaMethodRouterExt};
use utoipa_axum::routes;

use super::assigned::{self, Assigned, CountAssigned};
use super::history::{self, History, ReadHistory};
use super::kind::Kinds;
use super::list::{self, Hits, List, ListRecords, OnlyIds};
use super::mentions::{self, FindMentions, Mentions};
use super::options::{ChangeOption, OptionChanged};
use super::read::{self, Found, ReadRecords};
use super::runs::{self, KeepRun, ReadRun, Run};
use super::save::{self, EraseRecords, Erased, SaveRecords, Saved, UndoRecords, Undone, Unsaved};
use super::save::{HandOver, HandedOver};
use super::shape::{self, DescribeFields, Described};
use super::similar::{self, FindSimilar, Found as Similar};
use super::subjects::{self, FindSubjects, Subjects};
use crate::platform::{Database, Failure, readable, request, session_token};

/// Whoever adds these gives them the kinds in an `Extension`.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(
            // Room for 500 records with everything that people type into them.
            routes!(save_records).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .routes(routes!(count_assigned))
        .routes(routes!(hand_over))
        .routes(routes!(undo_records))
        .routes(routes!(change_option))
        // A place in a list has what the list is sorted by, such as a long description.
        .routes(routes!(list_records).layer(DefaultBodyLimit::max(64 * 1024)))
        .routes(routes!(list_record_ids).layer(DefaultBodyLimit::max(64 * 1024)))
        .routes(routes!(find_in_records).layer(DefaultBodyLimit::max(64 * 1024)))
        .routes(routes!(read_records))
        .routes(routes!(record_history))
        .routes(routes!(read_run))
        .routes(routes!(describe_fields))
        .routes(routes!(find_subjects))
        // A draft can have a long description.
        .routes(routes!(find_similar).layer(DefaultBodyLimit::max(64 * 1024)))
}

/// What only a person may do.
pub(crate) fn person_routes() -> OpenApiRouter<Database> {
    // Room for the IDs of 500 records.
    OpenApiRouter::new()
        .routes(routes!(erase_records).layer(DefaultBodyLimit::max(64 * 1024)))
        .routes(routes!(find_mentions).layer(DefaultBodyLimit::max(64 * 1024)))
        .routes(routes!(keep_run))
}

/// Adds and changes up to 500 records at once. All of them are saved, or none.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/save",
    params(("workspace_id" = String, Path)),
    operation_id = "saveRecords",
    tag = "records",
    request_body = SaveRecords,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = Saved),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "Nothing was saved. `problems` names everything that does not fit, or the operation ID already stands for something else.", body = Unsaved),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn save_records(
    store: Option<Extension<crate::uploads::Store>>,
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<SaveRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::save(
            &store.map_or_default(|s| s.0),
            &database,
            kinds,
            input,
            token,
            &workspace_id,
        )
        .await
        .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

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
async fn count_assigned(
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
async fn hand_over(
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

/// Takes back a change or a run, about 500 records at a time. What others changed since stays.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/undo",
    params(("workspace_id" = String, Path)),
    operation_id = "undoRecords",
    tag = "records",
    request_body = UndoRecords,
    responses(
        (status = 200, description = "What this undo did until now. Repeat it while `left` is not 0.", body = Undone),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "No change and no run has this ID.", body = Failure),
        (status = 409, description = "The operation ID already stands for something else.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn undo_records(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<UndoRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::undo(&database, kinds, input, token, &workspace_id)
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
async fn change_option(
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

/// Finds the texts that a person looks at before these are erased, for the Owner and Admins.
///
/// Whoever is erased goes out of every text that has their whole name, an address or a number. A
/// first or a last name alone stays there.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/mentions",
    params(("workspace_id" = String, Path)),
    operation_id = "findMentions",
    tag = "records",
    request_body = FindMentions,
    responses(
        (status = 200, description = "The first 50, and how many there are.", body = Mentions),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn find_mentions(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<FindMentions>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = mentions::find(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Erases up to 500 records in the trash for good, also from the history.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/erase",
    params(("workspace_id" = String, Path)),
    operation_id = "eraseRecords",
    tag = "records",
    request_body = EraseRecords,
    responses(
        (status = 200, description = "What this operation erased, also when it is repeated.", body = Erased),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "Nothing was erased. `problems` names those that are not in the trash, or the operation ID already stands for something else.", body = Unsaved),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn erase_records(
    store: Option<Extension<crate::uploads::Store>>,
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<EraseRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        save::erase(
            &store.map_or_default(|s| s.0),
            &database,
            kinds,
            input,
            token,
            &workspace_id,
        )
        .await
        .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists the records of one kind by their name.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/list",
    params(("workspace_id" = String, Path)),
    operation_id = "listRecords",
    tag = "records",
    request_body = ListRecords,
    responses(
        (status = 200, description = "The first rows, or those after the cursor, with the number of all.", body = List),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_records(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ListRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = list::list(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lists only the IDs of the records of one kind, in the same order.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/ids",
    params(("workspace_id" = String, Path)),
    operation_id = "listRecordIds",
    tag = "records",
    request_body = ListRecords,
    responses(
        (status = 200, description = "Up to 10,000 IDs.", body = OnlyIds),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_record_ids(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ListRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = list::ids(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Finds the cells of a table that say something, in the order of the list.
///
/// `search` says what, and `shown` which fields the table has.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/hits",
    params(("workspace_id" = String, Path)),
    operation_id = "findInRecords",
    tag = "records",
    request_body = ListRecords,
    responses(
        (status = 200, description = "Up to 10,000 records with such a cell.", body = Hits),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn find_in_records(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ListRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = list::hits(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Reads up to 100 records by their ID, as they are or as they were at a version.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/read",
    params(("workspace_id" = String, Path)),
    operation_id = "readRecords",
    tag = "records",
    request_body = ReadRecords,
    responses(
        (status = 200, description = "Those that are there.", body = Found),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn read_records(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ReadRecords>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = read::read(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Tells what happened to a record, who did it and in which run.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/history",
    params(("workspace_id" = String, Path)),
    operation_id = "recordHistory",
    tag = "records",
    request_body = ReadHistory,
    responses(
        (status = 200, description = "The newest changes, or those before the cursor.", body = History),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn record_history(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ReadHistory>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = history::history(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Describes the fields that the records of one kind have, ours and those of the team.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/fields",
    params(("workspace_id" = String, Path)),
    operation_id = "describeFields",
    tag = "records",
    request_body = DescribeFields,
    responses(
        (status = 200, description = "In the order in which people read them.", body = Described),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn describe_fields(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<DescribeFields>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = shape::describe(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Finds records that may be the same as a new one or as these, and says why.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/similar",
    params(("workspace_id" = String, Path)),
    operation_id = "findSimilar",
    tag = "records",
    request_body = FindSimilar,
    responses(
        (status = 200, description = "Those that are like somebody.", body = Similar),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn find_similar(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<FindSimilar>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = similar::similar(&database, kinds, input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Finds whom the records of a kind can be about, first the ones that have some.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/subjects",
    params(("workspace_id" = String, Path)),
    operation_id = "findSubjects",
    tag = "records",
    request_body = FindSubjects,
    responses(
        (status = 200, description = "The first 60, and how many of these have something.", body = Subjects),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn find_subjects(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<FindSubjects>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let found = subjects::subjects(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(found))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Reads what an agent changed in one go: each value before and after, without what was taken back.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/run",
    params(("workspace_id" = String, Path)),
    operation_id = "readRun",
    tag = "records",
    request_body = ReadRun,
    responses(
        (status = 200, description = "Its records, or none if nothing of it is left.", body = Run),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn read_run(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, mut input) = request::<ReadRun>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let run = runs::read(&database, kinds, &input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(run))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Keeps what an agent of this person changed, so that no line says it any more.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/records/run/keep",
    params(("workspace_id" = String, Path)),
    operation_id = "keepRun",
    tag = "records",
    request_body = KeepRun,
    responses(
        (status = 204, description = "The lines about it are gone, on every device and for everybody."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "No agent of this person has such a run.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the request.", body = Failure)
    )
)]
async fn keep_run(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request::<KeepRun>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        runs::keep(&database, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
