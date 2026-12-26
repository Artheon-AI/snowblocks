//! Pictures over HTTP. An image travels in Base64 inside JSON, because that is all that the desktop
//! app forwards.
use axum::Json;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use http::{HeaderMap, StatusCode, header};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::receiving::{Received, receive, unpack};
use super::saved::{
    self, LoadedPicture, RemovePhoto, RemoveWorkspacePicture, SetPhoto, SetWorkspacePicture,
};
use crate::platform::{AccountContext, Database, Failure, Role, request, session_token};

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(set_photo))
        .routes(routes!(remove_photo))
        .routes(routes!(set_workspace_picture))
        .routes(routes!(remove_workspace_picture))
        .routes(routes!(load_picture))
}

/// Whether requests to this route bring a file, which takes a while on a slow connection.
pub(crate) fn brings_a_file(route: &str) -> bool {
    [PHOTO, WORKSPACE_PICTURE].contains(&route)
}

const PHOTO: &str = "/api/account/photo";
const WORKSPACE_PICTURE: &str = "/api/workspaces/{workspace_id}/picture";

/// Sets the photo of the person who asks.
#[utoipa::path(
    post,
    path = "/api/account/photo",
    operation_id = "setPhoto",
    tag = "pictures",
    request_body = SetPhoto,
    responses(
        (status = 204, description = "Everyone who sees the person sees the photo, a small square that the server made."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, description = "The photo to replace is not in place any more.", body = Failure),
        (status = 413, description = "The file has more than 5 MB.", body = Failure),
        (status = 422, description = "It is no still PNG, JPEG or WebP image, or a damaged one, or it has more than 25 million pixels or a side longer than 16,384.", body = Failure),
        (status = 429, description = "Too many in the last minute, or many people send one right now.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn set_photo(
    State(database): State<Database>,
    headers: HeaderMap,
    body: Body,
) -> impl IntoResponse {
    let result = async {
        let received: Received<SetPhoto> = receive(&database, &headers, body).await?;
        let (input, token) = (received.input, received.token);
        // Before anyone looks into the file.
        saved::may_set_photo(&database, &input.actor, &token).await?;
        let picture = unpack(input.image, received.place).await?;
        let from = input.from.as_deref();
        saved::set_photo(&database, &input.actor, from, Some(&picture), &token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Removes the photo of the person who asks.
#[utoipa::path(
    post,
    path = "/api/account/photo/remove",
    operation_id = "removePhoto",
    tag = "pictures",
    request_body = RemovePhoto,
    responses(
        (status = 204, description = "There is none any more."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, description = "Another photo is in place.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn remove_photo(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input): (_, RemovePhoto) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        saved::set_photo(&database, &input.actor, Some(&input.from), None, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Sets the picture of a workspace, for its Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/picture",
    params(("workspace_id" = String, Path)),
    operation_id = "setWorkspacePicture",
    tag = "pictures",
    request_body = SetWorkspacePicture,
    responses(
        (status = 204, description = "Every member sees the picture, a small square that the server made."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for the Owner and Admins.", body = Failure),
        (status = 409, description = "The picture to replace is not in place any more.", body = Failure),
        (status = 413, description = "The file has more than 5 MB.", body = Failure),
        (status = 422, description = "It is no still PNG, JPEG or WebP image, or a damaged one, or it has more than 25 million pixels or a side longer than 16,384.", body = Failure),
        (status = 429, description = "Too many in the last minute, or many people send one right now.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn set_workspace_picture(
    Path(workspace_id): Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: Body,
) -> impl IntoResponse {
    let result = async {
        let received: Received<SetWorkspacePicture> = receive(&database, &headers, body).await?;
        let (input, token) = (received.input, received.token);
        let workspace = input.workspace.at(&workspace_id)?;
        // Before anyone looks into the file.
        workspace.allows(&database, &token, Role::manages).await?;
        let picture = unpack(input.image, received.place).await?;
        let (from, picture) = (input.from.as_deref(), Some(&picture));
        saved::set_workspace_picture(&database, &workspace, from, picture, &token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Removes the picture of a workspace, for its Owner and Admins.
#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/picture/remove",
    params(("workspace_id" = String, Path)),
    operation_id = "removeWorkspacePicture",
    tag = "pictures",
    request_body = RemoveWorkspacePicture,
    responses(
        (status = 204, description = "There is none any more."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for the Owner and Admins.", body = Failure),
        (status = 409, description = "Another picture is in place.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn remove_workspace_picture(
    Path(workspace_id): Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input): (_, RemoveWorkspacePicture) =
            request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let workspace = input.workspace.at(&workspace_id)?;
        let from = Some(&*input.from);
        saved::set_workspace_picture(&database, &workspace, from, None, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Loads a picture that the person may see.
///
/// That is their own photo, the picture of a workspace they belong to, and as Owner or Admin the
/// photos of its members.
#[utoipa::path(
    post,
    path = "/api/pictures/{picture_id}",
    params(("picture_id" = String, Path)),
    operation_id = "loadPicture",
    tag = "pictures",
    request_body = AccountContext,
    responses(
        (status = 200, description = "It never changes. A new picture has a new ID.", body = LoadedPicture),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 404, description = "There is none, or the person may not see it.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn load_picture(
    Path(picture_id): Path<String>,
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, actor) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let (kind, image) = saved::load(&database, &actor, &picture_id, token).await?;
        let image = BASE64_STANDARD.encode(image);
        Ok::<_, Failure>(Json(LoadedPicture { kind, image }))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
