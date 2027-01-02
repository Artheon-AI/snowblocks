//! An agent's terminal brings only a pass. No part of the destination,
//! the name or the identity of the sender comes from the transfer request.
mod command;
mod issue;
mod save;
mod stream;

use axum::{
    Extension, Json, Router,
    extract::{Request, State},
    response::{IntoResponse, Response},
    routing::post,
};
use http::{StatusCode, header};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::time::{Instant, sleep_until};
use uuid::Uuid;

use super::Store;
use crate::origin::Site;
use crate::platform::{Database, Failure, digest};
use crate::records::Kinds;
pub(super) use issue::Issuer;
pub(crate) use issue::Sending;
pub(crate) use save::Delivery;

pub(crate) fn routes() -> Router<Database> {
    Router::new()
        .route("/api/agent-files/upload", post(transfer))
        .route("/api/agent-files/download", post(transfer))
}

async fn transfer(
    State(db): State<Database>,
    Extension(store): Extension<Store>,
    Extension(site): Extension<Site>,
    Extension(kinds): Extension<Kinds>,
    request: Request,
) -> impl IntoResponse {
    let start = Instant::now();
    let result = accept(db, store, kinds, &site, request).await;
    let response = match result {
        Ok(response) => response,
        Err(failure) => {
            // Give no obvious timing signal for a missing membership or record.
            sleep_until(start + Duration::from_millis(25)).await;
            let (status, message) = match failure {
                Failure::FileTooLarge => (
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "The file is larger than 25 MB.",
                ),
                Failure::NoRoom => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "This server has no room for more files.",
                ),
                Failure::NoFileFolder | Failure::FileMissing => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "The file or its folder is unavailable.",
                ),
                Failure::UploadIdle => (
                    StatusCode::REQUEST_TIMEOUT,
                    "Nothing arrived for 30 seconds. Try again.",
                ),
                Failure::Unavailable => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Check with record_list before trying again.",
                ),
                _ => (
                    StatusCode::UNAUTHORIZED,
                    "Check for a completed transfer, then ask the tool for a new pass.",
                ),
            };
            (status, Json(json!({"error":message}))).into_response()
        }
    };
    ([(header::CACHE_CONTROL, "no-store")], response)
}

async fn accept(
    db: Database,
    store: Store,
    kinds: Kinds,
    site: &Site,
    request: Request,
) -> Result<Response, Failure> {
    let (parts, body) = request.into_parts();
    let mut keys = parts.headers.get_all(header::AUTHORIZATION).iter();
    let token = keys
        .next()
        .and_then(|v| v.to_str().ok()?.strip_prefix("Bearer "))
        .ok_or(Failure::Unauthorized)?;
    if keys.next().is_some()
        || parts.uri.query().is_some()
        || parts.headers.contains_key("snowblocks-workspace")
    {
        return Err(Failure::Unauthorized);
    }
    let direction = parts
        .uri
        .path()
        .rsplit('/')
        .next()
        .ok_or(Failure::Unauthorized)?;
    let pass = Pass::find(&db, digest(token), direction, site.origin()).await?;
    if direction == "upload" {
        pass.upload(&db, &store, kinds, body).await
    } else {
        if axum::body::to_bytes(body, 0).await.is_err() {
            return Err(Failure::Unauthorized);
        }
        pass.download(db, &store).await
    }
}

struct Pass {
    hash: Vec<u8>,
    operation: Uuid,
    workspace: Uuid,
    account: Uuid,
    membership: Uuid,
    name: Option<String>,
    about: Value,
    content: Option<Uuid>,
    size: Option<i64>,
    sha256: Option<Vec<u8>>,
}

impl Pass {
    async fn find(
        db: &Database,
        hash: Vec<u8>,
        direction: &str,
        address: &str,
    ) -> Result<Self, Failure> {
        // Only a matching pass leads to any lookup of a record. The original
        // count catches a foreign key which an erase has already removed.
        let row = sqlx::query!(
            r#"WITH allowed AS MATERIALIZED (
                SELECT p.* FROM file_passes p
                JOIN memberships m ON m.id=p.membership_id AND m.account_id=p.account_id AND m.workspace_id=p.workspace_id
                JOIN agents g ON g.id=p.agent_id AND g.account_id=p.account_id
                JOIN agent_clients a ON a.id=g.client_id
                WHERE p.digest=$1 AND p.direction=$2 AND a.address=$3
                    AND p.expires_at>statement_timestamp() AND (p.direction='download' OR m.role<>'viewer'))
            SELECT p.operation_id AS "operation_id!",p.workspace_id AS "workspace_id!",
                p.account_id AS "account_id!",p.membership_id AS "membership_id!",p.name,
                targets.about AS "about?",f.content_id AS "content?",c.size AS "size?",c.sha256 AS "sha256?"
            FROM allowed p
            LEFT JOIN files f ON f.workspace_id=p.workspace_id AND f.id=p.file_id AND f.trashed_at IS NULL
            LEFT JOIN file_contents c ON c.workspace_id=p.workspace_id AND c.id=f.content_id
            CROSS JOIN LATERAL (
                SELECT count(*) AS found,jsonb_agg(jsonb_build_object('id',t.target,'kind',
                    CASE WHEN b.id IS NOT NULL THEN 'company' WHEN k.id IS NOT NULL THEN 'contact' ELSE 'deal' END)
                    ORDER BY t.target) AS about
                FROM file_pass_about t
                LEFT JOIN companies b ON b.workspace_id=t.workspace_id AND b.id=t.company_id AND b.trashed_at IS NULL
                LEFT JOIN contacts k ON k.workspace_id=t.workspace_id AND k.id=t.contact_id AND k.trashed_at IS NULL
                LEFT JOIN deals d ON d.workspace_id=t.workspace_id AND d.id=t.deal_id AND d.trashed_at IS NULL
                WHERE t.workspace_id=p.workspace_id AND t.digest=p.digest AND coalesce(b.id,k.id,d.id) IS NOT NULL
            ) targets
            WHERE (p.direction='upload' AND p.target_count>0 AND p.target_count=targets.found)
               OR (p.direction='download' AND c.id IS NOT NULL)"#,
            hash, direction, address,
        )
        .fetch_optional(db.pool()?)
        .await?
        .ok_or(Failure::Unauthorized)?;
        Ok(Self {
            hash,
            operation: row.operation_id,
            workspace: row.workspace_id,
            account: row.account_id,
            membership: row.membership_id,
            name: row.name,
            about: row.about.unwrap_or_default(),
            content: row.content,
            size: row.size,
            sha256: row.sha256,
        })
    }
}

/// A transfer that began in time goes on after the deadline, and finds its pass at the end.
pub(crate) async fn expire(db: &Database) -> Result<(), Failure> {
    sqlx::query!(
        "DELETE FROM file_passes WHERE expires_at<statement_timestamp()-interval '1 hour'"
    )
    .execute(db.pool()?)
    .await?;
    Ok(())
}
