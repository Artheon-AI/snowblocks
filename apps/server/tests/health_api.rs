#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]

use std::collections::HashMap;
use std::fmt::Write as _;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use serde_json::Value;
use snowblocks_local::levels::API_LEVEL;
use snowblocks_server::{
    BindError, CODE, DEFAULT_HOST, DEFAULT_PORT, ServerConfig, bind, openapi_json,
};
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
    // Both levels start at 1. Whoever raises one changes it here too, and the clients follow.
    let expected = serde_json::json!({
        "status": "ok", "api_level": 3, "oldest_client_level": 3, "code": CODE,
    });
    assert_eq!(parsed, expected);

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
    for field in ["status", "api_level", "oldest_client_level"] {
        assert!(
            required.iter().any(|known| known == field),
            "HealthResponse must require `{field}`: {schema}"
        );
    }
}

/// The help of `snowblocks api` shows this line, and it is all that tells one operation from another.
#[test]
fn every_operation_says_in_one_line_what_it_does() {
    let doc: Value = serde_json::from_str(&openapi_json().expect("render")).expect("parse");
    let paths = doc["paths"].as_object().expect("paths");
    let operations = paths
        .values()
        .flat_map(|methods| methods.as_object().expect("methods").values());
    let missing: Vec<_> = operations
        .filter(|operation| {
            !operation["summary"]
                .as_str()
                .is_some_and(|line| line.ends_with('.') && !line.contains('\n'))
        })
        .map(|operation| operation["operationId"].as_str().expect("an ID"))
        .collect();
    assert!(
        missing.is_empty(),
        "Say above the handler of each of these, in one line with a full stop, \
         what it does for a person: {missing:?}"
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
    let health: Value = serde_json::from_str(split_http_response(&health).1).expect("JSON body");
    assert_eq!(health["status"], "ok");
    assert_eq!(health["api_level"], API_LEVEL, "Also without a database");
    server.abort();
}

/// Sends one request with exact headers and returns the head and body.
async fn send(addr: SocketAddr, method: &str, path: &str, headers: &[(&str, &str)]) -> String {
    let mut request = format!("{method} {path} HTTP/1.1\r\nConnection: close\r\n");
    for (name, value) in headers {
        let _ = write!(request, "{name}: {value}\r\n");
    }
    request.push_str("\r\n");
    let mut stream = TcpStream::connect(addr).await.expect("connect");
    stream.write_all(request.as_bytes()).await.expect("write");
    let mut response = String::new();
    stream.read_to_string(&mut response).await.expect("read");
    response
}

#[test]
fn public_origin_accepts_only_what_a_browser_sends() {
    for valid in [
        "https://snowblocks.example.com",
        "https://north.localhost:8443",
        "https://xn--bcher-kva.example",
        "https://203.0.113.24",
    ] {
        assert!(
            config_from(&[("SNOWBLOCKS_PUBLIC_ORIGIN", valid)]).is_ok(),
            "{valid}"
        );
    }
    for invalid in [
        "",
        "http://private.example",
        "private.example",
        "https://",
        "https://private.example/",
        "https://private.example/app",
        "https://private.example:443",
        "https://private.example:08443",
        "https://private.example:0",
        "https://private.example:",
        "https://Private.example",
        "https://*.private.example",
        "https://user@private.example",
        "https://private.example?x",
        "https://private.example.",
        "https://-private.example",
        "https://a.private.example,https://b.private.example",
        "https://127.0.0.1",
        "https://0.0.0.0",
        // No certificate authority gives one without port 80 or 443.
        "https://203.0.113.24:8443",
        "https://203.0.113",
        "https://203.0.113.024",
        "https://3405803800",
        "https://[2001:db8::1]",
        "https://private.example\r\n",
    ] {
        let message = config_from(&[("SNOWBLOCKS_PUBLIC_ORIGIN", invalid)])
            .expect_err(invalid)
            .to_string();
        assert!(message.contains("SNOWBLOCKS_PUBLIC_ORIGIN") && !message.contains("private"));
    }
}

/// In a container only Docker decides who comes near the port, so the server takes whatever it leads
/// there. That changes nothing about the addresses it answers at.
#[tokio::test]
async fn in_compose_it_listens_where_docker_leads_people() {
    let compose = ("SNOWBLOCKS_RUNS_IN", "compose");
    let listens = |pairs: &[_]| config_from(pairs).map(|config| config.socket_addr().to_string());
    assert_eq!(listens(&[]), Ok("127.0.0.1:3001".to_owned()));
    assert_eq!(listens(&[compose]), Ok("0.0.0.0:3001".to_owned()));
    let another = ("SNOWBLOCKS_PORT", "3080");
    assert_eq!(listens(&[compose, another]), Ok("0.0.0.0:3080".to_owned()));
    for unknown in ["", "Compose", "kubernetes"] {
        let error = listens(&[("SNOWBLOCKS_RUNS_IN", unknown)]).expect_err(unknown);
        assert!(error.to_string().contains("SNOWBLOCKS_RUNS_IN"), "{error}");
    }

    let config = config_from(&[compose]).expect("config");
    let bound = bind(&config.with_ephemeral_port()).await.expect("bind");
    let port = bound.local_addr().port();
    tokio::spawn(bound.serve(std::future::pending()));
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    for (host, status) in [("127.0.0.1:3001", 200), ("snowblocks:3001", 421)] {
        let raw = send(addr, "GET", "/api/health", &[("Host", host)]).await;
        assert!(raw.starts_with(&format!("HTTP/1.1 {status}")), "{raw}");
    }
}

/// Docker asks this, because nothing else in the image could.
#[tokio::test]
async fn it_says_whether_the_server_beside_it_is_ready() {
    let addr = serve(config_from(&[]).expect("config")).await;
    let port = addr.port().to_string();
    let beside = config_from(&[("SNOWBLOCKS_PORT", &port)]).expect("config");
    let error = snowblocks_server::ready(&beside)
        .await
        .expect_err("no database");
    assert!(error.to_string().contains("needs_attention"), "{error}");

    let nobody = TcpListener::bind((DEFAULT_HOST, 0)).await.expect("bind");
    let port = nobody.local_addr().expect("address").port().to_string();
    drop(nobody);
    let beside = config_from(&[("SNOWBLOCKS_PORT", &port)]).expect("config");
    assert!(snowblocks_server::ready(&beside).await.is_err());
}

/// Runs a server until the test ends.
async fn serve(config: ServerConfig) -> SocketAddr {
    let bound = bind(&config.with_ephemeral_port()).await.expect("bind");
    let addr = bound.local_addr();
    assert!(addr.ip().is_loopback());
    tokio::spawn(bound.serve(std::future::pending()));
    addr
}

const PUBLIC: (&str, &str) = ("SNOWBLOCKS_PUBLIC_ORIGIN", "https://north.example.com");

#[tokio::test]
async fn answers_only_at_loopback_and_the_configured_host() {
    for public in [false, true] {
        let settings: &[_] = if public { &[PUBLIC] } else { &[] };
        let addr = serve(config_from(settings).expect("config")).await;
        let own = addr.to_string();
        for (host, known) in [
            (own.as_str(), true),
            ("north.example.com", public),
            ("north.example.com:8443", false),
            ("south.example.com", false),
            ("north.example.com.evil.example", false),
        ] {
            let headers = [("Host", host), ("X-Forwarded-Host", "north.example.com")];
            let raw = send(addr, "GET", "/api/health", &headers).await;
            let expected = if known { "200" } else { "421" };
            assert!(
                raw.starts_with(&format!("HTTP/1.1 {expected}")),
                "{host}: {raw}"
            );
            assert!(known || !raw.contains("north.example.com"), "{raw}");
            // Strangers do not learn which version runs, and so which faults it has.
            assert_eq!(raw.contains(CODE), known && !public, "{host}: {raw}");
            // Their clients still have to know whether they fit.
            let level = format!(r#""api_level":{API_LEVEL}"#);
            assert_eq!(raw.contains(&level), known, "{host}: {raw}");
        }
        let doubled = [("Host", own.as_str()), ("Host", "south.example.com")];
        let raw = send(addr, "GET", "/api/health", &doubled).await;
        assert!(!raw.starts_with("HTTP/1.1 200"), "{raw}");
    }
}

/// Caddy asks for each name before it gets a certificate, also for the address itself.
#[tokio::test]
async fn a_proxy_gets_certificates_only_for_the_addresses_of_the_instance() {
    let settings = [("SNOWBLOCKS_PUBLIC_ORIGIN", "https://203.0.113.24")];
    let addr = serve(config_from(&settings).expect("config")).await;
    let own = addr.to_string();
    let stranger = ("X-Forwarded-For", "198.51.100.7");
    for (query, headers, status) in [
        ("?domain=203.0.113.24", vec![("Host", &*own)], 204),
        ("?domain=crm.example.com", vec![("Host", &*own)], 404),
        ("?domain=", vec![("Host", &*own)], 404),
        ("", vec![("Host", &*own)], 404),
        // Whoever comes through the proxy learns nothing, whatever host they name.
        ("?domain=203.0.113.24", vec![("Host", "203.0.113.24")], 404),
        ("?domain=203.0.113.24", vec![("Host", &*own), stranger], 404),
    ] {
        let path = format!("/api/address/certificate{query}");
        let raw = send(addr, "GET", &path, &headers).await;
        assert!(
            raw.starts_with(&format!("HTTP/1.1 {status}")),
            "{query} {headers:?}: {raw}"
        );
    }
}

#[tokio::test]
async fn refuses_requests_from_other_pages_at_the_public_origin() {
    let addr = serve(config_from(&[PUBLIC]).expect("config")).await;
    let own = addr.to_string();
    let public = "north.example.com";
    // Without a database a trusted request reaches 503. Others stop at 400.
    for (host, origin, site, status) in [
        (public, "https://north.example.com", "same-origin", "503"),
        (public, "http://north.example.com", "same-origin", "400"),
        (public, "https://south.example.com", "same-site", "400"),
        (public, "https://north.example.com", "cross-site", "400"),
        (public, "null", "same-origin", "400"),
        (&own, "https://north.example.com", "same-origin", "400"),
    ] {
        let headers = [
            ("Host", host),
            ("Origin", origin),
            ("Sec-Fetch-Site", site),
            ("Content-Type", "application/json"),
            ("Content-Length", "0"),
        ];
        let raw = send(addr, "POST", "/api/sessions", &headers).await;
        assert!(
            raw.starts_with(&format!("HTTP/1.1 {status}")),
            "{origin}: {raw}"
        );
        assert!(raw.contains("cache-control: no-store"), "{raw}");
    }
}

#[tokio::test]
async fn serves_a_built_client_beside_the_api() {
    let dir = std::env::temp_dir().join(format!("snowblocks-client-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("assets")).expect("create client");
    std::fs::write(dir.join("index.html"), "synthetic client").expect("write page");
    std::fs::write(dir.join("assets/app-1.js"), "synthetic script").expect("write asset");
    let settings = [("SNOWBLOCKS_WEB_DIR", dir.to_str().expect("path"))];
    let addr = serve(config_from(&settings).expect("config")).await;
    let own = addr.to_string();
    let place = "/instances/one/workspaces/two";
    for (path, status, cache, body) in [
        ("/", "200", "no-cache", "synthetic client"),
        (place, "200", "no-cache", "synthetic client"),
        ("/assets/app-1.js", "200", "immutable", "synthetic script"),
        ("/assets/app-0.js", "404", "no-cache", ""),
        ("/api/missing", "404", "no-cache", ""),
    ] {
        let raw = send(addr, "GET", path, &[("Host", &own)]).await;
        let (head, content) = split_http_response(&raw);
        assert!(
            head.starts_with(&format!("HTTP/1.1 {status}")),
            "{path}: {head}"
        );
        assert!(head.contains(cache), "{path}: {head}");
        assert!(head.contains("frame-ancestors 'none'"), "{path}: {head}");
        assert_eq!(content, body, "{path}");
    }
    let outside = "/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/etc/hosts";
    let raw = send(addr, "GET", outside, &[("Host", &own)]).await;
    assert!(!raw.contains("localhost"), "{raw}");

    let plain = serve(config_from(&[]).expect("config")).await;
    let raw = send(plain, "GET", "/", &[("Host", &plain.to_string())]).await;
    assert!(raw.starts_with("HTTP/1.1 404"), "{raw}");

    std::fs::remove_dir_all(&dir).expect("remove client");
    let missing = config_from(&settings).expect("config");
    let Err(error) = bind(&missing.with_ephemeral_port()).await else {
        panic!("a missing client must stop startup");
    };
    assert!(error.to_string().contains("just web-build"), "{error}");
}

/// What an update writes while it works, see `progress.rs` of `snowblocks-setup`.
#[tokio::test]
async fn an_update_keeps_everybody_out() {
    let file = std::env::temp_dir().join(format!("snowblocks-update-{}", std::process::id()));
    let place = file.to_str().expect("a path");
    let config = config_from(&[("SNOWBLOCKS_UPDATE", place)]).expect("config");
    let bound = bind(&config.with_ephemeral_port()).await.expect("bind");
    let addr = bound.local_addr();
    let server = tokio::spawn(bound.serve(std::future::pending()));
    let ask = async |path: &str| send_http_get(addr, path, None).await;
    // Nothing here has a database, so what differs is who says no and how it is called.
    let open = async || {
        let raw = ask("/api/readiness").await;
        assert!(raw.ends_with(r#"{"status":"needs_attention"}"#), "{raw}");
        let raw = ask("/api/claim").await;
        assert!(raw.starts_with("HTTP/1.1 405 "), "{raw}");
    };
    open().await;
    std::fs::write(&file, r#"{"stage":"updated","closed":false}"#).expect("write");
    open().await;
    // Whatever cannot be read may be an update that stopped halfway.
    for text in [r#"{"stage":"copying","closed":true}"#, "{}", ""] {
        std::fs::write(&file, text).expect("write");
        let raw = ask("/api/readiness").await;
        assert!(raw.starts_with("HTTP/1.1 503 "), "{raw}");
        let expected = r#"{"status":"updating","database":"needs_attention"}"#;
        assert!(raw.ends_with(expected), "{raw}");
        // What an agent saves would be lost as well, and a renewed access most of all: the old one
        // is used up, and the version that comes back does not know the new one.
        for path in [
            "/api/claim",
            "/api/address/domain",
            "/api/nothing",
            "/mcp",
            "/oauth/authorize",
            "/oauth/register",
            "/oauth/token",
        ] {
            let raw = ask(path).await;
            assert!(raw.starts_with("HTTP/1.1 503 "), "{path}: {raw}");
            assert!(raw.ends_with(r#"{"error":"unavailable"}"#), "{path}: {raw}");
        }
        let raw = ask("/api/health").await;
        assert!(raw.starts_with("HTTP/1.1 200 "), "{raw}");
    }
    std::fs::remove_file(&file).expect("remove");
    open().await;
    server.abort();
}
