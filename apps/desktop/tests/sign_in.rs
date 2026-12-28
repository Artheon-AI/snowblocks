#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]
//! A person signs in through their browser. These checks play the browser and
//! the instance, and watch what the native host accepts, sends and keeps.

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
use snowblocks_desktop::{Address, Chosen, Connection, Forgotten, Host, HostError, Outcome};
use snowblocks_local::levels::{API_LEVEL, Added, Client};

const ID: &str = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";
const OTHER: &str = "7c9ad3c0-1b7e-4a59-8a5e-6e1b0f3c2d22";
const TOKEN: &str = "synthetic-native-session";
/// A server that accepts only clients from this level on is too new for the app of today.
const BEYOND: u32 = API_LEVEL + 1;

#[derive(Default)]
struct Instance {
    id: Mutex<String>,
    authorize_url: Mutex<Option<String>>,
    redirect: Mutex<bool>,
    /// Every exchange issues its own session, starting with TOKEN.
    issued: Mutex<Vec<String>>,
    ended: Mutex<Vec<String>>,
    /// The session each verifier already got.
    redeemed: Mutex<HashMap<String, String>>,
    /// How many exchanges get lost on their way there or back.
    lost: Mutex<(usize, usize)>,
    /// What it says of its levels, if that is not the level of today.
    levels: Mutex<Option<Value>>,
    /// Its database does not answer, so it cannot say who it is.
    stalled: Mutex<bool>,
    /// The next request for this path waits after the instance has acted on it.
    slow: Mutex<Option<(&'static str, Arc<Gate>)>>,
    /// Path, authorization header and body of every request, in order.
    seen: Mutex<Vec<(String, Option<String>, Value)>>,
}

impl Instance {
    fn health(&self) -> Value {
        let levels = self.levels.lock().expect("levels").clone();
        levels.unwrap_or(json!({"status":"ok","api_level":API_LEVEL,"oldest_client_level":1}))
    }
    fn credentials_sent(&self) -> usize {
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
    fn end_all(&self) {
        let issued = self.issued.lock().expect("issued").clone();
        *self.ended.lock().expect("ended") = issued;
    }
    /// Sessions still usable on the instance, oldest first.
    fn live(&self) -> Vec<String> {
        let ended = self.ended.lock().expect("ended");
        let mut issued = self.issued.lock().expect("issued").clone();
        issued.retain(|token| !ended.contains(token));
        issued
    }
    fn delay(&self, path: &'static str) -> Arc<Gate> {
        let gate = Arc::new(Gate::default());
        *self.slow.lock().expect("slow") = Some((path, gate.clone()));
        gate
    }
    /// Someone updated it, or put an older one back.
    fn update(&self, api_level: u32, oldest_client_level: u32) {
        let levels = json!({"status":"ok","api_level":api_level,
            "oldest_client_level":oldest_client_level});
        *self.levels.lock().expect("levels") = Some(levels);
    }
    fn paths(&self) -> Vec<String> {
        let seen = self.seen.lock().expect("requests");
        seen.iter().map(|(path, ..)| path.clone()).collect()
    }
}

/// Holds one operation until the test lets it go.
#[derive(Default)]
struct Gate {
    reached: tokio::sync::Notify,
    open: tokio::sync::Notify,
}

impl Gate {
    async fn hold(&self) {
        self.reached.notify_one();
        self.open.notified().await;
    }
    async fn reached(&self) {
        tokio::time::timeout(Duration::from_secs(5), self.reached.notified())
            .await
            .expect("the delayed operation starts");
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Step {
    Read,
    Write,
    Remove,
}

#[derive(Debug, Default)]
struct Pause {
    /// The operation to stop once, and whether it has stopped.
    at: Mutex<(Option<Step>, bool)>,
    changed: Condvar,
    /// The system does not let anything be removed.
    keeps: std::sync::atomic::AtomicBool,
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
    fn at(&self, step: Step) {
        *self.at.lock().expect("pause") = (Some(step), false);
    }
    async fn reached(&self) {
        tokio::time::timeout(Duration::from_secs(5), async {
            while !self.at.lock().expect("pause").1 {
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
        })
        .await
        .expect("the vault operation starts");
    }
    fn resume(&self) {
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

struct Desk {
    host: Host,
    instance: Arc<Instance>,
    address: String,
    /// What the app calls its connection to that address.
    connection: String,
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
            .request(&self.connection, "GET", "/api/readiness", None)
            .await
            .expect("readiness");
        let body: Value = serde_json::from_str(&reply.body).expect("JSON");
        body["status"].as_str().expect("status").to_owned()
    }
    /// Private operations fail here, and the page learns why.
    async fn sends_nothing_private(&self, why: HostError) {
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
    async fn refuses(&self, path: &str) {
        for method in ["GET", "POST"] {
            let reply = self
                .host
                .request(&self.connection, method, path, None)
                .await;
            assert_eq!(reply.err(), Some(HostError::Blocked), "{method} {path}");
        }
    }
    fn entry(&self) -> Entry {
        let name = format!("{ID}@{}", self.address);
        Entry::new_in_store(&self.store, "test", &name).expect("entry")
    }
    /// The system refuses the next use of the saved session.
    fn lock_vault(&self) {
        let entry = self.entry();
        let credential: &mock::Cred = entry.as_any().downcast_ref().expect("mock credential");
        credential.set_error(keyring_core::Error::NoStorageAccess("locked".into()));
    }
    async fn only_live(&self, token: &str) {
        tokio::time::timeout(Duration::from_secs(5), async {
            while self.instance.live() != [token] {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("every other session ends");
    }
    /// What this run and the next one see.
    async fn statuses(&self) -> [String; 2] {
        [
            self.status(&self.host).await,
            self.status(&self.host()).await,
        ]
    }
    async fn signed_in(&self) {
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

async fn desk() -> Desk {
    desk_with(mock::Store::new().expect("store")).await
}

async fn slow_desk() -> (Arc<Desk>, Arc<Pause>) {
    let pause = Arc::new(Pause::default());
    let vault = SlowVault(mock::Store::new().expect("store"), pause.clone());
    (Arc::new(desk_with(Arc::new(vault)).await), pause)
}

fn connected(chosen: Result<Chosen, HostError>) -> Connection {
    match chosen.expect("connect") {
        Chosen::Connected { connection } => connection,
        Chosen::Known { address, .. } => unreachable!("another address, {address}"),
    }
}

/// An instance with an address of its own.
async fn serve(id: &str) -> (Arc<Instance>, String) {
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

#[tokio::test]
async fn browser_approval_signs_in_and_survives_relaunch_without_exposing_the_credential() {
    let desk = desk().await;
    assert_eq!(desk.status(&desk.host).await, "claimed");
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");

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
    let known = relaunched.connections();
    assert_eq!(known.current.as_deref(), Some(desk.connection.as_str()));
    assert_eq!(known.connections[0].address.to_string(), desk.address);
    assert_eq!(desk.status(&relaunched).await, "signed_in");
    let saved = std::fs::read_to_string(desk.dir.join("connections.json")).expect("saved list");
    assert!(!saved.contains(TOKEN));
}

#[tokio::test]
async fn forged_and_repeated_callbacks_change_nothing() {
    let desk = desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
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
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let (status, location) = desk.back(&[("code", ""), ("error", "access_denied")]).await;
    assert_eq!(
        (status, location.ends_with("?result=cancelled")),
        (303, true)
    );
    assert_eq!(desk.host.finish_sign_in(&started.id).await, Outcome::Denied);

    let cancelled = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start again");
    desk.host.cancel_sign_in(&cancelled.id);
    assert_eq!(
        desk.host.finish_sign_in(&cancelled.id).await,
        Outcome::Cancelled
    );
    assert_eq!(desk.back(&[]).await.0, 0);

    // A new attempt retires the previous one and its link.
    let old = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("old");
    let old_state = desk.param("state");
    let current = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("current");
    assert_ne!(old_state, desk.param("state"));
    assert_eq!(desk.host.finish_sign_in(&old.id).await, Outcome::Cancelled);
    desk.host.reopen_sign_in(&current.id).await.expect("reopen");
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
    desk.sends_nothing_private(HostError::Replaced).await;
    // One that is starting, or does not give a real ID, may still be the right one.
    *desk.instance.stalled.lock().expect("stalled") = true;
    desk.sends_nothing_private(HostError::Unavailable).await;
    *desk.instance.stalled.lock().expect("stalled") = false;
    "someone".clone_into(&mut desk.instance.id.lock().expect("id"));
    desk.sends_nothing_private(HostError::Unavailable).await;
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(matches!(
        desk.host.begin_sign_in(&desk.connection).await,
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
            &desk.connection,
            "POST",
            "/api/sessions/revoke",
            Some("{}".into()),
        )
        .await
        .expect("sign out");
    assert_eq!(desk.status(&desk.host).await, "claimed");
    assert_eq!(desk.status(&desk.host()).await, "claimed");

    // Revoked from another device: explain once, then forget.
    desk.signed_in().await;
    desk.instance.end_all();
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.status(&desk.host()).await, "claimed");
}

#[tokio::test]
async fn an_unprotected_credential_is_revoked_instead_of_kept() {
    let desk = desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    desk.lock_vault();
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
        assert!(
            desk.host.begin_sign_in(&desk.connection).await.is_err(),
            "{url}"
        );
    }
    assert!(desk.opened.lock().expect("opened").is_empty());
    *desk.instance.authorize_url.lock().expect("url") = None;
    desk.signed_in().await;

    let get = |connection: String, path: &'static str| {
        let host = &desk.host;
        async move { host.request(&connection, "GET", path, None).await }
    };
    assert!(matches!(
        get("not-a-connection".into(), "/api/readiness").await,
        Err(HostError::Moved)
    ));
    let before = desk.instance.paths().len();
    let secret = [
        "client-authorization",
        "client-authorization/approve",
        "client-authorization/exchange",
        "terminal-sign-in/answer",
        "agent-access/answer",
        "account/email",
        "account/password",
        "accounts",
        "accounts/reset",
        "accounts/reset/cancel",
    ];
    for path in secret.iter().flat_map(|name| {
        let encoded = name.replacen('-', "%2d", 1).replacen('l', "%6c", 1);
        [
            format!("/api/{name}"),
            format!("/api//{name}"),
            format!("//api/{name}"),
            format!("/api/{name}/"),
            format!("/api/./{name}"),
            format!("/api/x/../{name}"),
            format!("/api/{encoded}"),
            format!("/api/workspaces/{ID}/../../{name}"),
            format!("/api/workspaces//{name}"),
        ]
    }) {
        desk.refuses(&path).await;
    }
    for path in [
        "",
        "/",
        "/api",
        "/api/",
        "//evil.example/api/sessions",
        "/api/../secret",
        "/api/%2e%2e/sessions",
        "/api//sessions",
        "/api/sessions/",
        "/api/sessions//revoke",
        "/api/Sessions",
        "/api/readiness?y=1",
        "/api/readiness#y",
        "/api/readiness%2f",
        "/api/workspaces//open",
        "/api/workspaces/../open",
        "/api/workspaces/north/open",
        "/api/unknown",
        // The app forwards these, spelled in one way only.
        "/api/Sign-in",
        "/api/sign-in/",
        "/api//sign-in",
        "/api/%73ign-in",
        "/api/x/../sign-in",
        "/api/password",
        "/api/password/link/",
        "/api/claim?password=synthetic",
    ] {
        desk.refuses(path).await;
    }
    assert_eq!(desk.instance.paths().len(), before);
    *desk.instance.redirect.lock().expect("redirect") = true;
    let reply = get(desk.connection.clone(), "/api/readiness")
        .await
        .expect("reply");
    assert_eq!(reply.status, 307);
    assert!(!desk.instance.paths().contains(&"/api/stolen".into()));
}

/// The paths that a page can ask the native side for, and those that it cannot. The description of
/// the API names every operation, so a new one is noticed.
async fn forwarded_and_kept(desk: &Desk) -> (Vec<String>, Vec<String>) {
    let described = include_str!("../../../packages/api-client/openapi.json");
    let described: Value = serde_json::from_str(described).expect("JSON");
    let (mut forwarded, mut kept) = (Vec::new(), Vec::new());
    for (path, operations) in described["paths"].as_object().expect("paths") {
        for method in operations.as_object().expect("operations").keys() {
            let at = path
                .replace("{workspace_id}", ID)
                .replace("{picture_id}", ID);
            let method = method.to_uppercase();
            let reply = desk
                .host
                .request(&desk.connection, &method, &at, None)
                .await;
            match reply {
                // Revoking a session on the way signs this device out.
                Ok(_) | Err(HostError::Unavailable) => forwarded.push(path.clone()),
                Err(error) => {
                    assert!(matches!(error, HostError::Blocked), "{path}: {error}");
                    kept.push(path.clone());
                }
            }
        }
    }
    forwarded.sort();
    kept.sort();
    (forwarded, kept)
}

#[tokio::test]
async fn every_operation_is_either_forwarded_or_kept_from_the_page() {
    let desk = desk().await;
    desk.signed_in().await;
    let (forwarded, kept) = forwarded_and_kept(&desk).await;
    // Whoever adds one says here what a page can do with it.
    assert_eq!(
        forwarded,
        [
            "/api/account",
            "/api/account/name",
            "/api/account/photo",
            "/api/account/photo/remove",
            "/api/address",
            "/api/agents",
            "/api/agents/disconnect",
            // The native side takes the session out of the answer to these.
            "/api/claim",
            "/api/health",
            "/api/invitations/accept",
            "/api/invitations/join",
            "/api/invitations/preview",
            // These give out no session.
            "/api/password/link",
            "/api/password/reset",
            // Only an image that the instance made, and only for those who may see it.
            "/api/pictures/{picture_id}",
            "/api/readiness",
            "/api/sessions",
            "/api/sessions/revoke",
            "/api/sign-in",
            // An administrator may update the instance from here, whichever it is.
            "/api/version",
            "/api/version/check",
            "/api/version/daily",
            "/api/version/dismiss",
            "/api/version/update",
            "/api/workspaces",
            "/api/workspaces/create",
            "/api/workspaces/{workspace_id}/blocks",
            "/api/workspaces/{workspace_id}/blocks/add",
            "/api/workspaces/{workspace_id}/blocks/changes",
            "/api/workspaces/{workspace_id}/blocks/edit",
            "/api/workspaces/{workspace_id}/blocks/remove",
            "/api/workspaces/{workspace_id}/blocks/share",
            "/api/workspaces/{workspace_id}/crm/settings",
            "/api/workspaces/{workspace_id}/crm/settings/change",
            "/api/workspaces/{workspace_id}/delete",
            "/api/workspaces/{workspace_id}/invitations",
            "/api/workspaces/{workspace_id}/invitations/create",
            "/api/workspaces/{workspace_id}/invitations/replace",
            "/api/workspaces/{workspace_id}/invitations/revoke",
            "/api/workspaces/{workspace_id}/layout",
            "/api/workspaces/{workspace_id}/leave",
            "/api/workspaces/{workspace_id}/members",
            "/api/workspaces/{workspace_id}/members/remove",
            "/api/workspaces/{workspace_id}/members/role",
            "/api/workspaces/{workspace_id}/open",
            "/api/workspaces/{workspace_id}/picture",
            "/api/workspaces/{workspace_id}/picture/remove",
            "/api/workspaces/{workspace_id}/records/erase",
            "/api/workspaces/{workspace_id}/records/fields",
            "/api/workspaces/{workspace_id}/records/history",
            "/api/workspaces/{workspace_id}/records/ids",
            "/api/workspaces/{workspace_id}/records/list",
            "/api/workspaces/{workspace_id}/records/read",
            "/api/workspaces/{workspace_id}/records/save",
            "/api/workspaces/{workspace_id}/records/similar",
            "/api/workspaces/{workspace_id}/records/undo",
            "/api/workspaces/{workspace_id}/rename",
            "/api/workspaces/{workspace_id}/settings",
            "/api/workspaces/{workspace_id}/transfer",
        ]
    );
    assert_eq!(
        kept,
        [
            "/api/account/email",
            "/api/account/password",
            "/api/accounts",
            "/api/accounts/administrators",
            "/api/accounts/administrators/remove",
            "/api/accounts/reset",
            "/api/accounts/reset/cancel",
            "/api/address/certificate",
            "/api/address/check",
            "/api/address/domain",
            "/api/address/domain/remove",
            "/api/address/proof",
            "/api/agent-access/answer",
            "/api/agent-access/preview",
            "/api/client-authorization",
            "/api/client-authorization/approve",
            "/api/client-authorization/exchange",
            "/api/terminal-sign-in/answer",
            "/api/terminal-sign-in/collect",
            "/api/terminal-sign-in/preview",
            "/api/terminal-sign-in/start",
        ]
    );
}

#[tokio::test]
async fn an_instance_that_cannot_say_who_it_is_gets_nothing_and_ends_nothing() {
    let desk = desk().await;
    desk.signed_in().await;
    *desk.instance.stalled.lock().expect("stalled") = true;
    let before = desk.instance.credentials_sent();
    assert_eq!(desk.status(&desk.host).await, "needs_attention");
    desk.sends_nothing_private(HostError::Unavailable).await;
    assert_eq!(desk.instance.credentials_sent(), before);
    *desk.instance.stalled.lock().expect("stalled") = false;
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);

    // The same goes for a session that the vault will not hand over.
    let relaunched = Desk {
        host: desk.host(),
        instance: desk.instance.clone(),
        address: desk.address.clone(),
        connection: desk.connection.clone(),
        opened: desk.opened.clone(),
        store: desk.store.clone(),
        dir: desk.dir.join("relaunched"),
    };
    desk.lock_vault();
    relaunched
        .sends_nothing_private(HostError::Unavailable)
        .await;
}

#[tokio::test]
async fn a_lost_answer_to_the_exchange_leaves_no_session_behind() {
    let desk = desk().await;
    let sign_in = || async {
        let started = desk
            .host
            .begin_sign_in(&desk.connection)
            .await
            .expect("start");
        let (_, location) = desk.back(&[]).await;
        (desk.host.finish_sign_in(&started.id).await, location)
    };
    let asked = |desk: &Desk| {
        let seen = desk.instance.seen.lock().expect("requests").clone();
        let asked = seen.iter().filter(|(path, ..)| path.ends_with("/exchange"));
        asked.map(|(.., body)| body.clone()).collect::<Vec<_>>()
    };

    // The session was issued, and the app never heard of it.
    *desk.instance.lost.lock().expect("lost") = (0, 1);
    let (outcome, location) = sign_in().await;
    assert_eq!(outcome, Outcome::Failed);
    assert!(location.ends_with("?result=failed"));
    assert_eq!(desk.instance.live(), Vec::<String>::new());
    let requests = asked(&desk);
    assert_eq!(requests.len(), 2, "asked once more, and only once");
    assert_eq!(requests[0], requests[1]);
    assert_eq!(desk.statuses().await, ["claimed", "claimed"]);

    // The question itself was lost, so asking again signs the person in.
    *desk.instance.lost.lock().expect("lost") = (1, 0);
    assert_eq!(sign_in().await.0, Outcome::Connected);
    assert_eq!(desk.instance.live(), [format!("{TOKEN}-2")]);

    // Nothing answers. The app stops asking.
    *desk.instance.lost.lock().expect("lost") = (9, 0);
    assert_eq!(sign_in().await.0, Outcome::Failed);
    assert_eq!(asked(&desk).len(), 6);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn another_run_of_the_app_keeps_the_newer_session_it_saved() {
    let desk = desk().await;
    desk.signed_in().await;
    // This run remembers the first session while another one replaces it.
    let other = desk.host();
    let started = other.begin_sign_in(&desk.connection).await.expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(other.finish_sign_in(&started.id).await, Outcome::Connected);
    let second = format!("{TOKEN}-2");
    desk.only_live(&second).await;
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.entry().get_password().expect("saved"), second);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);

    // Signing in here ends the session that was saved, whoever saved it.
    let started = other.begin_sign_in(&desk.connection).await.expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(other.finish_sign_in(&started.id).await, Outcome::Connected);
    desk.only_live(&format!("{TOKEN}-3")).await;
    desk.signed_in().await;
    desk.only_live(&format!("{TOKEN}-4")).await;
}

#[tokio::test]
async fn a_session_kept_by_a_locked_vault_ends_when_the_next_one_replaces_it() {
    let desk = desk().await;
    desk.signed_in().await;
    let relaunched = desk.host();
    desk.lock_vault();
    assert_eq!(desk.status(&relaunched).await, "claimed");
    let started = relaunched
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        relaunched.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    desk.only_live(&format!("{TOKEN}-2")).await;
}

#[tokio::test]
async fn an_unused_session_is_not_shown_to_a_replacement_at_its_address() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    desk.host.cancel_sign_in(&started.id);
    // Another installation takes over before the unused session can be ended.
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    reply.open.notify_one();
    approved.await.expect("answer page");
    assert_eq!(desk.instance.credentials_sent(), before);
}

/// An app of tomorrow, one level above the server of today.
const TOMORROW: Client = Client {
    level: API_LEVEL + 1,
    oldest_server: API_LEVEL,
    added: &[
        Added {
            path: "/api/workspaces/{workspace_id}/leave",
            field: None,
            level: API_LEVEL + 1,
        },
        Added {
            path: "/api/workspaces/{workspace_id}/blocks/edit",
            field: Some("glyph"),
            level: API_LEVEL + 1,
        },
    ],
};

#[tokio::test]
async fn a_newer_and_an_older_server_inside_the_range_work_as_before() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.instance.update(9, 1);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    let tomorrow = desk.host().for_client(&TOMORROW);
    desk.instance.update(API_LEVEL, 1);
    assert_eq!(status_of(&tomorrow, &desk.connection).await, "signed_in");
}

#[tokio::test]
async fn an_app_and_a_server_that_do_not_fit_stop_before_a_sign_in() {
    for (api_level, oldest_client, why) in [
        (9, BEYOND, HostError::ClientTooOld),
        (0, 0, HostError::ServerTooOld),
    ] {
        let desk = desk().await;
        desk.instance.update(api_level, oldest_client);
        let (other, address) = serve(OTHER).await;
        other.update(api_level, oldest_client);
        assert_eq!(desk.host.connect(&address, None).await, Err(why));
        assert_eq!(desk.host.connections().connections.len(), 1);
        let begun = desk.host.begin_sign_in(&desk.connection).await;
        assert_eq!(begun.err(), Some(why));
        let shown = desk.host.open_instance(&desk.connection).await;
        assert_eq!(shown.err(), Some(why));
        assert_eq!(*desk.opened.lock().expect("opened"), Vec::<String>::new());
        assert_eq!(private(&desk.instance), Vec::<String>::new());
        assert_eq!(private(&other), Vec::<String>::new());
    }
    // One from before the levels says nothing about them.
    let desk = desk().await;
    *desk.instance.levels.lock().expect("levels") = Some(json!({"status":"ok"}));
    let begun = desk.host.begin_sign_in(&desk.connection).await;
    assert_eq!(begun.err(), Some(HostError::ServerTooOld));
}

#[tokio::test]
async fn a_server_that_is_updated_while_the_app_is_connected_gets_nothing_more() {
    let desk = desk().await;
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    for (api_level, oldest_client, why) in [
        (9, BEYOND, HostError::ClientTooOld),
        (0, 0, HostError::ServerTooOld),
    ] {
        desk.instance.update(api_level, oldest_client);
        let before = desk.instance.credentials_sent();
        desk.sends_nothing_private(why).await;
        // The page asks for these first, and learns it from the same answer.
        for path in ["/api/health", "/api/readiness"] {
            let reply = desk.host.request(&desk.connection, "GET", path, None).await;
            assert_eq!(reply.err(), Some(why), "{path}");
        }
        assert_eq!(desk.instance.credentials_sent(), before);
    }
    // Nobody signed out, so whoever updates goes on where they were.
    desk.instance.update(API_LEVEL + 1, 1);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn an_update_in_the_middle_of_a_sign_in_or_a_farewell_sends_no_secret() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(&desk.connection).await;
    let started = started.expect("start");
    desk.instance.update(9, BEYOND);
    assert_eq!(desk.back(&[]).await.0, 303);
    let outcome = desk.host.finish_sign_in(&started.id).await;
    assert_eq!(outcome, Outcome::Failed);
    let asked = desk.instance.paths();
    assert!(!asked.iter().any(|path| path.ends_with("/exchange")));

    desk.instance.update(API_LEVEL, 1);
    desk.signed_in().await;
    desk.instance.update(9, BEYOND);
    let before = desk.instance.credentials_sent();
    let forgotten = desk.host.forget(&desk.connection).await;
    assert_eq!(forgotten, Ok(Forgotten { ended: false }));
    assert_eq!(desk.instance.credentials_sent(), before);
}

#[tokio::test]
async fn on_an_older_server_only_what_it_lacks_stops() {
    let desk = desk().await;
    desk.signed_in().await;
    let tomorrow = desk.host().for_client(&TOMORROW);
    let ask = async |path: &str, body: &str| {
        let path = format!("/api/workspaces/{OTHER}/{path}");
        let sent = tomorrow.request(&desk.connection, "POST", &path, Some(body.to_owned()));
        sent.await.map(|reply| reply.status)
    };
    let lacks = Err(HostError::NeedsNewerServer);
    assert_eq!(ask("leave", "{}").await, lacks);
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"glyph":"book"}}"#).await,
        lacks
    );
    let asked = desk.instance.paths();
    assert!(!asked.iter().any(|path| path.contains(OTHER)), "{asked:?}");
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"name":"Wiki"}}"#).await,
        Ok(200)
    );
    assert_eq!(ask("blocks", "{}").await, Ok(200));

