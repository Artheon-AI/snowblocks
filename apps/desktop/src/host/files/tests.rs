//! A real host with a private vault, talking over HTTP to a local instance.
use super::*;
use axum::body::{Body, Bytes, to_bytes};
use axum::extract::Request;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use keyring_core::{Entry, mock};
use snowblocks_local::levels::API_LEVEL;
use std::sync::{Arc, Mutex};
use tauri::ipc::InvokeResponseBody;

const ID: &str = "11111111-2222-4333-8444-555555555555";
const FILE: &str = "22222222-2222-4333-8444-555555555555";
const UPLOAD: &str = "/api/workspaces/11111111-2222-4333-8444-555555555555/files/upload";
const DOWNLOAD: &str = "/api/workspaces/11111111-2222-4333-8444-555555555555/files/download";

fn workspace() -> Value {
    json!({"workspace_id":ID,"actor":{"instance_id":ID,"account_id":FILE},"membership_id":FILE})
}

struct Desk {
    host: Host,
    connection: String,
    folder: tempfile::TempDir,
    instance: Arc<Mutex<String>>,
}

async fn desk(router: Router) -> Desk {
    let instance = Arc::new(Mutex::new(ID.to_owned()));
    let at = instance.clone();
    let router = router
        .route(
            "/api/health",
            get(|| async {
                Json(json!({"status":"ok","api_level":API_LEVEL,"oldest_client_level":1}))
            }),
        )
        .route(
            "/api/readiness",
            get(move || async move {
                Json(json!({"status":"claimed","instance_id":*at.lock().unwrap()}))
            }),
        );
    let listening = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listening.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listening, router).await });
    let vault: Arc<keyring_core::CredentialStore> = mock::Store::new().unwrap();
    let folder = tempfile::tempdir().unwrap();
    let host = Host::new(
        vault.clone(),
        "test",
        &folder.path().join("settings"),
        None,
        |_| Ok(()),
    )
    .unwrap();
    host.connect(&address, None).await.unwrap();
    let connection = host.connections().connections[0].id.clone();
    Entry::new_in_store(&vault, "test", &format!("{ID}@{address}"))
        .unwrap()
        .set_password("private")
        .unwrap();
    Desk {
        host,
        connection,
        folder,
        instance,
    }
}

impl Desk {
    async fn save(&self) -> Result<InvokeResponseBody, Failure> {
        self.host
            .fetch_file(
                &self.connection,
                &workspace(),
                FILE,
                ID,
                Some((self.folder.path().to_owned(), "offer.pdf".into())),
            )
            .await
    }

    fn nothing_saved(&self) {
        assert_eq!(
            std::fs::read_dir(self.folder.path()).unwrap().count(),
            1,
            "only settings"
        );
    }
}

fn digest(bytes: &[u8]) -> String {
    format!(
        "sha-256=:{}:",
        BASE64_STANDARD.encode(Sha256::digest(bytes))
    )
}

#[tokio::test]
async fn the_page_gets_only_the_upload_id_or_the_verified_bytes() {
    let desk = desk(
        Router::new()
            .route(
                UPLOAD,
                post(|req: Request| async {
                    assert_eq!(req.headers()["authorization"], "Bearer private");
                    assert_eq!(req.headers()["content-type"], "application/octet-stream");
                    assert_eq!(
                        req.headers()["snowblocks-workspace"],
                        workspace().to_string()
                    );
                    assert_eq!(
                        to_bytes(req.into_body(), 4).await.unwrap(),
                        &[255, 0, 9][..]
                    );
                    Json(json!({"upload":FILE,"token":"private"}))
                }),
            )
            .route(
                DOWNLOAD,
                post(|req: Request| async {
                    assert_eq!(req.headers()["authorization"], "Bearer private");
                    let body: Value =
                        serde_json::from_slice(&to_bytes(req.into_body(), 1024).await.unwrap())
                            .unwrap();
                    assert_eq!(body, json!({"workspace":workspace(),"id":FILE}));
                    (
                        [("content-digest", digest(&[255, 0, 9]))],
                        vec![255u8, 0, 9],
                    )
                }),
            ),
    )
    .await;
    let sent = desk
        .host
        .send_file(&desk.connection, &workspace(), ID, &[255, 0, 9], |_| {})
        .await
        .unwrap();
    assert_eq!(sent, json!({"upload":FILE}));
    let preview = desk
        .host
        .fetch_file(&desk.connection, &workspace(), FILE, FILE, None)
        .await
        .unwrap();
    let InvokeResponseBody::Raw(bytes) = preview else {
        panic!("text instead of content")
    };
    assert_eq!(bytes, [255, 0, 9]);
    desk.nothing_saved();
    let saved: Value = desk.save().await.unwrap().deserialize().unwrap();
    assert_eq!(saved, json!({"name":"offer.pdf"}));
    assert_eq!(
        std::fs::read(desk.folder.path().join("offer.pdf")).unwrap(),
        bytes
    );
}

