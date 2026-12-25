#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]
//! A person types their password in the app. These checks play the instance and the page, and
//! watch where the password goes and who gets to see the session.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::{Json, Router, body::to_bytes};
use keyring_core::{CredentialStore, Entry, mock};
use serde_json::{Value, json};
use snowblocks_desktop::{Chosen, Host, HostError, Reply};
use snowblocks_local::levels::API_LEVEL;

const ID: &str = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";
const OTHER: &str = "7c9ad3c0-1b7e-4a59-8a5e-6e1b0f3c2d22";
const PASSWORD: &str = "synthetic aspen password";
/// What gives out a session, and the status that says so.
const ISSUING: [(&str, u16); 3] = [
    ("/api/claim", 204),
    ("/api/sign-in", 204),
    ("/api/invitations/join", 200),
];

struct Heard {
    path: String,
    query: Option<String>,
    authorization: Option<String>,
    body: Value,
}

struct Instance {
    id: Mutex<String>,
    heard: Mutex<Vec<Heard>>,
    /// The session of each proof. The same one again replaces it, as the real one does.
    sessions: Mutex<HashMap<String, String>>,
    count: Mutex<usize>,
    /// The next answer to a password gets lost after the instance has acted on it.
    loses: AtomicU16,
    redirects: AtomicU16,
    /// Holds the next answer to a password until the test lets it go.
    slow: Mutex<Option<Arc<tokio::sync::Notify>>>,
}

impl Instance {
    fn live(&self) -> Vec<String> {
        let sessions = self.sessions.lock().expect("sessions");
        sessions.values().cloned().collect()
    }
    fn heard<T>(&self, what: impl Fn(&Heard) -> T) -> Vec<T> {
        self.heard.lock().expect("heard").iter().map(what).collect()
    }
    /// Everything that a question with a password said.
    fn passwords(&self) -> Vec<(String, Value)> {
        let heard = self.heard.lock().expect("heard");
        let with = heard
            .iter()
            .filter(|heard| heard.body["password"].is_string());
        with.map(|heard| (heard.path.clone(), heard.body.clone()))
            .collect()
    }
}

async fn answer(State(instance): State<Arc<Instance>>, request: Request) -> Response {
    let path = request.uri().path().to_owned();
    let query = request.uri().query().map(ToOwned::to_owned);
    let authorization = request.headers().get("authorization");
    let authorization = authorization.map(|v| v.to_str().expect("ASCII").to_owned());
    let token = authorization
        .as_deref()
        .and_then(|proof| proof.strip_prefix("Bearer "))
        .unwrap_or_default()
        .to_owned();
    let bytes = to_bytes(request.into_body(), 8192).await.expect("body");
    let body: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    instance.heard.lock().expect("heard").push(Heard {
        path: path.clone(),
        query,
        authorization: authorization.clone(),
        body: body.clone(),
    });
    let id = instance.id.lock().expect("id").clone();
    let live = instance.live().contains(&token);
    match path.as_str() {
        "/api/health" => Json(json!({"status":"ok","api_level":API_LEVEL,"oldest_client_level":1}))
            .into_response(),
        "/api/readiness" if live => Json(
            json!({"status":"signed_in","instance_id":id,"account_id":OTHER,"username":"aspen"}),
        )
        .into_response(),
        "/api/readiness" if authorization.is_some() => {
            Json(json!({"status":"session_ended","instance_id":id})).into_response()
        }
        "/api/readiness" => Json(json!({"status":"claimed","instance_id":id})).into_response(),
        "/api/sessions" => Json(json!([{"id":"mine","current":true}])).into_response(),
        "/api/sessions/revoke" => {
            let mut sessions = instance.sessions.lock().expect("sessions");
            sessions.retain(|_, own| *own != token);
            (StatusCode::NO_CONTENT, [("set-cookie", "gone; Max-Age=0")]).into_response()
        }
        _ => issue(&instance, &path, &id, &body).await,
    }
}

