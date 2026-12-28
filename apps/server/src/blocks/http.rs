//! The blocks of a workspace and their arrangement over HTTP.
use axum::extract::{DefaultBodyLimit, State};
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, header};
use utoipa_axum::router::{OpenApiRouter, UtoipaMethodRouterExt};
use utoipa_axum::routes;

use super::changes::{self, BlockChanges, Blocks, FollowBlocks, ReadBlocks};
use super::external::{self, AddBlock, EditBlock, RemoveBlock, ShareBlock};
use super::layouts::{self, ArrangeBlocks};
use super::records::BlockChange;
use crate::platform::{Database, Failure, WorkspaceContext, readable, request, session_token};
use crate::records::{Kinds, subject};

/// The blocks of a workspace, what changed since, and how each member arranged them.
pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(list_blocks))
        .routes(routes!(follow_blocks))
        .routes(routes!(add_block))
        .routes(routes!(edit_block))
        .routes(routes!(remove_block))
        .routes(routes!(share_block))
        .routes(
            // The largest layout that `layouts.rs` accepts, with every ID and name in it.
            routes!(arrange_blocks).layer(DefaultBodyLimit::max(256 * 1024)),
        )
}

/// Lists the blocks of a workspace and how the person arranged them.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks",
    params(("workspace_id" = String, Path)),
    operation_id = "listBlocks",
    tag = "blocks",
    request_body = ReadBlocks,
    responses(
        (status = 200, description = "The blocks and the position they match.", body = Blocks),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The page is from an earlier version of the server. Load it again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn list_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let mut input: ReadBlocks = input;
        input.workspace = input.workspace.at(&workspace_id)?;
        let blocks = changes::list(&database, input, token).await?;
        readable(&headers)?;
        Ok::<_, Failure>(Json(blocks))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Tells what changed in a workspace since a position, and can wait for it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/changes",
    params(("workspace_id" = String, Path)),
    operation_id = "followBlocks",
    tag = "blocks",
    request_body = FollowBlocks,
    responses(
        (status = 200, description = "Every change since and the reader's role, or nothing new after a quiet wait. Ask again from the new position.", body = BlockChanges),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The changes after this position cannot all be told, because they are too many or `seen` is not in this history. Read the blocks again. Or the page is from an earlier version of the server.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn follow_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    Extension(kinds): Extension<Kinds>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let mut waiting = database.live.wait();
        let (instance, mut input) = request::<FollowBlocks>(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        input.workspace = input.workspace.at(&workspace_id)?;
        let mut last = false;
        let mut shown = None;
        loop {
            // Hold the turn only while reading. Whether this reader may still have the
            // answer is checked every time.
            let turn = database.live.turn().await;
            let news = changes::changes(&database, kinds, &input, token).await?;
            drop(turn);
            readable(&headers)?;
            let (role, people) = shown.get_or_insert_with(|| {
                let people = input.people.take().unwrap_or_else(|| news.people.clone());
                (input.role.unwrap_or(news.role), people)
            });
            let same = news.role == *role && news.people == *people;
            let of_records = news.records.as_ref().zip(input.records.as_ref());
            let of_records = of_records.is_some_and(|(news, since)| news.is_any(since));
            if last || !input.wait || !news.changes.is_empty() || of_records || !same {
                return Ok::<_, Failure>(Json(news));
            }
            let WorkspaceContext { actor, .. } = &input.workspace;
            let records = input.records.as_ref().map(|_| subject(&workspace_id));
            let mut subjects = vec![workspace_id.as_str(), &actor.account_id];
            subjects.extend(records.as_deref());
            last = !waiting.hint(&subjects).await;
        }
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Adds a block for everyone in a workspace, or only for the person who asks.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/add",
    params(("workspace_id" = String, Path)),
    operation_id = "addBlock",
    tag = "blocks",
    request_body = AddBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "This operation ID already stands for something else, or `seen` is not in this history and nothing was saved. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the name, the destination, the app and the picture.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn add_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        external::add(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Changes the name, address or look of a block, for everyone who has it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/edit",
    params(("workspace_id" = String, Path)),
    operation_id = "editBlock",
    tag = "blocks",
    request_body = EditBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "This workspace has no such block.", body = Failure),
        (status = 409, description = "Someone saved another value for the same field, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the name, the destination, the app and the picture.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn edit_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        external::edit(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Removes a block, for everyone who has it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/remove",
    params(("workspace_id" = String, Path)),
    operation_id = "removeBlock",
    tag = "blocks",
    request_body = RemoveBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "This workspace has no such block.", body = Failure),
        (status = 409, description = "The block changed since this version, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn remove_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        external::remove(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Gives everyone in a workspace a personal block of the person who asks. It cannot be taken back.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/share",
    params(("workspace_id" = String, Path)),
    operation_id = "shareBlock",
    tag = "blocks",
    request_body = ShareBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "This workspace has no such block.", body = Failure),
        (status = 409, description = "The block changed since this version or everyone has it already, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn share_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        external::share(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Saves the person's own rail: the order and folders of the blocks, and which are off it.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/layout",
    params(("workspace_id" = String, Path)),
    operation_id = "arrangeBlocks",
    tag = "blocks",
    request_body = ArrangeBlocks,
    responses(
        (status = 200, description = "Your own layout as it is saved now, also when the operation is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "Another client of yours saved a layout since this version, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the names of the folders.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
async fn arrange_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        layouts::arrange(&database, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
