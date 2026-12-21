#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]
//! A person signs in through their browser. These checks play the browser and
//! the instance, and watch what the native host accepts, sends and keeps.

use std::sync::{Arc, Mutex};

use axum::extract::{Request, State};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router, body::to_bytes};
use keyring_core::{CredentialStore, Entry, mock};
use serde_json::{Value, json};
use snowblocks_desktop::{Host, HostError, Outcome};

const ID: &str = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";
const OTHER: &str = "7c9ad3c0-1b7e-4a59-8a5e-6e1b0f3c2d22";
const TOKEN: &str = "synthetic-native-session";

#[derive(Default)]
struct Instance {
    id: Mutex<String>,
    authorize_url: Mutex<Option<String>>,
    redirect: Mutex<bool>,
    ended: Mutex<bool>,
    /// Path, authorization header and body of every request, in order.
    seen: Mutex<Vec<(String, Option<String>, Value)>>,
}

impl Instance {
    fn credentials_sent(&self) -> usize {
        let seen = self.seen.lock().expect("requests");
        seen.iter().filter(|(_, proof, _)| proof.is_some()).count()
    }
    fn paths(&self) -> Vec<String> {
        let seen = self.seen.lock().expect("requests");
        seen.iter().map(|(path, ..)| path.clone()).collect()
    }
}

async fn answer(State(instance): State<Arc<Instance>>, request: Request) -> Response {
    let path = request.uri().path().to_owned();
    let proof = request
        .headers()
        .get("authorization")
        .map(|v| v.to_str().expect("ASCII header").to_owned());
    let bytes = to_bytes(request.into_body(), 8192).await.expect("body");
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let live = proof.as_deref() == Some("Bearer synthetic-native-session")
        && !*instance.ended.lock().expect("ended");
    let had_proof = proof.is_some();
    instance
        .seen
        .lock()
        .expect("requests")
        .push((path.clone(), proof, body));
    let id = instance.id.lock().expect("id").clone();
    if *instance.redirect.lock().expect("redirect") && had_proof {
        return (
            axum::http::StatusCode::TEMPORARY_REDIRECT,
            [("location", "/api/stolen")],
        )
            .into_response();
    }
    match path.as_str() {
        "/api/readiness" if live => {
            Json(json!({"status":"signed_in","instance_id":id,"account_id":OTHER,"username":"a"}))
        }
        "/api/readiness" if had_proof => Json(json!({"status":"session_ended","instance_id":id})),
        "/api/readiness" => Json(json!({"status":"claimed","instance_id":id})),
        "/api/client-authorization" => {
            let url = instance.authorize_url.lock().expect("url").clone();
            Json(json!({"instance_id":id,
                "authorize_url": url.unwrap_or("http://127.0.0.1:5173/authorize".into())}))
        }
        "/api/client-authorization/exchange" => Json(json!({"instance_id":id,"token":TOKEN})),
        "/api/sessions" => Json(json!([{"id":"mine","current":true},{"id":"b","current":false}])),
        "/api/sessions/revoke" => {
            *instance.ended.lock().expect("ended") = true;
            return (
                axum::http::StatusCode::NO_CONTENT,
                [("set-cookie", "gone; Max-Age=0")],
            )
                .into_response();
        }
        _ => Json(json!({})),
    }
    .into_response()
}

struct Desk {
    host: Host,
    instance: Arc<Instance>,
    address: String,
    opened: Arc<Mutex<Vec<String>>>,
    store: Arc<CredentialStore>,
    dir: std::path::PathBuf,
}