    desk.instance.update(API_LEVEL + 1, 1);
    assert_eq!(ask("leave", "{}").await, Ok(200));
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"glyph":"book"}}"#).await,
        Ok(200)
    );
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
        let error = desk.host.connect(invalid, None).await.expect_err(invalid);
        assert!(matches!(error, HostError::InvalidAddress), "{invalid}");
        assert!(!error.to_string().contains("private"));
    }
    for insecure in ["http://example.test", "http://192.168.1.4:3001"] {
        assert!(matches!(
            desk.host.connect(insecure, None).await,
            Err(HostError::InsecureAddress)
        ));
    }
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("port");
    let port = closed.local_addr().expect("address").port();
    drop(closed);
    assert!(matches!(
        desk.host.connect(&format!("127.0.0.1:{port}"), None).await,
        Err(HostError::Unreachable)
    ));
    let stranger = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("listen");
    let address = stranger.local_addr().expect("address").to_string();
    tokio::spawn(async move { axum::serve(stranger, Router::new()).await });
    assert!(matches!(
        desk.host.connect(&address, None).await,
        Err(HostError::NotSnowblocks)
    ));
    let known = desk.host.connections();
    assert_eq!(known.connections.len(), 1, "a failed attempt adds nothing");
    assert_eq!(known.current.as_deref(), Some(desk.connection.as_str()));
}

