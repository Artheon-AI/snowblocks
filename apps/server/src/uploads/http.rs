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

use super::{
    Store,
    pass::{Issuer, Sending},
};
use crate::origin::Site;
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
        "/api/agent-files/upload"
            | "/api/workspaces/{workspace_id}/files/upload"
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
    Extension(site): Extension<Site>,
    sending: Option<Extension<Sending>>,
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
        if let Some(Extension(sending)) = sending {
            let reply = Issuer {
                db: &db,
                context: &context,
                token,
                site: &site,
            }
            .upload(&store, sending)
            .await?;
            return Ok(Json(reply).into_response());
        }
        let workspace = id(&destination).ok_or(Failure::InvalidRequest)?;
        let upload = new_id()?;
        let (data, _writing) = store
            .write(instance, workspace, upload, body, Duration::from_secs(30))
            .await?;
        // Never hold a connection during transfer. If the commit loses its answer, keep
        // the complete bytes. Only the database can tell whether they are still needed.
        let mut turn = Turn::take(&db, &context, token, Role::edits).await?;
        let account = turn.account;
        let stay = id(&context.membership_id).ok_or(Failure::InvalidRequest)?;
        register(turn.db(), workspace, upload, &data, (account, stay)).await?;
        turn.commit().await?;
        Ok::<_, Failure>(Json(Uploaded { upload }).into_response())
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
///
/// A member who can see the record gets `file_trashed` until the file is restored.
/// A missing or inaccessible record gives `file_unavailable`.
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
    Extension(site): Extension<Site>,
    body: Bytes,
) -> impl IntoResponse {
    let result = contents(db, store, &destination, &headers, &body, &site).await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

async fn contents(
    db: Database,
    store: Store,
    destination: &str,
    headers: &HeaderMap,
    body: &[u8],
    site: &Site,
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
            SELECT f.workspace_id, f.content_id, f.size, f.sha256, f.name, f.media_type,
                f.trashed AS "trashed!" FROM member
            CROSS JOIN LATERAL (
                SELECT r.workspace_id, r.content_id, c.size, c.sha256, r.name, c.media_type, r.trashed_at IS NOT NULL AS trashed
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
    if row.trashed {
        return Err(Failure::FileTrashed);
    }
    let body = store
        .read(row.workspace_id, row.content_id, row.size)
        .await?;
    if crate::platform::is_inside(token) {
        let mut reply = super::words::read(body, &row.media_type, row.name).await?;
        if reply["written"]["text"].is_null() || !reply["shown"].is_null() {
            Issuer {
                db: &db,
                context: &context,
                token,
                site,
            }
            .download(&input.id, &mut reply)
            .await?;
        }
        return Ok(Json(reply).into_response());
    }
    Ok(attachment(body, row.size, &row.sha256))
}

pub(super) fn attachment(body: Body, size: i64, sha256: &[u8]) -> Response {
    let checksum = format!("sha-256=:{}:", BASE64_STANDARD.encode(sha256));
    (
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, "attachment"),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; frame-ancestors 'none'; sandbox",
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CONTENT_LENGTH, &size.to_string()),
            (header::HeaderName::from_static("content-digest"), &checksum),
        ],
        body,
    )
        .into_response()
}

pub(super) async fn register(
    db: &mut sqlx::PgConnection,
    workspace: Uuid,
    upload: Uuid,
    data: &super::receive::Received,
    (account, membership): (Uuid, Uuid),
) -> Result<(), Failure> {
    sqlx::query!(
        "WITH known AS (DELETE FROM unknown_files WHERE workspace_id=$1 AND content_id=$2)
            INSERT INTO file_contents (workspace_id, id, size, media_type, sha256, sent_by, membership_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7)",
        workspace,
        upload,
        data.size,
        data.media_type,
        data.checksum,
        account,
        membership
    )
    .execute(db)
    .await?;
    Ok(())
}

pub(super) fn new_id() -> Result<Uuid, Failure> {
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|_| Failure::Unavailable)?;
    Ok(uuid::Builder::from_random_bytes(random).into_uuid())
}