impl Desk {
    fn host(&self) -> Host {
        host(&self.store, &self.dir, &self.opened)
    }
    fn link(&self) -> tauri::Url {
        let opened = self.opened.lock().expect("opened");
        tauri::Url::parse(opened.last().expect("browser opened")).expect("URL")
    }
    fn param(&self, name: &str) -> String {
        self.link()
            .query_pairs()
            .find(|(key, _)| key == name)
            .expect("parameter")
            .1
            .into_owned()
    }
    /// Return to the native listener as the browser would.
    async fn back(&self, changes: &[(&str, &str)]) -> (u16, String) {
        let state = self.param("state");
        let mut query = vec![
            ("code", "synthetic-code"),
            ("state", &state),
            ("instance", ID),
        ];
        for (key, value) in changes {
            query.retain(|(name, _)| name != key);
            if !value.is_empty() {
                query.push((key, value));
            }
        }
        let query: Vec<_> = query.iter().map(|(k, v)| format!("{k}={v}")).collect();
        let url = format!(
            "http://127.0.0.1:{}/callback?{}",
            self.param("port"),
            query.join("&")
        );
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("client");
        match client.get(url).send().await {
            Ok(reply) => {
                assert_eq!(reply.headers()["cache-control"], "no-store");
                assert_eq!(reply.headers()["referrer-policy"], "no-referrer");
                let location = reply
                    .headers()
                    .get("location")
                    .map_or("", |v| v.to_str().expect("location"));
                (reply.status().as_u16(), location.to_owned())
            }
            Err(_) => (0, String::new()),
        }
    }
    async fn status(&self, host: &Host) -> String {
        let reply = host
            .request(&self.address, "GET", "/api/readiness", None)
            .await
            .expect("readiness");
        let body: Value = serde_json::from_str(&reply.body).expect("JSON");
        body["status"].as_str().expect("status").to_owned()
    }
    async fn signed_in(&self) {
        let started = self.host.begin_sign_in(ID).await.expect("start");
        assert_eq!(self.back(&[]).await.0, 303);
        assert_eq!(
            self.host.finish_sign_in(&started.id).await,
            Outcome::Connected
        );
    }
}

fn host(
    store: &Arc<CredentialStore>,
    dir: &std::path::Path,
    opened: &Arc<Mutex<Vec<String>>>,
) -> Host {
    let opened = opened.clone();
    Host::new(store.clone(), "test", dir, None, move |url| {
        opened.lock().expect("opened").push(url.to_owned());
        Ok(())
    })
    .expect("host")
}