/// Approve in the browser without waiting for the answer page.
fn approve(desk: &Arc<Desk>) -> tokio::task::JoinHandle<(u16, String)> {
    let desk = desk.clone();
    tokio::spawn(async move { desk.back(&[]).await })
}

fn check_status(desk: &Arc<Desk>) -> tokio::task::JoinHandle<String> {
    let desk = desk.clone();
    tokio::spawn(async move { desk.status(&desk.host).await })
}

/// Long enough for an operation that does not wait its turn to finish.
async fn settle() {
    tokio::time::sleep(Duration::from_millis(100)).await;
}

#[tokio::test]
async fn a_late_answer_to_a_cancelled_sign_in_leaves_the_next_one_alone() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    let first = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    desk.host.cancel_sign_in(&first.id);

    // The retry does not wait for the delayed answer.
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    reply.open.notify_one();
    let (_, location) = approved.await.expect("answer page");
    assert!(location.ends_with("?result=cancelled"));

    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    assert_eq!(desk.instance.live(), [format!("{TOKEN}-2")]);
}

#[tokio::test]
async fn cancelling_while_the_vault_saves_never_activates_the_session() {
    let (desk, vault) = slow_desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    vault.at(Step::Write);
    let approved = approve(&desk);
    vault.reached().await;
    desk.host.cancel_sign_in(&started.id);
    let during = check_status(&desk);
    settle().await;
    vault.resume();
    let (_, location) = approved.await.expect("answer page");
    assert!(location.ends_with("?result=cancelled"));
    assert_eq!(during.await.expect("status"), "claimed");
    assert_eq!(desk.statuses().await, ["claimed", "claimed"]);
    assert_eq!(desk.instance.live(), Vec::<String>::new());

    // The same cancellation keeps a session this device already had.
    desk.signed_in().await;
    let kept = desk.instance.live();
    let again = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start again");
    vault.at(Step::Write);
    let approved = approve(&desk);
    vault.reached().await;
    desk.host.cancel_sign_in(&again.id);
    vault.resume();
    approved.await.expect("answer page");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    assert_eq!(desk.instance.live(), kept);
}

