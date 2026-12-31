//! Both directions use a private POST. No name from a request reaches the disk.
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Path, State};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use http::{HeaderMap, header};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;
use uuid::Uuid;

use super::Store;
use crate::platform::{
    Database, Failure, Role, Turn, WorkspaceContext, digest, id, request, session_token,
};

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(upload))
        .routes(routes!(download))
}

pub(crate) fn transfers(route: &str) -> bool {
    matches!(
        route,
        "/api/workspaces/{workspace_id}/files/upload"
            | "/api/workspaces/{workspace_id}/files/download"
    )
}

#[derive(Serialize, ToSchema)]
struct Uploaded {
    /// Give this ID to saveRecords as upload alongside add.
    #[schema(value_type = String)]
    upload: Uuid,
}

/// Sends the bytes of a file. The Snowblocks-Workspace header holds the usual `WorkspaceContext` as JSON.
#[utoipa::path(
    post, path = "/api/workspaces/{workspace_id}/files/upload",
    params(("workspace_id" = String, Path), ("snowblocks-workspace" = String, Header)),
    operation_id = "uploadFile", tag = "files",
    request_body(content = Vec<u8>, content_type = "application/octet-stream"),
    responses(
        (status = 200, body = Uploaded),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 408, body = Failure),
        (status = 413, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn upload(
    State(db): State<Database>,
    Extension(store): Extension<Store>,
    Path(destination): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> impl IntoResponse {
    let result = async {
        let instance = db.id().ok_or(Failure::Unavailable)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let context: WorkspaceContext = headers
            .get("snowblocks-workspace")
            .and_then(|header| serde_json::from_slice(header.as_bytes()).ok())
            .ok_or(Failure::InvalidRequest)?;
        let context = context.at(&destination)?;
        context.allows(&db, token, Role::edits).await?;
        let workspace = id(&destination).ok_or(Failure::InvalidRequest)?;
        let mut random = [0; 16];
        getrandom::fill(&mut random).map_err(|_| Failure::Unavailable)?;
        let upload = uuid::Builder::from_random_bytes(random).into_uuid();
        let (data, _writing) = store
            .write(instance, workspace, upload, body, Duration::from_secs(30))
            .await?;
        // Never hold a connection during transfer. If the commit loses its answer, keep
        // the complete bytes. Only the database can tell whether they are still needed.
        let mut turn = Turn::take(&db, &context, token, Role::edits).await?;
        let account = turn.account;
        sqlx::query!(
            "WITH known AS (DELETE FROM unknown_files WHERE workspace_id=$1 AND content_id=$2)
            INSERT INTO file_contents (workspace_id, id, size, media_type, sha256, sent_by)
            VALUES ($1,$2,$3,$4,$5,$6)",
            workspace,
            upload,
            data.size,
            data.media_type,
            data.checksum,
            account
        )
        .execute(turn.db())
        .await?;
        turn.commit().await?;
        Ok::<_, Failure>(Json(Uploaded { upload }))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Download {
    workspace: WorkspaceContext,
    /// ID of the record, never the ID of an upload.
    id: String,
}

/// Downloads a file with the access of the current membership.
#[utoipa::path(
    post, path = "/api/workspaces/{workspace_id}/files/download",
    params(("workspace_id" = String, Path)),
    operation_id = "downloadFile", tag = "files", request_body = Download,
    responses(
        (status = 200, content_type = "application/octet-stream", body = Vec<u8>),
        (status = 400, body = Failure),
        (status = 404, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn download(
    State(db): State<Database>,
    Extension(store): Extension<Store>,
    Path(destination): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let result = contents(db, store, &destination, &headers, &body).await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

async fn contents(
    db: Database,
    store: Store,
    destination: &str,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<Response, Failure> {
    let (instance, input): (_, Download) = request(db.id(), headers, body)?;
    let token = session_token(instance, headers).ok_or(Failure::FileUnavailable)?;
    let context = input
        .workspace
        .at(destination)
        .map_err(|_| Failure::FileUnavailable)?;
    // The dependent lookup cannot probe a record until there is a membership.
    let row = sqlx::query!(
            r#"WITH member AS MATERIALIZED (
                SELECT workspace_id FROM active_membership($1,$2,$3,$4,$5)
                WHERE membership_id IS NOT NULL)
            SELECT f.workspace_id, f.content_id, f.size, f.sha256 FROM member
            CROSS JOIN LATERAL (
                SELECT r.workspace_id, r.content_id, c.size, c.sha256
                FROM files r JOIN file_contents c ON (c.workspace_id,c.id) = (r.workspace_id,r.content_id)
                WHERE r.workspace_id = member.workspace_id AND r.id = $6 LIMIT 1
            ) f"#,
            digest(token),
            context.actor.instance_id,
            context.actor.account_id,
            context.workspace_id,
            context.membership_id,
            id(&input.id)
        )
        .fetch_optional(db.pool()?)
        .await?
        .ok_or(Failure::FileUnavailable)?;
    let body = store
        .read(row.workspace_id, row.content_id, row.size)
        .await?;
    let checksum = format!("sha-256=:{}:", BASE64_STANDARD.encode(row.sha256));
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, "attachment"),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; frame-ancestors 'none'; sandbox",
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CONTENT_LENGTH, &row.size.to_string()),
            (header::HeaderName::from_static("content-digest"), &checksum),
        ],
        body,
    )
        .into_response())
}