async fn desk() -> Desk {
    let instance = Arc::new(Instance::default());
    ID.clone_into(&mut instance.id.lock().expect("id"));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("listen");
    let address = format!("http://{}", listener.local_addr().expect("address"));
    let router = Router::new().fallback(answer).with_state(instance.clone());
    tokio::spawn(async move { axum::serve(listener, router).await });
    let store: Arc<CredentialStore> = mock::Store::new().expect("store");
    let dir = std::env::temp_dir().join(format!(
        "snowblocks-desktop-test-{}-{}",
        std::process::id(),
        address.rsplit(':').next().expect("port")
    ));
    let opened = Arc::default();
    let host = host(&store, &dir, &opened);
    host.connect(&address).await.expect("connect");
    Desk {
        host,
        instance,
        address,
        opened,
        store,
        dir,
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[tokio::test]
async fn browser_approval_signs_in_and_survives_relaunch_without_exposing_the_credential() {
    let desk = desk().await;
    assert_eq!(desk.status(&desk.host).await, "claimed");
    let started = desk.host.begin_sign_in(ID).await.expect("start");

    // The browser link carries public values only.
    let link = desk.link();
    assert_eq!(link.origin().ascii_serialization(), "http://127.0.0.1:5173");
    assert_eq!(link.path(), "/authorize");
    let mut names: Vec<_> = link.query_pairs().map(|(k, _)| k.into_owned()).collect();
    names.sort();
    assert_eq!(names, ["challenge", "instance", "port", "state"]);
    let challenge = desk.param("challenge");
    assert_eq!(
        started.check.replace(' ', "").to_lowercase(),
        challenge[..8]
    );

    let (status, location) = desk.back(&[]).await;
    assert_eq!(status, 303);
    assert_eq!(location, "http://127.0.0.1:5173/authorize?result=connected");
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    assert_eq!(desk.back(&[]).await.0, 0, "the listener must close");

    let seen = desk.instance.seen.lock().expect("requests").clone();
    let exchange = seen
        .iter()
        .find(|(path, ..)| path.ends_with("/exchange"))
        .expect("exchange");
    let verifier = exchange.2["verifier"].as_str().expect("verifier");
    assert!(!link.as_str().contains(verifier));
    assert_eq!(exchange.2["port"].to_string(), desk.param("port"));
    assert_eq!(exchange.2["instance_id"], ID);

    assert_eq!(desk.status(&desk.host).await, "signed_in");
    let relaunched = desk.host();
    assert_eq!(
        relaunched.connection().address.as_deref(),
        Some(desk.address.as_str())
    );
    assert_eq!(desk.status(&relaunched).await, "signed_in");
    let saved = std::fs::read_to_string(desk.dir.join("connection.json")).expect("saved address");
    assert!(!saved.contains(TOKEN));
}

#[tokio::test]
async fn forged_and_repeated_callbacks_change_nothing() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(ID).await.expect("start");
    for changes in [
        [("state", "wrong")],
        [("state", "")],
        [("instance", OTHER)],
        [("instance", "")],
        [("code", "")],
    ] {
        assert_eq!(desk.back(&changes).await.0, 400, "{changes:?}");
    }
    assert!(!desk.instance.paths().iter().any(|p| p.contains("exchange")));
    let (first, second) = tokio::join!(desk.back(&[]), desk.back(&[]));
    let accepted = [first.0, second.0].iter().filter(|s| **s == 303).count();
    assert_eq!(accepted, 1);
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    let exchanges = desk.instance.paths();
    assert_eq!(
        exchanges.iter().filter(|p| p.contains("exchange")).count(),
        1
    );
}

#[tokio::test]
async fn a_person_can_decline_cancel_and_try_again() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(ID).await.expect("start");
    let (status, location) = desk.back(&[("code", ""), ("error", "access_denied")]).await;
    assert_eq!(
        (status, location.ends_with("?result=cancelled")),
        (303, true)
    );
    assert_eq!(desk.host.finish_sign_in(&started.id).await, Outcome::Denied);

    let cancelled = desk.host.begin_sign_in(ID).await.expect("start again");
    desk.host.cancel_sign_in(&cancelled.id);
    assert_eq!(
        desk.host.finish_sign_in(&cancelled.id).await,
        Outcome::Cancelled
    );
    assert_eq!(desk.back(&[]).await.0, 0);

    // A new attempt retires the previous one and its link.
    let old = desk.host.begin_sign_in(ID).await.expect("old");
    let old_state = desk.param("state");
    let current = desk.host.begin_sign_in(ID).await.expect("current");
    assert_ne!(old_state, desk.param("state"));
    assert_eq!(desk.host.finish_sign_in(&old.id).await, Outcome::Cancelled);
    desk.host.reopen_sign_in(&current.id).expect("reopen");
    assert_eq!(desk.back(&[("state", &old_state)]).await.0, 400);
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        desk.host.finish_sign_in(&current.id).await,
        Outcome::Connected
    );
}

#[tokio::test]
async fn a_new_installation_at_the_same_address_receives_no_credential() {
    let desk = desk().await;
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    assert_eq!(desk.status(&desk.host).await, "claimed");
    for path in ["/api/sessions", "/api/workspaces"] {
        desk.host
            .request(&desk.address, "POST", path, Some("{}".into()))
            .await
            .expect("reply");
    }
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(matches!(
        desk.host.begin_sign_in(ID).await,
        Err(HostError::Replaced)
    ));

    // The original installation still recognizes this device.
    ID.clone_into(&mut desk.instance.id.lock().expect("id"));
    assert_eq!(desk.status(&desk.host).await, "signed_in");
}

#[tokio::test]
async fn ending_the_session_forgets_the_credential() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.host
        .request(
            &desk.address,
            "POST",
            "/api/sessions/revoke",
            Some("{}".into()),
        )
        .await
        .expect("sign out");
    assert_eq!(desk.status(&desk.host).await, "claimed");
    assert_eq!(desk.status(&desk.host()).await, "claimed");

    // Revoked from another device: explain once, then forget.
    *desk.instance.ended.lock().expect("ended") = false;
    desk.signed_in().await;
    *desk.instance.ended.lock().expect("ended") = true;
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.status(&desk.host()).await, "claimed");
}