#[tokio::test]
async fn a_slow_removal_of_an_ended_session_spares_a_new_sign_in() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    desk.instance.end_all();
    vault.at(Step::Remove);
    let ended = check_status(&desk);
    vault.reached().await;
    let retry = tokio::spawn({
        let desk = desk.clone();
        async move { desk.signed_in().await }
    });
    settle().await;
    vault.resume();
    retry.await.expect("retry");
    assert_eq!(ended.await.expect("status"), "session_ended");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn an_ended_session_the_vault_will_not_remove_is_not_used_again() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.instance.end_all();
    desk.lock_vault();
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.status(&desk.host).await, "claimed");
}

#[tokio::test]
async fn signing_in_again_ends_the_session_it_replaces() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.signed_in().await;
    desk.only_live(&format!("{TOKEN}-2")).await;
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn a_slow_start_does_not_retire_a_newer_sign_in() {
    let desk = Arc::new(desk().await);
    let page = desk.instance.delay("/api/client-authorization");
    let first = tokio::spawn({
        let (host, connection) = (desk.host.clone(), desk.connection.clone());
        async move { host.begin_sign_in(&connection).await }
    });
    page.reached().await;
    let second = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    page.open.notify_one();
    assert!(matches!(
        first.await.expect("first start"),
        Err(HostError::Moved)
    ));
    assert_eq!(desk.opened.lock().expect("opened").len(), 1);
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        desk.host.finish_sign_in(&second.id).await,
        Outcome::Connected
    );
}