#[tokio::test]
async fn only_the_connected_instance_can_receive_a_file_request() {
    let calls = Arc::new(Mutex::new(Vec::new()));
    let seen = calls.clone();
    let desk = desk(Router::new().fallback(move |req: Request| async move {
        seen.lock().unwrap().push(req.uri().clone());
        http::StatusCode::NOT_FOUND
    }))
    .await;
    let host = &desk.host;
    let fetch = |connection, context, file| host.fetch_file(connection, context, file, ID, None);
    let place = workspace();
    let mut other = place.clone();
    other["workspace_id"] = json!("../../sessions");
    for answer in [
        fetch("http://127.0.0.1:1", &place, FILE).await,
        fetch(&desk.connection, &other, FILE).await,
        fetch(&desk.connection, &place, "../x").await,
    ] {
        assert_eq!(answer.unwrap_err(), Failure::Blocked);
    }
    *desk.instance.lock().unwrap() = FILE.to_owned();
    assert_eq!(desk.save().await.unwrap_err(), Failure::Blocked);
    assert!(calls.lock().unwrap().is_empty());
    desk.nothing_saved();
}

#[tokio::test]
async fn bad_content_and_an_ended_session_never_become_a_download() {
    for (response, reason) in [
        ("no checksum".into_response(), Failure::Unreachable),
        (
            ([("content-digest", digest(b"good"))], "wrong").into_response(),
            Failure::Unreachable,
        ),
        (
            (
                http::StatusCode::NOT_FOUND,
                Json(json!({"error":"file_unavailable","token":"private"})),
            )
                .into_response(),
            Failure::Server {
                status: 404,
                error: Some("file_unavailable".into()),
            },
        ),
        (
            (http::StatusCode::TEMPORARY_REDIRECT, [("location", UPLOAD)]).into_response(),
            Failure::Server {
                status: 307,
                error: None,
            },
        ),
    ] {
        let reply = Arc::new(Mutex::new(Some(response)));
        let desk = desk(Router::new().route(
            DOWNLOAD,
            post(move || async move { reply.lock().unwrap().take().unwrap() }),
        ))
        .await;
        assert_eq!(desk.save().await.unwrap_err(), reason);
        desk.nothing_saved();
    }
}

#[tokio::test]
async fn a_stop_before_a_transfer_or_in_the_middle_saves_nothing() {
    let started = Arc::new(tokio::sync::Notify::new());
    let signal = started.clone();
    let desk = desk(Router::new().route(
        DOWNLOAD,
        post(move || async move {
            let body = Body::from_stream(
                futures_util::stream::once(async move {
                    signal.notify_one();
                    Ok::<_, std::io::Error>(Bytes::from_static(b"first"))
                })
                .chain(futures_util::stream::pending()),
            );
            ([("content-digest", digest(b"first"))], body)
        }),
    ))
    .await;
    desk.host.stop_file(ID);
    assert_eq!(desk.save().await.unwrap_err(), Failure::Stopped);
    let (result, ()) = tokio::join!(desk.save(), async {
        timeout(Duration::from_secs(10), started.notified())
            .await
            .unwrap();
        assert_eq!(desk.save().await.unwrap_err(), Failure::Blocked);
        desk.host.stop_file(ID);
    });
    assert_eq!(result.unwrap_err(), Failure::Stopped);
    desk.nothing_saved();
}

#[tokio::test]
async fn a_full_file_moves_both_ways_even_when_each_takes_over_thirty_seconds() {
    // Enough to fill the socket buffers. Pause at each MiB on the receiving and sending end.
    const STEP: usize = 1024 * 1024;
    const PAUSE: Duration = Duration::from_millis(1300);
    let bytes = Bytes::from((0..=255).cycle().take(FILE_LIMIT).collect::<Vec<u8>>());
    let up = bytes.clone();
    let down = bytes.clone();
    let desk = desk(
        Router::new()
            .route(
                UPLOAD,
                post(move |req: Request| async move {
                    let mut chunks = req.into_body().into_data_stream();
                    let mut read = 0;
                    while let Some(chunk) = chunks.next().await {
                        let chunk = chunk.unwrap();
                        let next = read + chunk.len();
                        assert_eq!(up[read..next], chunk[..]);
                        if next / STEP > read / STEP {
                            tokio::time::sleep(PAUSE).await;
                        }
                        read = next;
                    }
                    assert_eq!(read, FILE_LIMIT);
                    Json(json!({"upload":FILE}))
                }),
            )
            .route(
                DOWNLOAD,
                post(move || async move {
                    let checksum = digest(&down);
                    let chunks = futures_util::stream::unfold(down, |mut remaining| async move {
                        if remaining.is_empty() {
                            return None;
                        }
                        tokio::time::sleep(PAUSE).await;
                        Some((
                            Ok::<_, std::io::Error>(remaining.split_to(STEP.min(remaining.len()))),
                            remaining,
                        ))
                    });
                    ([("content-digest", checksum)], Body::from_stream(chunks))
                }),
            ),
    )
    .await;
    let progress = Arc::new(Mutex::new(Vec::new()));
    let sent = progress.clone();
    let place = workspace();
    let upload = desk
        .host
        .send_file(&desk.connection, &place, FILE, &bytes, move |n| {
            sent.lock().unwrap().push(n);
        });
    let (sent, saved) = tokio::join!(upload, desk.save());
    assert_eq!(sent.unwrap(), json!({"upload":FILE}));
    saved.unwrap();
    let progress = progress.lock().unwrap();
    assert!(progress.len() > 1 && progress.windows(2).all(|p| p[0] < p[1]));
    assert_eq!(progress.last(), Some(&FILE_LIMIT));
    assert_eq!(
        std::fs::read(desk.folder.path().join("offer.pdf")).unwrap(),
        bytes
    );
}