#[tokio::test]
async fn an_unprotected_credential_is_revoked_instead_of_kept() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(ID).await.expect("start");
    let entry =
        Entry::new_in_store(&desk.store, "test", &format!("{ID}@{}", desk.address)).expect("entry");
    let credential: &mock::Cred = entry.as_any().downcast_ref().expect("mock credential");
    credential.set_error(keyring_core::Error::NoStorageAccess("locked".into()));
    let (status, location) = desk.back(&[]).await;
    assert_eq!((status, location.ends_with("?result=failed")), (303, true));
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Storage
    );
    assert!(
        desk.instance
            .paths()
            .contains(&"/api/sessions/revoke".into())
    );
    assert_eq!(desk.status(&desk.host).await, "claimed");
}

#[tokio::test]
async fn only_the_chosen_instance_and_its_own_browser_address_are_used() {
    let desk = desk().await;
    for url in [
        "https://phishing.example/authorize",
        "http://user:pass@127.0.0.1:5173/authorize",
        "http://127.0.0.1:5173/elsewhere",
        "http://127.0.0.1:5173/authorize?next=1",
        "file:///authorize",
    ] {
        *desk.instance.authorize_url.lock().expect("url") = Some(url.into());
        assert!(desk.host.begin_sign_in(ID).await.is_err(), "{url}");
    }
    assert!(desk.opened.lock().expect("opened").is_empty());
    *desk.instance.authorize_url.lock().expect("url") = None;
    desk.signed_in().await;

    let get = |address: String, path: &'static str| {
        let host = &desk.host;
        async move { host.request(&address, "GET", path, None).await }
    };
    assert!(matches!(
        get("http://127.0.0.1:9".into(), "/api/readiness").await,
        Err(HostError::Moved)
    ));
    for path in [
        "/",
        "//evil.example/api/x",
        "/api/../secret",
        "/api/%2e%2e/x",
        "/api/x?y=1",
        "/api/client-authorization/exchange",
        "/api/client-authorization/approve",
        "/api/sign-in",
        "/api/claim",
    ] {
        assert!(
            matches!(
                get(desk.address.clone(), path).await,
                Err(HostError::Blocked)
            ),
            "{path}"
        );
    }
    *desk.instance.redirect.lock().expect("redirect") = true;
    let reply = get(desk.address.clone(), "/api/readiness")
        .await
        .expect("reply");
    assert_eq!(reply.status, 307);
    assert!(!desk.instance.paths().contains(&"/api/stolen".into()));
}

#[tokio::test]
async fn addresses_must_be_loopback_or_https_and_answer_as_snowblocks() {
    let desk = desk().await;
    for invalid in [
        "",
        "http://user:private@127.0.0.1:3001",
        "https://example.test/path",
        "https://example.test?token=private",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "http://127.1:3001",
        "http://localhost:0",
        "http://[::1]:3001",
    ] {
        let error = desk.host.connect(invalid).await.expect_err(invalid);
        assert!(matches!(error, HostError::InvalidAddress), "{invalid}");
        assert!(!error.to_string().contains("private"));
    }
    for insecure in ["http://example.test", "http://192.168.1.4:3001"] {
        assert!(matches!(
            desk.host.connect(insecure).await,
            Err(HostError::InsecureAddress)
        ));
    }
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("port");
    let port = closed.local_addr().expect("address").port();
    drop(closed);
    assert!(matches!(
        desk.host.connect(&format!("127.0.0.1:{port}")).await,
        Err(HostError::Unreachable)
    ));
    let stranger = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("listen");
    let address = stranger.local_addr().expect("address").to_string();
    tokio::spawn(async move { axum::serve(stranger, Router::new()).await });
    assert!(matches!(
        desk.host.connect(&address).await,
        Err(HostError::NotSnowblocks)
    ));
    assert_eq!(
        desk.host.connection().address.as_deref(),
        Some(desk.address.as_str()),
        "a failed attempt keeps the current connection"
    );
}
