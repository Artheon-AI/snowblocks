//! A pretended instance and a desk with the app: what every test here begins with.

use std::any::Any;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use axum::extract::{Request, State};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router, body::to_bytes};
use keyring_core::api::{Credential, CredentialApi, CredentialStoreApi};
use keyring_core::{CredentialStore, Entry, mock};
use serde_json::{Value, json};
use snowblocks_desktop::{Chosen, Connection, Host, HostError, Outcome};
use snowblocks_local::levels::API_LEVEL;

pub(super) const ID: &str = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";
pub(super) const OTHER: &str = "7c9ad3c0-1b7e-4a59-8a5e-6e1b0f3c2d22";
pub(super) const TOKEN: &str = "synthetic-native-session";

#[derive(Default)]
pub(super) struct Instance {
    pub(super) id: Mutex<String>,
    pub(super) authorize_url: Mutex<Option<String>>,
    pub(super) redirect: Mutex<bool>,
    /// Every exchange issues its own session, starting with TOKEN.
    issued: Mutex<Vec<String>>,
    ended: Mutex<Vec<String>>,
    /// The session each verifier already got.
    redeemed: Mutex<HashMap<String, String>>,
    /// How many exchanges get lost on their way there or back.
    pub(super) lost: Mutex<(usize, usize)>,
    /// What it says of its levels, if that is not the level of today.
    pub(super) levels: Mutex<Option<Value>>,
    /// Its database does not answer, so it cannot say who it is.
    pub(super) stalled: Mutex<bool>,
    /// The next request for this path waits after the instance has acted on it.
    slow: Mutex<Option<(&'static str, Arc<Gate>)>>,
    /// Path, authorization header and body of every request, in order.
    pub(super) seen: Mutex<Vec<(String, Option<String>, Value)>>,
}

impl Instance {
    fn health(&self) -> Value {
        let levels = self.levels.lock().expect("levels").clone();
        levels.unwrap_or(json!({"status":"ok","api_level":API_LEVEL,"oldest_client_level":1}))
    }
    pub(super) fn credentials_sent(&self) -> usize {
        let seen = self.seen.lock().expect("requests");
        seen.iter().filter(|(_, proof, _)| proof.is_some()).count()
    }
    fn issue(&self) -> String {
        let mut issued = self.issued.lock().expect("issued");
        let token = match issued.len() {
            0 => TOKEN.to_owned(),
            earlier => format!("{TOKEN}-{}", earlier + 1),
        };
        issued.push(token.clone());
        token
    }
    pub(super) fn end_all(&self) {
        let issued = self.issued.lock().expect("issued").clone();
        *self.ended.lock().expect("ended") = issued;
    }
    /// Sessions still usable on the instance, oldest first.
    pub(super) fn live(&self) -> Vec<String> {
        let ended = self.ended.lock().expect("ended");
        let mut issued = self.issued.lock().expect("issued").clone();
        issued.retain(|token| !ended.contains(token));
        issued
    }
    pub(super) fn delay(&self, path: &'static str) -> Arc<Gate> {
        let gate = Arc::new(Gate::default());
        *self.slow.lock().expect("slow") = Some((path, gate.clone()));
        gate
    }
    /// Someone updated it, or put an older one back.
    pub(super) fn update(&self, api_level: u32, oldest_client_level: u32) {
        let levels = json!({"status":"ok","api_level":api_level,
            "oldest_client_level":oldest_client_level});
        *self.levels.lock().expect("levels") = Some(levels);
    }
    pub(super) fn paths(&self) -> Vec<String> {
        let seen = self.seen.lock().expect("requests");
        seen.iter().map(|(path, ..)| path.clone()).collect()
    }
}

/// Holds one operation until the test lets it go.
#[derive(Default)]
pub(super) struct Gate {
    reached: tokio::sync::Notify,
    pub(super) open: tokio::sync::Notify,
}

impl Gate {
    async fn hold(&self) {
        self.reached.notify_one();
        self.open.notified().await;
    }
    pub(super) async fn reached(&self) {
        tokio::time::timeout(Duration::from_secs(5), self.reached.notified())
            .await
            .expect("the delayed operation starts");
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Step {
    Read,
    Write,
    Remove,
}

#[derive(Debug, Default)]
pub(super) struct Pause {
    /// The operation to stop once, and whether it has stopped.
    at: Mutex<(Option<Step>, bool)>,
    changed: Condvar,
    /// The system does not let anything be removed.
    pub(super) keeps: std::sync::atomic::AtomicBool,
}

impl Pause {
    fn pass(&self, step: Step) {
        let mut at = self.at.lock().expect("pause");
        if at.0 != Some(step) || at.1 {
            return;
        }
        at.1 = true;
        self.changed.notify_all();
        while at.1 {
            at = self.changed.wait(at).expect("pause");
        }
    }
    pub(super) fn at(&self, step: Step) {
        *self.at.lock().expect("pause") = (Some(step), false);
    }
    pub(super) async fn reached(&self) {
        tokio::time::timeout(Duration::from_secs(5), async {
            while !self.at.lock().expect("pause").1 {
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
        })
        .await
        .expect("the vault operation starts");
    }
    pub(super) fn resume(&self) {
        *self.at.lock().expect("pause") = (None, false);
        self.changed.notify_all();
    }
}

/// A system vault that can take its time, as when it asks to be unlocked.
#[derive(Debug)]
struct SlowVault(Arc<CredentialStore>, Arc<Pause>);

#[derive(Debug)]
struct SlowEntry(Entry, Arc<Pause>);

impl CredentialStoreApi for SlowVault {
    fn vendor(&self) -> String {
        self.0.vendor()
    }
    fn id(&self) -> String {
        self.0.id()
    }
    fn build(
        &self,
        service: &str,
        user: &str,
        modifiers: Option<&HashMap<&str, &str>>,
    ) -> keyring_core::Result<Entry> {
        let entry = self.0.build(service, user, modifiers)?;
        Ok(Entry::new_with_credential(Arc::new(SlowEntry(
            entry,
            self.1.clone(),
        ))))
    }
    fn as_any(&self) -> &dyn Any {
        self
    }
}

impl CredentialApi for SlowEntry {
    fn set_secret(&self, secret: &[u8]) -> keyring_core::Result<()> {
        self.1.pass(Step::Write);
        self.0.set_secret(secret)
    }
    fn get_secret(&self) -> keyring_core::Result<Vec<u8>> {
        let found = self.0.get_secret();
        self.1.pass(Step::Read);
        found
    }
    fn delete_credential(&self) -> keyring_core::Result<()> {
        self.1.pass(Step::Remove);
        if self.1.keeps.load(std::sync::atomic::Ordering::Relaxed) {
            return Err(keyring_core::Error::NoStorageAccess("locked".into()));
        }
        self.0.delete_credential()
    }
    fn get_credential(&self) -> keyring_core::Result<Option<Arc<Credential>>> {
        Ok(None)
    }
    fn get_specifiers(&self) -> Option<(String, String)> {
        self.0.get_specifiers()
    }
    fn as_any(&self) -> &dyn Any {
        self
    }
}

async fn answer(State(instance): State<Arc<Instance>>, request: Request) -> Response {
    // Stands behind a proxy that merges slashes, as nginx does by default.
    let mut path = request.uri().path().to_owned();
    while path.contains("//") {
        path = path.replace("//", "/");
    }
    let proof = request
        .headers()
        .get("authorization")
        .map(|v| v.to_str().expect("ASCII header").to_owned());
    let bytes = to_bytes(request.into_body(), 8192).await.expect("body");
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let token = proof
        .as_deref()
        .and_then(|proof| proof.strip_prefix("Bearer "))
        .map(ToOwned::to_owned);
    let live = token.as_ref().is_some_and(|t| instance.live().contains(t));
    let had_proof = proof.is_some();
    instance
        .seen
        .lock()
        .expect("requests")
        .push((path.clone(), proof, body.clone()));
    let id = instance.id.lock().expect("id").clone();
    if *instance.redirect.lock().expect("redirect") && had_proof {
        return (
            axum::http::StatusCode::TEMPORARY_REDIRECT,
            [("location", "/api/stolen")],
        )
            .into_response();
    }
    if path == "/api/client-authorization/exchange" {
        let mut lost = instance.lost.lock().expect("lost");
        if lost.0 > 0 {
            lost.0 -= 1;
            return axum::http::StatusCode::BAD_GATEWAY.into_response();
        }
    }
    let reply = match path.as_str() {
        "/api/health" => Json(instance.health()),
        "/api/readiness" if *instance.stalled.lock().expect("stalled") => {
            return (
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"status":"needs_attention"})),
            )
                .into_response();
        }
        "/api/readiness" if live => Json(
            json!({"status":"signed_in","instance_id":id,"account_id":OTHER,"username":"a","name":"A"}),
        ),
        "/api/readiness" if had_proof => Json(json!({"status":"session_ended","instance_id":id})),
        "/api/readiness" => Json(json!({"status":"claimed","instance_id":id})),
        "/api/client-authorization" => {
            let url = instance.authorize_url.lock().expect("url").clone();
            Json(json!({"instance_id":id,
                "authorize_url": url.unwrap_or("http://127.0.0.1:5173/authorize".into())}))
        }
        "/api/client-authorization/exchange" => {
            let verifier = body["verifier"].as_str().unwrap_or_default().to_owned();
            let mut redeemed = instance.redeemed.lock().expect("redeemed");
            if let Some(token) = redeemed.get(&verifier) {
                instance.ended.lock().expect("ended").push(token.clone());
                return (
                    axum::http::StatusCode::FORBIDDEN,
                    Json(json!({"error":"forbidden"})),
                )
                    .into_response();
            }
            let token = instance.issue();
            redeemed.insert(verifier, token.clone());
            let mut lost = instance.lost.lock().expect("lost");
            if lost.1 > 0 {
                lost.1 -= 1;
                return axum::http::StatusCode::BAD_GATEWAY.into_response();
            }
            Json(json!({"instance_id":id,"token":token}))
        }
        "/api/sessions" => Json(json!([{"id":"mine","current":true},{"id":"b","current":false}])),
        "/api/sessions/revoke" => {
            let mut ended = instance.ended.lock().expect("ended");
            ended.extend(token);
            return (
                axum::http::StatusCode::NO_CONTENT,
                [("set-cookie", "gone; Max-Age=0")],
            )
                .into_response();
        }
        _ => Json(json!({})),
    };
    let gate = instance
        .slow
        .lock()
        .expect("slow")
        .take_if(|(slow, _)| *slow == path)
        .map(|(_, gate)| gate);
    if let Some(gate) = gate {
        gate.hold().await;
    }
    reply.into_response()
}

pub(super) struct Desk {
    pub(super) host: Host,
    pub(super) instance: Arc<Instance>,
    pub(super) address: String,
    /// What the app calls its connection to that address.
    pub(super) connection: String,
    pub(super) opened: Arc<Mutex<Vec<String>>>,
    pub(super) store: Arc<CredentialStore>,
    pub(super) dir: std::path::PathBuf,
}

impl Desk {
    pub(super) fn host(&self) -> Host {
        host(&self.store, &self.dir, &self.opened)
    }
    pub(super) fn link(&self) -> tauri::Url {
        let opened = self.opened.lock().expect("opened");
        tauri::Url::parse(opened.last().expect("browser opened")).expect("URL")
    }
    pub(super) fn param(&self, name: &str) -> String {
        self.link()
            .query_pairs()
            .find(|(key, _)| key == name)
            .expect("parameter")
            .1
            .into_owned()
    }
    /// Return to the native listener as the browser would.
    pub(super) async fn back(&self, changes: &[(&str, &str)]) -> (u16, String) {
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
    pub(super) async fn status(&self, host: &Host) -> String {
        let reply = host
            .request(&self.connection, "GET", "/api/readiness", None)
            .await
            .expect("readiness");
        let body: Value = serde_json::from_str(&reply.body).expect("JSON");
        body["status"].as_str().expect("status").to_owned()
    }
    /// Private operations fail here, and the page learns why.
    pub(super) async fn sends_nothing_private(&self, why: HostError) {
        let before = self.instance.paths().len();
        for path in ["/api/sessions", "/api/workspaces"] {
            let body = Some("{}".into());
            let reply = self
                .host
                .request(&self.connection, "POST", path, body)
                .await;
            assert_eq!(reply.err(), Some(why), "{path}");
        }
        let seen = self.instance.paths().split_off(before);
        assert!(seen.iter().all(|path| is_public(path)), "{seen:?}");
    }
    pub(super) async fn refuses(&self, path: &str) {
        for method in ["GET", "POST"] {
            let reply = self
                .host
                .request(&self.connection, method, path, None)
                .await;
            assert_eq!(reply.err(), Some(HostError::Blocked), "{method} {path}");
        }
    }
    pub(super) fn entry(&self) -> Entry {
        let name = format!("{ID}@{}", self.address);
        Entry::new_in_store(&self.store, "test", &name).expect("entry")
    }
    /// The system refuses the next use of the saved session.
    pub(super) fn lock_vault(&self) {
        let entry = self.entry();
        let credential: &mock::Cred = entry.as_any().downcast_ref().expect("mock credential");
        credential.set_error(keyring_core::Error::NoStorageAccess("locked".into()));
    }
    pub(super) async fn only_live(&self, token: &str) {
        tokio::time::timeout(Duration::from_secs(5), async {
            while self.instance.live() != [token] {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("every other session ends");
    }
    /// What this run and the next one see.
    pub(super) async fn statuses(&self) -> [String; 2] {
        [
            self.status(&self.host).await,
            self.status(&self.host()).await,
        ]
    }
    pub(super) async fn signed_in(&self) {
        let started = self
            .host
            .begin_sign_in(&self.connection)
            .await
            .expect("start");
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

pub(super) async fn desk() -> Desk {
    desk_with(mock::Store::new().expect("store")).await
}

pub(super) async fn slow_desk() -> (Arc<Desk>, Arc<Pause>) {
    let pause = Arc::new(Pause::default());
    let vault = SlowVault(mock::Store::new().expect("store"), pause.clone());
    (Arc::new(desk_with(Arc::new(vault)).await), pause)
}

pub(super) fn connected(chosen: Result<Chosen, HostError>) -> Connection {
    match chosen.expect("connect") {
        Chosen::Connected { connection } => connection,
        Chosen::Known { address, .. } => unreachable!("another address, {address}"),
    }
}

/// An instance with an address of its own.
pub(super) async fn serve(id: &str) -> (Arc<Instance>, String) {
    let instance = Arc::new(Instance::default());
    id.clone_into(&mut instance.id.lock().expect("id"));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("listen");
    let address = format!("http://{}", listener.local_addr().expect("address"));
    let router = Router::new().fallback(answer).with_state(instance.clone());
    tokio::spawn(async move { axum::serve(listener, router).await });
    (instance, address)
}

async fn desk_with(store: Arc<CredentialStore>) -> Desk {
    let (instance, address) = serve(ID).await;
    let dir = std::env::temp_dir().join(format!(
        "snowblocks-desktop-test-{}-{}",
        std::process::id(),
        address.rsplit(':').next().expect("port")
    ));
    let opened = Arc::default();
    let host = host(&store, &dir, &opened);
    let connection = connected(host.connect(&address, None).await).id;
    Desk {
        host,
        instance,
        address,
        connection,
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

/// Approve in the browser without waiting for the answer page.
pub(super) fn approve(desk: &Arc<Desk>) -> tokio::task::JoinHandle<(u16, String)> {
    let desk = desk.clone();
    tokio::spawn(async move { desk.back(&[]).await })
}

/// What anyone may ask, and what says nothing about whoever does.
fn is_public(path: &str) -> bool {
    ["/api/health", "/api/readiness"].contains(&path)
}

/// What an instance was sent, apart from questions that anyone may ask.
pub(super) fn private(instance: &Instance) -> Vec<String> {
    let seen = instance.seen.lock().expect("requests").clone();
    seen.into_iter()
        .filter(|(path, proof, _)| proof.is_some() || !is_public(path))
        .map(|(path, ..)| path)
        .collect()
}

pub(super) async fn status_of(host: &Host, connection: &str) -> String {
    let reply = host
        .request(connection, "GET", "/api/readiness", None)
        .await
        .expect("readiness");
    let body: Value = serde_json::from_str(&reply.body).expect("JSON");
    body["status"].as_str().expect("status").to_owned()
}