#[tokio::test]
async fn a_busy_vault_entry_does_not_hold_up_another_installation() {
    let (desk, vault) = slow_desk().await;
    vault.at(Step::Read);
    let waiting = check_status(&desk);
    vault.reached().await;
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let other = tokio::time::timeout(Duration::from_secs(5), desk.status(&desk.host)).await;
    vault.resume();
    assert_eq!(other.expect("no waiting"), "claimed");
    waiting.await.expect("status");
}

#[tokio::test]
async fn opening_a_page_checks_the_destination_again_and_reports_a_failed_launch() {
    let desk = desk().await;
    let page = "https://crm.example/pipeline?view=1#top";
    desk.host.open_page(page).await.expect("open");
    for refused in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://user:private@crm.example/",
        "tauri://localhost/",
        "http://tauri.localhost/",
        "x-apple.systempreferences:",
        "/settings",
        "",
    ] {
        assert_eq!(
            desk.host.open_page(refused).await,
            Err(HostError::Blocked),
            "{refused}"
        );
    }
    assert_eq!(*desk.opened.lock().expect("opened"), [page]);

    let store = mock::Store::new().expect("store");
    let broken = Host::new(store, "test", &desk.dir, None, |_| {
        Err(std::io::Error::other("no browser"))
    })
    .expect("host");
    assert_eq!(broken.open_page(page).await, Err(HostError::Browser));
}