#[tokio::test]
async fn neither_direction_takes_an_extra_byte() {
    let extra = vec![0; FILE_LIMIT + 1];
    let desk = desk(Router::new().route(
        DOWNLOAD,
        post(move || async move { ([("content-digest", digest(&extra))], extra) }),
    ))
    .await;
    assert_eq!(desk.save().await.unwrap_err(), Failure::Unreachable);
    desk.nothing_saved();
    let result = desk
        .host
        .send_file(
            &desk.connection,
            &workspace(),
            ID,
            &vec![0; FILE_LIMIT + 1],
            |_| {},
        )
        .await;
    assert_eq!(
        serde_json::to_value(result.unwrap_err()).unwrap(),
        json!({"status":413,"error":"file_too_large"})
    );
}

#[tokio::test]
async fn a_broken_body_cannot_leave_a_partial_file() {
    let desk = desk(Router::new().route(
        DOWNLOAD,
        post(|| async {
            let chunks = futures_util::stream::iter([
                Ok(Bytes::from_static(b"first")),
                Err(std::io::Error::other("line lost")),
            ]);
            (
                [("content-digest", digest(b"first"))],
                Body::from_stream(chunks),
            )
        }),
    ))
    .await;
    assert_eq!(desk.save().await.unwrap_err(), Failure::Unreachable);
    desk.nothing_saved();
}

#[tokio::test]
async fn stopping_an_upload_while_the_server_reads_it_is_not_a_lost_connection() {
    let started = Arc::new(tokio::sync::Notify::new());
    let signal = started.clone();
    let desk = desk(Router::new().route(
        UPLOAD,
        post(move |req: Request| async move {
            let mut chunks = req.into_body().into_data_stream();
            chunks.next().await.unwrap().unwrap();
            signal.notify_one();
            std::future::pending::<()>().await;
            drop(chunks);
        }),
    ))
    .await;
    let place = workspace();
    let bytes = vec![8; FILE_LIMIT];
    let upload = desk
        .host
        .send_file(&desk.connection, &place, ID, &bytes, |_| {});
    let (result, ()) = tokio::join!(upload, async {
        timeout(Duration::from_secs(10), started.notified())
            .await
            .unwrap();
        desk.host.stop_file(ID);
    });
    assert_eq!(
        serde_json::to_value(result.unwrap_err()).unwrap(),
        "stopped"
    );
}

#[tokio::test]
async fn a_stalled_upload_ends_but_the_server_can_work_after_the_last_byte() {
    let desk = desk(Router::new().route(
        UPLOAD,
        post(|req: Request| async {
            if req.headers()["content-length"] == "1" {
                to_bytes(req.into_body(), 1).await.unwrap();
                tokio::time::sleep(Duration::from_secs(31)).await;
            } else {
                // Hold the connection open without draining the body.
                tokio::time::sleep(Duration::from_secs(36)).await;
                // With no idle limit the whole file would still get a successful answer.
                let _ = to_bytes(req.into_body(), FILE_LIMIT).await;
            }
            Json(json!({"upload":FILE}))
        }),
    ))
    .await;
    let place = workspace();
    let bytes = vec![1; FILE_LIMIT];
    let send = |id, size| {
        desk.host
            .send_file(&desk.connection, &place, id, &bytes[..size], |_| {})
    };
    let (idle, processing) = tokio::join!(send(ID, FILE_LIMIT), send(FILE, 1));
    assert_eq!(idle.unwrap_err(), Failure::Unreachable);
    assert_eq!(processing.unwrap(), json!({"upload":FILE}));
}

#[tokio::test]
async fn the_page_never_gets_a_credential_in_place_of_an_id_or_a_reason() {
    for status in [http::StatusCode::OK, http::StatusCode::UNAUTHORIZED] {
        let desk = desk(Router::new().route(
            UPLOAD,
            post(move || async move {
                (
                    status,
                    Json(json!({"upload":"private","error":"private","token":"private"})),
                )
            }),
        ))
        .await;
        let err = desk
            .host
            .send_file(&desk.connection, &workspace(), ID, &[], |_| {})
            .await
            .unwrap_err();
        assert!(!serde_json::to_string(&err).unwrap().contains("private"));
    }
}
