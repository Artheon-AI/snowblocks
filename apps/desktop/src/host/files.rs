//! Binary content is never sent through the text commands.
mod downloads;
mod stops;

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use base64::{Engine, prelude::BASE64_STANDARD};
use reqwest::{RequestBuilder, Response, header};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use snowblocks_actions::FILE_LIMIT;
use tauri::ipc::InvokeResponseBody;
use tokio::time::timeout;

use self::stops::{Stops, Transfer};
use super::{Host, HostError, field, is_uuid};

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Failure {
    Stopped,
    Storage,
    Blocked,
    Unreachable,
    ClientTooOld,
    ServerTooOld,
    NeedsNewerServer,
    #[serde(untagged)]
    Server {
        status: u16,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}

impl From<std::io::Error> for Failure {
    fn from(_: std::io::Error) -> Self {
        Self::Storage
    }
}

const IDLE: Duration = Duration::from_secs(30);
/// After the last byte the server checks the session and commits the upload.
const PROCESSING: Duration = Duration::from_secs(120);

#[derive(Default)]
pub(super) struct Files {
    stops: Mutex<Stops>,
    downloads: downloads::Downloads,
}

impl From<HostError> for Failure {
    fn from(why: HostError) -> Self {
        match why {
            HostError::ClientTooOld => Self::ClientTooOld,
            HostError::ServerTooOld => Self::ServerTooOld,
            HostError::Moved | HostError::Replaced | HostError::Blocked => Self::Blocked,
            _ => Self::Unreachable,
        }
    }
}

enum Content<'a> {
    Upload,
    Download(&'a str),
}

impl Host {
    pub(crate) fn stop_file(&self, transfer: &str) {
        self.0
            .files
            .stops
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .stop(transfer);
    }

    pub(crate) async fn show_file(&self, name: String) -> Result<(), Failure> {
        let host = self.clone();
        tokio::task::spawn_blocking(move || downloads::reveal(&host.0.files.downloads.path(&name)?))
            .await
            .map_err(|_| Failure::Storage)?
    }

    async fn content(
        &self,
        connection: &str,
        workspace: &Value,
        what: Content<'_>,
    ) -> Result<RequestBuilder, Failure> {
        let id = workspace["workspace_id"]
            .as_str()
            .filter(|id| is_uuid(id))
            .ok_or(Failure::Blocked)?;
        let (operation, body) = match what {
            Content::Upload => ("upload", None),
            Content::Download(file) if is_uuid(file) => {
                ("download", Some(json!({"workspace":workspace,"id":file})))
            }
            Content::Download(_) => return Err(Failure::Blocked),
        };
        let link = self.0.connections.get(connection)?;
        let address = &link.address;
        let (met, readiness) = self.greet(address).await?;
        let there = field(&readiness, "instance_id");
        let (_, token) = self
            .session(&link, there.as_deref())
            .await?
            .ok_or(Failure::Blocked)?;
        let path = format!("/api/workspaces/{id}/files/{operation}");
        if met.server.lacks(&path, body.as_ref()).is_some() {
            return Err(Failure::NeedsNewerServer);
        }
        let request = self
            .client(address)
            .post(format!("{address}{path}"))
            .bearer_auth(token);
        Ok(if let Some(body) = body {
            request
                .header(header::CONTENT_TYPE, "application/json")
                .body(body.to_string())
        } else {
            request
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header("snowblocks-workspace", workspace.to_string())
        })
    }

    pub(crate) async fn send_file(
        &self,
        connection: &str,
        workspace: &Value,
        transfer: &str,
        bytes: &[u8],
        progress: impl Fn(usize) + Send + 'static,
    ) -> Result<Value, Failure> {
        let mut active = Transfer::start(&self.0.files.stops, transfer)?;
        active
            .until_stopped(async {
                if bytes.len() > FILE_LIMIT {
                    return Err(Failure::Server {
                        status: 413,
                        error: Some("file_too_large".into()),
                    });
                }
                let request = self.content(connection, workspace, Content::Upload).await?;
                let response = upload(request, bytes.to_vec(), progress).await?;
                let bytes = receive(response, 8192).await?;
                let reply: Value =
                    serde_json::from_slice(&bytes).map_err(|_| Failure::Unreachable)?;
                let id = reply["upload"]
                    .as_str()
                    .filter(|id| is_uuid(id))
                    .ok_or(Failure::Unreachable)?;
                Ok(json!({"upload":id}))
            })
            .await
    }

    pub(crate) async fn fetch_file(
        &self,
        connection: &str,
        workspace: &Value,
        file: &str,
        transfer: &str,
        save: Option<(PathBuf, String)>,
    ) -> Result<InvokeResponseBody, Failure> {
        let mut active = Transfer::start(&self.0.files.stops, transfer)?;
        let bytes = active
            .until_stopped(async {
                let request = self
                    .content(connection, workspace, Content::Download(file))
                    .await?;
                let response = timeout(IDLE, request.send())
                    .await
                    .map_err(|_| Failure::Unreachable)?
                    .map_err(|_| Failure::Unreachable)?;
                let digest = response.headers().get("content-digest").cloned();
                let bytes = receive(response, FILE_LIMIT).await?;
                let actual = format!(
                    "sha-256=:{}:",
                    BASE64_STANDARD.encode(Sha256::digest(&bytes))
                );
                if digest.is_none_or(|expected| expected != actual) {
                    return Err(Failure::Unreachable);
                }
                Ok(bytes)
            })
            .await?;
        let Some((folder, name)) = save else {
            return Ok(bytes.into());
        };
        // Wait for cleanup even when stopped during a write. Never detach a pending rename.
        let stopped = active.stopped.clone();
        let host = self.clone();
        let saved = tokio::task::spawn_blocking(move || {
            host.0
                .files
                .downloads
                .save(&folder, &name, &bytes, || *stopped.borrow())
        })
        .await
        .map_err(|_| Failure::Storage)??;
        Ok(json!({"name":saved}).to_string().into())
    }
}

/// Reset the deadline as the HTTP client takes each piece. Only the numbers cross the channel.
async fn upload(
    request: RequestBuilder,
    bytes: Vec<u8>,
    progress: impl Fn(usize) + Send + 'static,
) -> Result<Response, Failure> {
    let size = bytes.len();
    let mut bytes = axum::body::Bytes::from(bytes);
    let (moved, mut position) = tokio::sync::watch::channel(0);
    let chunks = std::iter::from_fn(move || {
        if bytes.is_empty() {
            return None;
        }
        let chunk = bytes.split_to(bytes.len().min(64 * 1024));
        moved.send_replace(size - bytes.len());
        Some(Ok::<_, std::io::Error>(chunk))
    });
    let body = reqwest::Body::wrap_stream(futures_util::stream::iter(chunks));
    let answer = request
        .header(header::CONTENT_LENGTH, size)
        .body(body)
        .send();
    tokio::pin!(answer);
    let mut sent = 0;
    let mut last = tokio::time::Instant::now();
    loop {
        let wait = if sent == size { PROCESSING } else { IDLE };
        tokio::select! {
            biased;
            Ok(()) = position.changed(), if sent < size => {
                let first = sent == 0;
                sent = *position.borrow_and_update();
                if first || sent == size || last.elapsed() >= Duration::from_millis(200) {
                    progress(sent);
                    last = tokio::time::Instant::now();
                }
            }
            reply = &mut answer => return reply.map_err(|_| Failure::Unreachable),
            () = tokio::time::sleep(wait) => return Err(Failure::Unreachable),
        }
    }
}

async fn receive(mut response: Response, limit: usize) -> Result<Vec<u8>, Failure> {
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    let success = status == 200;
    let limit = if success { limit } else { 8192 };
    while let Some(chunk) = timeout(IDLE, response.chunk())
        .await
        .map_err(|_| Failure::Unreachable)?
        .map_err(|_| Failure::Unreachable)?
    {
        if bytes.len() + chunk.len() > limit {
            if success {
                return Err(Failure::Unreachable);
            }
            return Err(Failure::Server {
                status,
                error: None,
            });
        }
        bytes.extend_from_slice(&chunk);
    }
    if !success {
        let reply: Value = serde_json::from_slice(&bytes).unwrap_or_default();
        // A proxy can answer too. Only pass known reasons through, never arbitrary text.
        let error = reply["error"].as_str().map(|code| match code {
            "file_too_large" | "no_room" | "no_file_folder" | "file_missing"
            | "file_unavailable" | "file_trashed" | "upload_idle" | "updating" | "unavailable"
            | "busy" | "unauthorized" | "invalid_request" | "forbidden" => code.to_owned(),
            _ => "forbidden".into(),
        });
        return Err(Failure::Server { status, error });
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests;