/// What anyone may ask, and what says nothing about whoever does.
fn is_public(path: &str) -> bool {
    ["/api/health", "/api/readiness"].contains(&path)
}

/// What an instance was sent, apart from questions that anyone may ask.
fn private(instance: &Instance) -> Vec<String> {
    let seen = instance.seen.lock().expect("requests").clone();
    seen.into_iter()
        .filter(|(path, proof, _)| proof.is_some() || !is_public(path))
        .map(|(path, ..)| path)
        .collect()
}

async fn status_of(host: &Host, connection: &str) -> String {
    let reply = host
        .request(connection, "GET", "/api/readiness", None)
        .await
        .expect("readiness");
    let body: Value = serde_json::from_str(&reply.body).expect("JSON");
    body["status"].as_str().expect("status").to_owned()
}

fn saved_list(desk: &Desk) -> String {
    std::fs::read_to_string(desk.dir.join("connections.json")).expect("saved list")
}

fn entry_at(desk: &Desk, address: &str) -> keyring_core::Result<String> {
    Entry::new_in_store(&desk.store, "test", &format!("{ID}@{address}"))
        .expect("entry")
        .get_password()
}

#[tokio::test]
async fn two_instances_each_keep_their_own_session_and_survive_a_relaunch() {
    let desk = desk().await;
    desk.signed_in().await;
    let (other, address) = serve(OTHER).await;
    let second = connected(desk.host.connect(&address, None).await).id;
    assert_ne!(second, desk.connection);
    assert_eq!(status_of(&desk.host, &second).await, "claimed");
    assert_eq!(private(&other), Vec::<String>::new());
    // Both work in any order, whichever is shown.
    desk.host.select(&second).expect("select");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    let known = desk.host().connections();
    assert_eq!(known.current, Some(second.clone()));
    let ids: Vec<_> = known.connections.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, [desk.connection.as_str(), second.as_str()]);
    // Choosing one that is there already adds nothing.
    let again = connected(desk.host.connect(&address, None).await).id;
    assert_eq!(again, second);
    assert_eq!(desk.host.select("gone"), Err(HostError::Moved));
}

