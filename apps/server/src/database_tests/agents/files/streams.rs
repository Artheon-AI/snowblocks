use super::{bearer, call, issue, start, transfer};
use crate::database_tests::agents::HERE;
use axum::body::{Body, Bytes, to_bytes};
use futures_util::StreamExt;
use http::{Request, header};
use serde_json::json;
use tower::Service;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_broken_download_can_restart_but_only_one_reader_gets_the_end() {
    let (_dir, door, _team, access, about) = start().await;
    let token = issue(&door, &access, &about).await;
    let bytes = format!("%PDF-{}", "x".repeat(4096));
    let saved = transfer(&door, "upload", &token, &bytes).await.json();
    let (got, failed) = call(&door, &access, "file_get", json!({"file":saved["id"]})).await;
    assert!(!failed);
    let request = async || {
        let token = bearer(&got);
        let asked = Request::post("/api/agent-files/download")
            .header(header::HOST, HERE)
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let reply = door.router.clone().call(asked).await.unwrap();
        assert_eq!(reply.status(), 200);
        assert_eq!(reply.headers()[header::CONTENT_DISPOSITION], "attachment");
        assert_eq!(reply.headers()[header::CACHE_CONTROL], "no-store");
        assert_eq!(
            reply.headers()[header::CONTENT_LENGTH],
            bytes.len().to_string()
        );
        reply.into_body()
    };
    let mut broken = request().await.into_data_stream();
    let prefix = broken.next().await.unwrap().unwrap();
    assert!(prefix.len() < bytes.len() && prefix.len() >= bytes.len() - 1024);
    drop(broken);

    let (a, b) = tokio::join!(request(), request());
    let (one, two) = tokio::join!(to_bytes(a, 8192), to_bytes(b, 8192));
    assert_ne!(one.is_ok(), two.is_ok());
    assert_eq!(one.or(two).unwrap(), bytes);
    assert_eq!(
        transfer(&door, "download", bearer(&got), "").await.status,
        401
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_broken_upload_and_a_refused_size_leave_the_pass_and_no_partial_content() {
    let (dir, door, team, access, about) = start().await;
    let token = issue(&door, &access, &about).await;
    let send = async |body: Body| {
        let asked = Request::post("/api/agent-files/upload")
            .header(header::HOST, HERE)
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(body)
            .unwrap();
        door.send(asked).await
    };
    let broken = Body::from_stream(futures_util::stream::iter([
        Ok(Bytes::from_static(b"start")),
        Err(std::io::Error::other("broke")),
    ]));
    assert!(!send(broken).await.status.is_success());
    let too_large = Body::from_stream(futures_util::stream::iter(
        std::iter::repeat_n(Bytes::from(vec![0; 1024 * 1024]), 26).map(Ok::<_, std::io::Error>),
    ));
    assert_eq!(send(too_large).await.status, 413);
    assert_eq!(
        dir.path()
            .join(team.workspace.to_string())
            .read_dir()
            .unwrap()
            .count(),
        0
    );
    assert_eq!(send(Body::empty()).await.status, 200);
    let (reply, failed) = call(&door, &access, "file_get", json!({"file":"Offer.pdf"})).await;
    assert!(!failed);
    assert_eq!(reply["written"]["text"], "");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_complete_utf8_is_text_and_clipping_counts_characters() {
    let (_dir, door, _team, access, about) = start().await;
    let text = format!("!{}tail", "🦦".repeat(19999));
    let token = issue(&door, &access, &about).await;
    let saved = transfer(&door, "upload", &token, &text).await.json();
    let (got, failed) = call(&door, &access, "file_get", json!({"file":saved["id"]})).await;
    assert!(!failed);
    assert_eq!(got["characters"], 20004);
    assert_eq!(got["shown"], 20000);
    assert_eq!(got["written"]["text"], text.strip_suffix("tail").unwrap());
    assert_eq!(
        transfer(&door, "download", bearer(&got), "").await.body,
        text
    );

    let token = issue(&door, &access, &about).await;
    let mut invalid = text.into_bytes();
    invalid.push(255);
    let asked = Request::post("/api/agent-files/upload")
        .header(header::HOST, HERE)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::from(invalid))
        .unwrap();
    let saved = door.send(asked).await.json();
    let (got, failed) = call(&door, &access, "file_get", json!({"file":saved["id"]})).await;
    assert!(!failed && got["written"]["text"].is_null() && got["sh"].is_string());
}