async fn issue(instance: &Instance, path: &str, id: &str, body: &Value) -> Response {
    if instance.redirects.load(Ordering::Relaxed) > 0 {
        let elsewhere = [("location", "/api/stolen")];
        return (StatusCode::TEMPORARY_REDIRECT, elsewhere).into_response();
    }
    let Some((_, status)) = ISSUING.iter().find(|(issuing, _)| *issuing == path) else {
        return StatusCode::NO_CONTENT.into_response();
    };
    if body["password"] != PASSWORD {
        let wrong = Json(json!({"error":"invalid_credentials"}));
        return (StatusCode::UNAUTHORIZED, wrong).into_response();
    }
    let token = {
        let mut count = instance.count.lock().expect("count");
        *count += 1;
        format!("{:032x}", *count)
    };
    let proof = body["app_proof"].as_str().unwrap_or("browser").to_owned();
    instance
        .sessions
        .lock()
        .expect("sessions")
        .insert(proof, token.clone());
    let slow = instance.slow.lock().expect("slow").take();
    if let Some(slow) = slow {
        slow.notified().await;
    }
    if instance.loses.load(Ordering::Relaxed) > 0 {
        instance.loses.fetch_sub(1, Ordering::Relaxed);
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let cookie = format!("__Host-snowblocks-{id}={token}; Path=/; HttpOnly; Secure");
    let status = StatusCode::from_u16(*status).expect("status");
    (status, [("set-cookie", cookie)], "").into_response()
}

struct Desk {
    host: Host,
    instance: Arc<Instance>,
    address: String,
    connection: String,
    store: Arc<CredentialStore>,
    dir: std::path::PathBuf,
}

impl Desk {
    async fn new() -> Self {
        let instance = Arc::new(Instance {
            id: Mutex::new(ID.into()),
            heard: Mutex::default(),
            sessions: Mutex::default(),
            count: Mutex::default(),
            loses: AtomicU16::new(0),
            redirects: AtomicU16::new(0),
            slow: Mutex::default(),
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0");
        let listener = listener.await.expect("listen");
        let port = listener.local_addr().expect("address").port();
        let router = Router::new().fallback(answer).with_state(instance.clone());
        tokio::spawn(async move { axum::serve(listener, router).await });
        let store: Arc<CredentialStore> = mock::Store::new().expect("store");
        let name = format!("snowblocks-passwords-test-{}-{port}", std::process::id());
        let dir = std::env::temp_dir().join(name);
        let host = Host::new(store.clone(), "test", &dir, None, |url| {
            unreachable!("a browser opened {url}")
        })
        .expect("host");
        let address = format!("http://127.0.0.1:{port}");
        let Ok(Chosen::Connected { connection }) = host.connect(&address, None).await else {
            unreachable!("nobody knows this address yet")
        };
        Self {
            host,
            instance,
            address,
            connection: connection.id,
            store,
            dir,
        }
    }
    async fn ask(&self, path: &str, body: Value) -> Result<Reply, HostError> {
        let body = Some(body.to_string());
        self.host
            .request(&self.connection, "POST", path, body)
            .await
    }
    async fn sign_in(&self) -> Result<Reply, HostError> {
        self.ask("/api/sign-in", login()).await
    }
    async fn status(&self) -> String {
        let reply = self
            .host
            .request(&self.connection, "GET", "/api/readiness", None);
        let body: Value = serde_json::from_str(&reply.await.expect("reply").body).expect("JSON");
        body["status"].as_str().expect("status").to_owned()
    }
    fn entry(&self) -> Entry {
        let name = format!("{ID}@{}", self.address);
        Entry::new_in_store(&self.store, "test", &name).expect("entry")
    }
    async fn only_live(&self, count: usize) {
        for _ in 0..1000 {
            if self.instance.live().len() == count {
                return;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        unreachable!("{:?} go on", self.instance.live());
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn login() -> Value {
    json!({ "instance_id": ID, "username": "aspen", "password": PASSWORD })
}

#[tokio::test]
async fn a_password_signs_in_and_the_page_never_sees_the_session() {
    for (path, status) in ISSUING {
        let desk = Desk::new().await;
        let reply = desk.ask(path, login()).await.expect("reply");
        assert_eq!(reply.status, status, "{path}");
        let [token] = &desk.instance.live()[..] else {
            unreachable!("one session")
        };
        let shown = serde_json::to_string(&reply).expect("JSON");
        assert!(!shown.contains(token), "{shown}");
        assert_eq!(desk.entry().get_password().expect("saved"), *token);
        assert_eq!(desk.status().await, "signed_in");

        // It went out once, in a body, as the sign-in of an app. Nothing else was asked with it.
        let passwords = desk.instance.passwords();
        let [(to, body)] = &passwords[..] else {
            unreachable!("one password")
        };
        assert_eq!(to, path);
        let proof = body["app_proof"].as_str().expect("proof");
        assert!(proof.len() == 32 && proof.bytes().all(|b| b.is_ascii_hexdigit()));
        assert!(
            desk.instance
                .heard(|heard| heard.query.is_none())
                .iter()
                .all(|bare| *bare)
        );
        // What stays on this machine names neither.
        for file in std::fs::read_dir(&desk.dir).expect("folder") {
            let text = std::fs::read(file.expect("file").path()).expect("text");
            let text = String::from_utf8_lossy(&text);
            assert!(!text.contains(PASSWORD) && !text.contains(token));
        }
    }
}

#[tokio::test]
async fn a_page_cannot_pass_as_a_browser() {
    let desk = Desk::new().await;
    let mut body = login();
    body["app_proof"] = json!("00000000000000000000000000000000");
    desk.ask("/api/sign-in", body).await.expect("reply");
    let mut body = login();
    body["app_proof"] = Value::Null;
    desk.ask("/api/sign-in", body).await.expect("reply");
    let proofs: Vec<_> = desk
        .instance
        .passwords()
        .into_iter()
        .map(|(_, body)| body["app_proof"].as_str().unwrap_or_default().to_owned())
        .collect();
    assert_eq!(proofs.len(), 2);
    assert_ne!(proofs[0], proofs[1]);
    for proof in proofs {
        assert_eq!(proof.len(), 32);
        assert_ne!(proof, "00000000000000000000000000000000");
    }
}

#[tokio::test]
async fn a_wrong_password_changes_nothing() {
    let desk = Desk::new().await;
    desk.sign_in().await.expect("reply");
    let before = desk.entry().get_password().expect("saved");
    let mut wrong = login();
    wrong["password"] = json!("something else");
    let reply = desk.ask("/api/sign-in", wrong).await.expect("reply");
    assert_eq!(reply.status, 401);
    assert!(reply.body.contains("invalid_credentials"));
    assert_eq!(desk.entry().get_password().expect("saved"), before);
    assert_eq!(desk.status().await, "signed_in");
}

#[tokio::test]
async fn a_password_goes_only_to_the_installation_of_the_connection() {
    let desk = Desk::new().await;
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    for path in [
        "/api/claim",
        "/api/sign-in",
        "/api/invitations/join",
        "/api/invitations/preview",
        "/api/password/link",
        "/api/password/reset",
    ] {
        let mut body = login();
        body["actor"] = Value::Null;
        let reply = desk.ask(path, body).await;
        assert_eq!(reply.err(), Some(HostError::Replaced), "{path}");
    }
    assert_eq!(desk.instance.passwords(), []);

    // Nor does it follow a server that points elsewhere.
    ID.clone_into(&mut desk.instance.id.lock().expect("id"));
    desk.instance.redirects.store(1, Ordering::Relaxed);
    assert_eq!(desk.sign_in().await.expect("reply").status, 307);
    let paths = desk.instance.heard(|heard| heard.path.clone());
    assert!(!paths.contains(&"/api/stolen".into()));
}

#[tokio::test]
async fn what_needs_no_session_goes_without_the_one_of_this_device() {
    let desk = Desk::new().await;
    desk.sign_in().await.expect("reply");
    let link = json!({ "instance_id": ID, "secret": "synthetic", "actor": null });
    for path in [
        "/api/invitations/preview",
        "/api/password/link",
        "/api/password/reset",
        "/api/claim",
        "/api/sign-in",
        "/api/invitations/join",
    ] {
        desk.ask(path, link.clone()).await.expect("reply");
        let last = desk
            .instance
            .heard(|heard| (heard.path.clone(), heard.authorization.clone()));
        assert_eq!(last.last(), Some(&(path.to_owned(), None)));
    }
    // Someone who is signed in looks at an invitation as who they are.
    let mut own = link;
    own["actor"] = json!({ "instance_id": ID, "account_id": OTHER });
    desk.ask("/api/invitations/preview", own.clone())
        .await
        .expect("reply");
    let proofs = desk.instance.heard(|heard| heard.authorization.is_some());
    assert_eq!(proofs.last(), Some(&true));

    // Without a session nothing goes out in their name.
    let signed_out = Desk::new().await;
    let reply = signed_out.ask("/api/invitations/preview", own).await;
    assert_eq!(reply.err(), Some(HostError::Unavailable));
}

#[tokio::test]
async fn asking_again_after_a_lost_answer_leaves_one_session() {
    let desk = Desk::new().await;
    desk.instance.loses.store(1, Ordering::Relaxed);
    assert_eq!(desk.sign_in().await.expect("reply").status, 502);
    assert!(desk.entry().get_password().is_err());
    // A typing mistake in between does not change that.
    let mut wrong = login();
    wrong["password"] = json!("something else");
    assert_eq!(
        desk.ask("/api/sign-in", wrong).await.expect("reply").status,
        401
    );
    assert_eq!(desk.sign_in().await.expect("reply").status, 204);
    assert_eq!(
        desk.instance.live(),
        [desk.entry().get_password().expect("saved")]
    );
    assert_eq!(desk.status().await, "signed_in");
}

#[tokio::test]
async fn signing_in_again_ends_the_session_before() {
    let desk = Desk::new().await;
    desk.sign_in().await.expect("reply");
    let first = desk.entry().get_password().expect("saved");
    desk.sign_in().await.expect("reply");
    let second = desk.entry().get_password().expect("saved");
    assert_ne!(first, second);
    desk.only_live(1).await;
    assert_eq!(desk.instance.live(), [second]);
}

#[tokio::test]
async fn a_session_that_the_vault_refuses_ends_at_once() {
    let desk = Desk::new().await;
    let entry = desk.entry();
    let credential: &mock::Cred = entry.as_any().downcast_ref().expect("mock credential");
    credential.set_error(keyring_core::Error::NoStorageAccess("locked".into()));
    assert_eq!(desk.sign_in().await.err(), Some(HostError::Storage));
    desk.only_live(0).await;
    assert_eq!(desk.status().await, "claimed");
}

#[tokio::test]
async fn a_session_for_a_connection_that_is_gone_ends_at_once() {
    let desk = Arc::new(Desk::new().await);
    let gate = Arc::new(tokio::sync::Notify::new());
    *desk.instance.slow.lock().expect("slow") = Some(gate.clone());
    let late = desk.clone();
    let late = tokio::spawn(async move { late.sign_in().await });
    desk.only_live(1).await;
    desk.host.forget(&desk.connection).await.expect("forget");
    gate.notify_one();
    assert_eq!(late.await.expect("task").err(), Some(HostError::Moved));
    desk.only_live(0).await;
    assert!(desk.entry().get_password().is_err());
}