#[tokio::test]
async fn an_instance_at_another_address_gets_nothing_until_the_person_signs_in_there() {
    let desk = desk().await;
    desk.signed_in().await;
    // Anyone can present an ID.
    let (claims, address) = serve(ID).await;
    let chosen = desk.host.connect(&address, None).await.expect("ask");
    let Chosen::Known { connection, .. } = chosen else {
        panic!("nobody was asked");
    };
    assert_eq!(connection.id, desk.connection);
    assert_eq!(desk.host.connections().connections.len(), 1);
    assert_eq!(desk.status(&desk.host).await, "signed_in");

    // The person says that it moved. The session it had stays behind and ends there.
    let late = desk.connection.clone();
    let moved = connected(desk.host.connect(&address, Some(&late)).await);
    assert_ne!(moved.id, late);
    assert_eq!(status_of(&desk.host, &moved.id).await, "claimed");
    let work = desk.host.request(&late, "POST", "/api/workspaces", None);
    assert_eq!(work.await.err(), Some(HostError::Moved));
    let list = desk
        .host
        .request(&moved.id, "POST", "/api/workspaces", None);
    assert_eq!(list.await.err(), Some(HostError::Unavailable));
    assert_eq!(private(&claims), Vec::<String>::new());
    assert!(entry_at(&desk, &desk.address).is_err());
    tokio::time::timeout(Duration::from_secs(5), async {
        while !desk.instance.live().is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("the earlier session ends");
    assert_eq!(desk.host().connections().connections, [moved]);
}

#[tokio::test]
async fn a_new_address_has_to_serve_the_same_installation() {
    let desk = desk().await;
    desk.signed_in().await;
    let (stranger, address) = serve(OTHER).await;
    let moved = desk.host.connect(&address, Some(&desk.connection)).await;
    assert_eq!(moved, Err(HostError::Replaced));
    // Also when this device has a connection to that one. It must not open instead.
    let other = connected(desk.host.connect(&address, None).await);
    let moved = desk.host.connect(&address, Some(&desk.connection)).await;
    assert_eq!(moved, Err(HostError::Replaced));
    assert_eq!(
        connected(desk.host.connect(&address, Some(&other.id)).await),
        other
    );
    assert_eq!(private(&stranger), Vec::<String>::new());
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn a_new_installation_at_an_old_address_starts_as_another_connection() {
    let desk = desk().await;
    desk.signed_in().await;
    let early = desk.host.trust(&desk.connection, OTHER).await;
    assert_eq!(early, Err(HostError::Replaced), "it does not answer there");
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    // Connecting to a familiar address again is no consent.
    let same = connected(desk.host.connect(&desk.address, None).await);
    assert_eq!(same.id, desk.connection);
    desk.sends_nothing_private(HostError::Replaced).await;

    let next = desk
        .host
        .trust(&desk.connection, OTHER)
        .await
        .expect("trust");
    assert_ne!(next.id, desk.connection);
    assert_eq!(status_of(&desk.host, &next.id).await, "claimed");
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, [next]);
}

#[tokio::test]
async fn forgetting_ends_the_session_and_leaves_nothing_here() {
    let desk = desk().await;
    desk.signed_in().await;
    let other = desk.host();
    assert_eq!(desk.status(&other).await, "signed_in");
    assert!(
        desk.host
            .forget(&desk.connection)
            .await
            .expect("forget")
            .ended
    );
    assert_eq!(desk.instance.live(), Vec::<String>::new());
    assert!(entry_at(&desk, &desk.address).is_err());
    assert!(!saved_list(&desk).contains(&desk.address));
    // Another run of the app still has the session in memory, and may not use it.
    let before = desk.instance.paths().len();
    let late = other.request(&desk.connection, "POST", "/api/workspaces", None);
    assert_eq!(late.await.err(), Some(HostError::Moved));
    assert_eq!(desk.instance.paths().len(), before);
    assert_eq!(other.connections().connections, []);
    // Coming back starts with signing in.
    let back = connected(desk.host.connect(&desk.address, None).await);
    assert_eq!(status_of(&desk.host, &back.id).await, "claimed");
}

#[tokio::test]
async fn forgetting_works_when_nobody_answers_and_says_what_is_left() {
    let desk = desk().await;
    desk.signed_in().await;
    // Another installation answers there, which must not see the session.
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    assert!(
        !desk
            .host
            .forget(&desk.connection)
            .await
            .expect("forget")
            .ended
    );
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, []);
}

#[tokio::test]
async fn a_vault_that_keeps_the_session_keeps_the_connection() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    let keep = |on| vault.keeps.store(on, std::sync::atomic::Ordering::Relaxed);
    keep(true);
    let stuck = desk.host.forget(&desk.connection).await;
    assert_eq!(stuck, Err(HostError::Storage));
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    keep(false);
    desk.host.forget(&desk.connection).await.expect("again");
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, []);
}

#[tokio::test]
async fn a_sign_in_that_ends_after_its_connection_leaves_no_session() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    desk.host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    // Forgotten in another run of the app, which knows nothing of this sign-in.
    desk.host().forget(&desk.connection).await.expect("forget");
    reply.open.notify_one();
    let (_, location) = approved.await.expect("answer page");
    assert!(!location.ends_with("?result=connected"), "{location}");
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.instance.live(), Vec::<String>::new());
}

