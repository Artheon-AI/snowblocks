#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]

use std::collections::HashMap;
use std::fmt::Write as _;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use serde_json::Value;
use snowblocks_server::{BindError, DEFAULT_HOST, DEFAULT_PORT, ServerConfig, bind, openapi_json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

fn config_from(pairs: &[(&str, &str)]) -> Result<ServerConfig, snowblocks_server::ConfigError> {
    let map: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    ServerConfig::from_vars(|key| map.get(key).cloned())
}

async fn send_http_get(addr: SocketAddr, path: &str, origin: Option<&str>) -> String {
    let mut stream = TcpStream::connect(addr)
        .await
        .expect("connect to bound loopback server");

    let mut request = format!("GET {path} HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n");
    if let Some(origin) = origin {
        let _ = write!(request, "Origin: {origin}\r\n");
    }
    request.push_str("\r\n");

    stream
        .write_all(request.as_bytes())
        .await
        .expect("write HTTP request");

    let mut response = String::new();
    stream
        .read_to_string(&mut response)
        .await
        .expect("read HTTP response");
    response
}

fn split_http_response(raw: &str) -> (&str, &str) {
    raw.split_once("\r\n\r\n")
        .expect("HTTP response should contain header/body separator")
}

#[tokio::test]
async fn health_endpoint_returns_ok_status_on_loopback() {
    let config = config_from(&[])
        .expect("loopback config")
        .with_ephemeral_port();
    let bound = bind(&config).await.expect("bind loopback server");
    let addr = bound.local_addr();
    assert!(addr.ip().is_loopback());
    assert_ne!(addr.port(), 0);

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let server_task = tokio::spawn(async move {
        bound
            .serve(async {
                let _ = shutdown_rx.await;
            })
            .await
    });

    let raw = send_http_get(addr, "/api/health", None).await;
    let (headers, body) = split_http_response(&raw);
    assert!(
        headers.starts_with("HTTP/1.1 200 OK\r\n"),
        "expected 200 OK, got headers:\n{headers}"
    );
    assert!(
        headers
            .to_ascii_lowercase()
            .contains("cache-control: no-store"),
        "health response must disable HTTP caching, got headers:\n{headers}"
    );
    let parsed: Value = serde_json::from_str(body).expect("valid JSON health payload");
    assert_eq!(parsed, serde_json::json!({ "status": "ok" }));

    let _ = shutdown_tx.send(());
    server_task
        .await
        .expect("server task should join")
        .expect("server should shut down cleanly");
}

#[test]
fn openapi_document_declares_get_health_with_required_status() {
    let json_text = openapi_json().expect("render OpenAPI JSON");
    let doc: Value = serde_json::from_str(&json_text).expect("parse OpenAPI JSON");

    assert_eq!(
        doc["paths"]["/api/health"]["get"]["operationId"],
        "getHealth"
    );

    let schema = &doc["components"]["schemas"]["HealthResponse"];
    assert_eq!(schema["type"], "object");
    let required = schema["required"]
        .as_array()
        .expect("HealthResponse.required should be an array");
    assert!(
        required.iter().any(|field| field == "status"),
        "HealthResponse must require `status`: {schema}"
    );
}

#[test]
fn config_validates_loopback_target_and_rejects_invalid_inputs() {
    for (key, value) in [
        ("SNOWBLOCKS_PORT", "0"),
        ("SNOWBLOCKS_WEB_PORT", "0"),
        ("SNOWBLOCKS_ALLOWED_ORIGINS", "http://*"),
        ("SNOWBLOCKS_ALLOWED_ORIGINS", "http://localhost:dummy"),
        ("SNOWBLOCKS_ALLOWED_ORIGINS", "http://private@localhost"),
        ("SNOWBLOCKS_ALLOWED_ORIGINS", "http://localhost?private"),
        ("SNOWBLOCKS_HOST", "private"),
    ] {
        let message = config_from(&[(key, value)])
            .expect_err("invalid config")
            .to_string();
        assert!(message.contains(key) && !message.contains("private"));
    }

    let defaults = config_from(&[]).expect("default config should succeed");
    assert_eq!(defaults.socket_addr().ip(), DEFAULT_HOST);
    assert_eq!(defaults.socket_addr().port(), DEFAULT_PORT);

    let ipv6 = config_from(&[("SNOWBLOCKS_HOST", "::1"), ("SNOWBLOCKS_PORT", "4123")])
        .expect("IPv6 loopback should succeed");
    assert_eq!(ipv6.socket_addr().ip(), IpAddr::V6(Ipv6Addr::LOCALHOST));
    assert_eq!(ipv6.socket_addr().port(), 4123);

    assert!(
        config_from(&[("SNOWBLOCKS_HOST", "0.0.0.0")]).is_err(),
        "non-loopback wildcard host must be rejected"
    );
    assert!(
        config_from(&[("SNOWBLOCKS_HOST", "not-an-ip")]).is_err(),
        "malformed host must be rejected"
    );
    assert!(
        config_from(&[("SNOWBLOCKS_PORT", "not-a-port")]).is_err(),
        "malformed port must be rejected"
    );
    assert!(
        config_from(&[("SNOWBLOCKS_ALLOWED_ORIGINS", "*")]).is_err(),
        "wildcard CORS origin must be rejected"
    );
}

#[tokio::test]
async fn cors_allows_loopback_and_tauri_origins_and_rejects_untrusted_origin() {
    let config = config_from(&[("SNOWBLOCKS_WEB_PORT", "5179")])
        .expect("config with custom web port")
        .with_ephemeral_port();
    let bound = bind(&config).await.expect("bind loopback server");
    let addr = bound.local_addr();

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let server_task = tokio::spawn(async move {
        bound
            .serve(async {
                let _ = shutdown_rx.await;
            })
            .await
    });

    for allowed in [
        "http://127.0.0.1:5179",
        "http://localhost:5179",
        "tauri://localhost",
        "http://tauri.localhost",
    ] {
        let raw = send_http_get(addr, "/api/health", Some(allowed)).await;
        let (headers, _) = split_http_response(&raw);
        let expected_header = format!("access-control-allow-origin: {allowed}");
        assert!(
            headers.to_ascii_lowercase().contains(&expected_header),
            "expected CORS allow header for {allowed}, got:\n{headers}"
        );
    }

    let raw = send_http_get(addr, "/api/health", Some("https://untrusted.example")).await;
    let (headers, _) = split_http_response(&raw);
    assert!(
        !headers
            .to_ascii_lowercase()
            .contains("access-control-allow-origin:"),
        "untrusted origin must not receive CORS allow header:\n{headers}"
    );

    let _ = shutdown_tx.send(());
    server_task
        .await
        .expect("server task should join")
        .expect("server should shut down cleanly");
}

#[tokio::test]
async fn bind_reports_occupied_port_clearly_and_alternate_port_succeeds() {
    let blocker = TcpListener::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0))
        .await
        .expect("bind blocker listener");
    let occupied_port = blocker.local_addr().expect("blocker addr").port();

    let occupied_config = config_from(&[("SNOWBLOCKS_PORT", &occupied_port.to_string())])
        .expect("occupied port config");
    let Err(err) = bind(&occupied_config).await else {
        panic!("binding an occupied port must fail");
    };

    assert!(
        matches!(err, BindError::PortInUse { addr, .. } if addr.port() == occupied_port),
        "expected PortInUse error for port {occupied_port}, got: {err}"
    );
    let message = err.to_string();
    assert!(
        message.contains(&occupied_port.to_string()) && message.contains("SNOWBLOCKS_PORT"),
        "error should name occupied port and SNOWBLOCKS_PORT: {message}"
    );

    let alternate_config = config_from(&[])
        .expect("alternate port config")
        .with_ephemeral_port();
    let alternate = bind(&alternate_config)
        .await
        .expect("alternate port should bind cleanly");
    assert_ne!(alternate.local_addr().port(), occupied_port);

    drop(blocker);
}

#[tokio::test]
async fn missing_database_keeps_health_available_but_blocks_setup() {
    let config = config_from(&[])
        .expect("loopback config")
        .with_ephemeral_port();
    let bound = bind(&config).await.expect("bind loopback server");
    let addr = bound.local_addr();
    let server = tokio::spawn(bound.serve(std::future::pending()));
    let response = send_http_get(addr, "/api/readiness", None).await;
    let (headers, body) = split_http_response(&response);
    assert!(headers.starts_with("HTTP/1.1 503"), "{headers}");
    assert!(headers.to_ascii_lowercase().contains("x-request-id: "));
    assert!(
        headers
            .to_ascii_lowercase()
            .contains("cache-control: no-store")
    );
    assert_eq!(body, r#"{"status":"needs_attention"}"#);
    let health = send_http_get(addr, "/api/health", None).await;
    assert_eq!(split_http_response(&health).1, r#"{"status":"ok"}"#);
    server.abort();
}