#[tokio::test]
async fn forgetting_ends_a_sign_in_that_is_waiting_for_its_answer() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(&desk.connection).await;
    let started = started.expect("start");
    desk.host.forget(&desk.connection).await.expect("forget");
    let ending = desk.host.finish_sign_in(&started.id);
    let outcome = tokio::time::timeout(Duration::from_secs(1), ending).await;
    assert_eq!(outcome.expect("an answer"), Outcome::Cancelled);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_session_that_another_run_saves_while_its_connection_goes_is_removed_too() {
    let desk = desk().await;
    desk.signed_in().await;
    // Changing the list waits for this, as for another run that changes it.
    let list = std::fs::File::create(desk.dir.join("connections.lock")).expect("lock file");
    list.lock().expect("lock");
    let forgetting = tokio::spawn({
        let (host, connection) = (desk.host.clone(), desk.connection.clone());
        async move { host.forget(&connection).await }
    });
    tokio::time::timeout(Duration::from_secs(5), async {
        while entry_at(&desk, &desk.address).is_ok() {
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    })
    .await
    .expect("the session is taken first");
    Entry::new_in_store(&desk.store, "test", &format!("{ID}@{}", desk.address))
        .expect("entry")
        .set_password("later")
        .expect("save");
    list.unlock().expect("unlock");
    forgetting.await.expect("task").expect("forget");
    assert!(entry_at(&desk, &desk.address).is_err());
}

#[tokio::test]
async fn a_request_that_waited_for_the_vault_stays_here_once_its_connection_is_gone() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    let host = desk.host();
    vault.at(Step::Read);
    let waiting = tokio::spawn({
        let (host, connection) = (host.clone(), desk.connection.clone());
        async move {
            host.request(&connection, "POST", "/api/workspaces", None)
                .await
        }
    });
    vault.reached().await;
    let before = desk.instance.credentials_sent();
    let list = desk.dir.join("connections.json");
    std::fs::write(list, r#"{"connections":[],"current":null}"#).expect("forgotten elsewhere");
    vault.resume();
    let reply = waiting.await.expect("request");
    assert_eq!(reply.err(), Some(HostError::Moved));
    assert_eq!(desk.instance.credentials_sent(), before);
}

#[tokio::test]
async fn the_connection_of_an_earlier_version_goes_on_without_a_new_sign_in() {
    let desk = desk().await;
    desk.signed_in().await;
    std::fs::remove_file(desk.dir.join("connections.json")).expect("remove");
    let earlier = desk.dir.join("connection.json");
    std::fs::write(&earlier, json!({ "address": desk.address }).to_string()).expect("write");
    let host = desk.host();
    let known = host.connections();
    let [adopted] = known.connections.as_slice() else {
        panic!("{known:?}");
    };
    assert_eq!(known.current.as_ref(), Some(&adopted.id));
    assert_eq!(adopted.address.to_string(), desk.address);
    assert!(!earlier.exists(), "forgetting must be able to remove it");
    // Until it is settled which installation it is for, no session leaves.
    let before = desk.instance.credentials_sent();
    assert_eq!(status_of(&host, &adopted.id).await, "claimed");
    assert_eq!(desk.instance.credentials_sent(), before);
    host.trust(&adopted.id, ID).await.expect("trust");
    assert_eq!(status_of(&host, &adopted.id).await, "signed_in");
    assert_eq!(
        status_of(&desk.host(), &adopted.id).await,
        "signed_in",
        "the next start knows it too"
    );
    assert_eq!(host.trust(&adopted.id, "x").await, Err(HostError::Blocked));
}

#[tokio::test]
async fn forgetting_what_an_earlier_version_left_claims_nothing_about_its_session() {
    let desk = desk().await;
    desk.signed_in().await;
    std::fs::remove_file(desk.dir.join("connections.json")).expect("remove");
    let earlier = desk.dir.join("connection.json");
    std::fs::write(&earlier, json!({ "address": desk.address }).to_string()).expect("write");
    let host = desk.host();
    let adopted = host.connections().current.expect("adopted");
    let before = desk.instance.credentials_sent();
    // Nobody confirmed whose session that is, so it goes nowhere, and may still be open.
    assert!(!host.forget(&adopted).await.expect("forget").ended);
    assert_eq!(desk.instance.credentials_sent(), before);
    assert_eq!(desk.instance.live().len(), 1);
    assert_eq!(host.connections().connections, []);
}

#[tokio::test]
async fn a_target_from_the_environment_is_for_this_run_only() {
    let desk = desk().await;
    let (_, address) = serve(OTHER).await;
    let start = |address: &str| {
        let preset = Address::parse(address).expect("address");
        Host::new(desk.store.clone(), "test", &desk.dir, Some(preset), |_| {
            Ok(())
        })
        .expect("host")
    };
    let host = start(&address);
    let known = host.connections();
    assert_eq!(known.connections.len(), 2);
    assert_eq!(known.current, Some(known.connections[1].id.clone()));
    let target = known.current.expect("target");
    host.trust(&target, OTHER).await.expect("trust");
    host.select(&target).expect("select");
    assert!(!saved_list(&desk).contains(&address));
    // One that is saved already is used as it is.
    let same = start(&desk.address).connections();
    assert_eq!(same.connections.len(), 1);
    assert_eq!(same.current.as_ref(), Some(&desk.connection));
}

#[tokio::test]
async fn an_instance_that_is_starting_can_be_connected_to_later() {
    let desk = desk().await;
    let (starting, address) = serve(OTHER).await;
    *starting.stalled.lock().expect("stalled") = true;
    let early = desk.host.connect(&address, None).await;
    assert_eq!(early, Err(HostError::NotReady));
    *starting.stalled.lock().expect("stalled") = false;
    connected(desk.host.connect(&address, None).await);
}

/// Two runs of the app change the list at the same time.
#[tokio::test(flavor = "multi_thread")]
async fn two_runs_of_the_app_lose_none_of_each_others_connections() {
    let desk = desk().await;
    let runs = [desk.host(), desk.host()];
    let mut adding = Vec::new();
    for at in 0..12_usize {
        let id = format!("0f1c3a52-6f5e-4c38-9f43-{at:012x}");
        let (_, address) = serve(&id).await;
        let host = runs[at % 2].clone();
        adding.push(tokio::spawn(async move {
            connected(host.connect(&address, None).await);
        }));
    }
    for one in adding {
        one.await.expect("added");
    }
    assert_eq!(desk.host().connections().connections.len(), 13);
}
