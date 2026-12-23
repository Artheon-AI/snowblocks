//! The native side of an instance connection. It keeps this device's session
//! out of the webview, attaches it to requests for the chosen instance and
//! signs in through the system browser.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use keyring_core::CredentialStore;
use reqwest::{Client, Method, Response, header, redirect};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};
use thiserror::Error;
use tracing::warn;

use crate::address::{Address, authorize_page};
use crate::config::is_external_page;
use crate::credentials::{Credentials, Replaced};
use crate::sign_in::{Attempt, Outcome, Started};

const TIMEOUT: Duration = Duration::from_secs(15);
const MAX_BODY: usize = 8 * 1024 * 1024;

/// Safe to show and log. Never carries an address, a credential or a response.
#[derive(Debug, Clone, Copy, Error, PartialEq, Eq)]
pub enum HostError {
    #[error("invalid_address")]
    InvalidAddress,
    #[error("insecure_address")]
    InsecureAddress,
    #[error("unreachable")]
    Unreachable,
    #[error("not_snowblocks")]
    NotSnowblocks,
    /// The address now serves another installation.
    #[error("replaced")]
    Replaced,
    /// The request was for a connection that is no longer selected.
    #[error("moved")]
    Moved,
    #[error("blocked")]
    Blocked,
    #[error("browser")]
    Browser,
    #[error("unavailable")]
    Unavailable,
}

impl Serialize for HostError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

#[derive(Debug, Serialize)]
pub struct Reply {
    pub status: u16,
    pub content_type: Option<String>,
    /// Finds this request in the instance's log.
    pub request_id: Option<String>,
    pub body: String,
}

#[derive(Debug, Serialize)]
pub struct Connection {
    /// The instance this app is connected to, if one has been chosen.
    pub address: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    address: String,
}

/// What came of asking for a session with an approved code.
enum Redeemed {
    Issued(String),
    Refused,
    /// No usable reply, so whether a session exists is unknown.
    Unanswered,
}

type Opener = dyn Fn(&str) -> io::Result<()> + Send + Sync;

/// Shared by every window and command. Cloning keeps the same connection.
#[derive(Clone)]
pub struct Host(Arc<Inner>);

struct Inner {
    local: Client,
    remote: Client,
    credentials: Credentials,
    file: PathBuf,
    open: Arc<Opener>,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    address: Option<Address>,
    attempt: Option<Attempt>,
    /// Counts sign-ins begun, so a slow start cannot retire a newer one.
    begun: u64,
}

fn client(local: bool) -> reqwest::Result<Client> {
    let platform = if cfg!(target_os = "macos") {
        "Macintosh"
    } else {
        "Linux"
    };
    let builder = Client::builder()
        .user_agent(format!(
            "Snowblocks/{} ({platform})",
            env!("CARGO_PKG_VERSION")
        ))
        .redirect(redirect::Policy::none())
        .timeout(TIMEOUT);
    if local { builder.no_proxy() } else { builder }.build()
}

/// The vault entry names both the installation and its address. A familiar
/// address or a copied public ID alone never selects a credential.
fn entry_name(address: &Address, instance: &str) -> String {
    format!("{instance}@{address}")
}

fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => matches!(b, b'0'..=b'9' | b'a'..=b'f'),
        })
}

/// The operations the webview may ask for, spelled exactly one way. Everything
/// else is refused, above all what would hand a credential to a page. A new
/// operation is added here on purpose.
fn is_allowed(method: &Method, path: &str) -> bool {
    let Some(path) = path.strip_prefix("/api/") else {
        return false;
    };
    let segments: Vec<_> = path.split('/').collect();
    if *method == Method::GET {
        return matches!(segments[..], ["health" | "readiness"]);
    }
    match segments[..] {
        ["sessions" | "workspaces"]
        | ["sessions", "revoke"]
        | ["workspaces", "create"]
        // Joining with a new account gives out a session, so that needs a browser.
        | ["invitations", "preview" | "accept"] => true,
        [
            "workspaces",
            id,
            "open" | "blocks" | "layout" | "members" | "invitations" | "transfer" | "leave" | "delete",
        ]
        | [
            "workspaces",
            id,
            "blocks",
            "changes" | "add" | "edit" | "remove",
        ]
        | ["workspaces", id, "members", "role" | "remove"]
        | [
            "workspaces",
            id,
            "invitations",
            "create" | "replace" | "resend" | "revoke",
        ] => is_uuid(id),
        _ => false,
    }
}

async fn read(mut response: Response) -> Result<Reply, HostError> {
    let status = response.status().as_u16();
    let text = |name: &str| {
        let value = response.headers().get(name)?;
        value.to_str().ok().map(ToOwned::to_owned)
    };
    let content_type = text(header::CONTENT_TYPE.as_str());
    let request_id = text("x-request-id");
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| HostError::Unreachable)? {
        if body.len() + chunk.len() > MAX_BODY {
            return Err(HostError::Unavailable);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Reply {
        status,
        content_type,
        request_id,
        body: String::from_utf8(body).map_err(|_| HostError::Unavailable)?,
    })
}

fn field(reply: &Reply, name: &str) -> Option<String> {
    let body: Value = serde_json::from_str(&reply.body).ok()?;
    Some(body.get(name)?.as_str()?.to_owned())
}

impl Host {
    /// # Errors
    /// Fails if the system TLS or HTTP client cannot start.
    pub fn new(
        vault: Arc<CredentialStore>,
        service: &str,
        dir: &Path,
        preset: Option<Address>,
        open: impl Fn(&str) -> io::Result<()> + Send + Sync + 'static,
    ) -> anyhow::Result<Self> {
        let file = dir.join("connection.json");
        let saved = || {
            let saved: Saved = serde_json::from_slice(&std::fs::read(&file).ok()?).ok()?;
            Address::parse(&saved.address).ok()
        };
        let state = State {
            address: preset.or_else(saved),
            ..State::default()
        };
        Ok(Self(Arc::new(Inner {
            local: client(true)?,
            remote: client(false)?,
            credentials: Credentials::new(vault, service),
            file,
            open: Arc::new(open),
            state: Mutex::new(state),
        })))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    #[must_use]
    pub fn connection(&self) -> Connection {
        Connection {
            address: self.state().address.as_ref().map(ToString::to_string),
        }
    }

    fn current(&self) -> Result<Address, HostError> {
        self.state().address.clone().ok_or(HostError::Moved)
    }

    /// Choose the instance this app talks to. Keeps the previous choice
    /// unless the new address answers as Snowblocks.
    ///
    /// # Errors
    /// Explains an address that is invalid, insecure or not Snowblocks.
    pub async fn connect(&self, raw: &str) -> Result<String, HostError> {
        let address = Address::parse(raw)?;
        let reply = self
            .send(&address, Method::GET, "/api/readiness", None, None)
            .await?;
        let known = match field(&reply, "status").as_deref() {
            Some("starting" | "needs_attention") => reply.status == 503,
            Some(_) => field(&reply, "instance_id").is_some_and(|id| is_uuid(&id)),
            None => false,
        };
        if !known {
            return Err(HostError::NotSnowblocks);
        }
        self.save(&address);
        let mut state = self.state();
        state.attempt = None;
        state.begun += 1;
        state.address = Some(address.clone());
        Ok(address.to_string())
    }

    fn save(&self, address: &Address) {
        let file = &self.0.file;
        let write = || {
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir)?;
            }
            let saved = Saved {
                address: address.to_string(),
            };
            std::fs::write(file, serde_json::to_vec(&saved)?)
        };
        if write().is_err() {
            warn!("Could not remember this connection. Choose it again after a restart.");
        }
    }

    async fn send(
        &self,
        address: &Address,
        method: Method,
        path: &str,
        body: Option<String>,
        token: Option<&str>,
    ) -> Result<Reply, HostError> {
        let response = self.send_raw(address, method, path, body, token).await?;
        read(response).await
    }

    async fn send_raw(
        &self,
        address: &Address,
        method: Method,
        path: &str,
        body: Option<String>,
        token: Option<&str>,
    ) -> Result<Response, HostError> {
        let client = if address.is_local() {
            &self.0.local
        } else {
            &self.0.remote
        };
        let mut request = client.request(method, format!("{address}{path}"));
        if let Some(body) = body {
            request = request
                .header(header::CONTENT_TYPE, "application/json")
                .body(body);
        }
        if let Some(token) = token {
            // Marks the header sensitive, which hides it from debug output.
            request = request.bearer_auth(token);
        }
        request.send().await.map_err(|_| HostError::Unreachable)
    }

    /// Forward one API operation for the webview.
    ///
    /// Asks the address who it is before attaching a credential. Unless it
    /// answers as an installation this device is signed in to, private
    /// operations stay here. The instance could only refuse them, and that
    /// refusal would read as the end of a session.
    ///
    /// # Errors
    /// Refuses other destinations and operations that issue credentials.
    /// `Unavailable` means that nothing was sent, so trying again is safe.
    pub async fn request(
        &self,
        intended: &str,
        method: &str,
        path: &str,
        body: Option<String>,
    ) -> Result<Reply, HostError> {
        let method = match method {
            "GET" => Method::GET,
            "POST" => Method::POST,
            _ => return Err(HostError::Blocked),
        };
        if !is_allowed(&method, path) {
            return Err(HostError::Blocked);
        }
        let address = self.current()?;
        if address.to_string() != intended {
            return Err(HostError::Moved);
        }
        if path == "/api/health" {
            return self.send(&address, method, path, body, None).await;
        }
        let readiness = self
            .send(&address, Method::GET, "/api/readiness", None, None)
            .await?;
        let name = field(&readiness, "instance_id")
            .filter(|id| is_uuid(id))
            .map(|id| entry_name(&address, &id));
        let token = match &name {
            Some(name) => self.0.credentials.read(name).await,
            None => None,
        };
        let (Some(name), Some(token)) = (name, token) else {
            return if path == "/api/readiness" {
                Ok(readiness)
            } else {
                Err(HostError::Unavailable)
            };
        };
        let response = self
            .send_raw(&address, method, path, body, Some(&token))
            .await?;
        // The instance clears the cookie only for the session making the request.
        let signed_out = path == "/api/sessions/revoke"
            && response.status() == 204
            && response.headers().contains_key(header::SET_COOKIE);
        let reply = read(response).await?;
        if signed_out
            || (path == "/api/readiness"
                && field(&reply, "status").as_deref() == Some("session_ended"))
        {
            self.0.credentials.forget(&name, token).await;
        }
        Ok(reply)
    }

    /// Open the instance's own sign-in page and wait for its answer on a
    /// temporary listener. Retires any earlier attempt.
    ///
    /// # Errors
    /// Fails if the instance changed, cannot be reached or names an
    /// unacceptable page, if a newer attempt or connection took over, or if
    /// the system browser cannot open.
    pub async fn begin_sign_in(&self, instance: &str) -> Result<Started, HostError> {
        let (address, begun) = {
            let mut state = self.state();
            state.begun += 1;
            (state.address.clone().ok_or(HostError::Moved)?, state.begun)
        };
        let page = self.sign_in_page(&address, Some(instance)).await?;
        let (attempt, listener) = Attempt::prepare(instance, &page).await?;
        let started = attempt.started();
        let url = attempt.url().to_owned();
        {
            let mut state = self.state();
            if state.begun != begun {
                return Err(HostError::Moved);
            }
            state.attempt = Some(attempt);
        }
        listener.run(self.clone(), address);
        self.launch(url)
            .await
            .inspect_err(|_| self.cancel_sign_in(&started.id))?;
        Ok(started)
    }

    async fn sign_in_page(
        &self,
        address: &Address,
        expected: Option<&str>,
    ) -> Result<tauri::Url, HostError> {
        let reply = self
            .send(
                address,
                Method::GET,
                "/api/client-authorization",
                None,
                None,
            )
            .await?;
        if reply.status != 200 {
            return Err(HostError::Unavailable);
        }
        if expected.is_some_and(|id| field(&reply, "instance_id").as_deref() != Some(id)) {
            return Err(HostError::Replaced);
        }
        field(&reply, "authorize_url")
            .and_then(|url| authorize_page(address, &url))
            .ok_or(HostError::Blocked)
    }

    /// Waits for the system to report whether the browser took the page.
    async fn launch(&self, url: String) -> Result<(), HostError> {
        let open = self.0.open.clone();
        let opened = tokio::task::spawn_blocking(move || open(&url)).await;
        if matches!(opened, Ok(Ok(()))) {
            return Ok(());
        }
        warn!("Could not open the system browser");
        Err(HostError::Browser)
    }

    /// Open the page a person chose to leave for, such as the app behind a block.
    ///
    /// # Errors
    /// Refuses anything but an ordinary web page, whatever was saved, and
    /// fails if the system browser cannot open.
    pub async fn open_page(&self, url: &str) -> Result<(), HostError> {
        let page = tauri::Url::parse(url)
            .ok()
            .filter(is_external_page)
            .ok_or(HostError::Blocked)?;
        self.launch(page.into()).await
    }

    /// Show the connected instance in the system browser.
    ///
    /// # Errors
    /// Fails if the instance or the browser is unavailable.
    pub async fn open_instance(&self) -> Result<(), HostError> {
        let address = self.current()?;
        let mut page = self.sign_in_page(&address, None).await?;
        page.set_path("/");
        self.launch(page.into()).await
    }

    /// # Errors
    /// Fails if this attempt has ended or the browser cannot open.
    pub async fn reopen_sign_in(&self, id: &str) -> Result<(), HostError> {
        let url = self
            .state()
            .attempt
            .as_ref()
            .filter(|attempt| attempt.is(id))
            .map(|attempt| attempt.url().to_owned())
            .ok_or(HostError::Moved)?;
        self.launch(url).await
    }

    /// Dropping the attempt closes its listener. A session already saved for
    /// it stays, and a `finish_sign_in` already waiting reports it as connected.
    pub fn cancel_sign_in(&self, id: &str) {
        let mut state = self.state();
        if state.attempt.as_ref().is_some_and(|a| a.is(id)) {
            state.attempt = None;
        }
    }

    pub async fn finish_sign_in(&self, id: &str) -> Outcome {
        let result = self
            .state()
            .attempt
            .as_ref()
            .filter(|attempt| attempt.is(id))
            .map(Attempt::result);
        match result {
            Some(result) => result.wait().await,
            None => Outcome::Cancelled,
        }
    }

    fn is_waiting(&self, id: &str) -> bool {
        self.state().attempt.as_ref().is_some_and(|a| a.is(id))
    }

    /// Trade a code for this device's session. The verifier never leaves the
    /// native app, so a stolen code is useless.
    pub(crate) async fn exchange(
        &self,
        id: &str,
        address: &Address,
        instance: &str,
        request: Value,
    ) -> Outcome {
        let token = match self.redeem(address, instance, &request).await {
            Redeemed::Unanswered => {
                // The instance may have issued a session. Asking again ends that
                // one, or issues the first if it never heard the question.
                warn!("The instance did not answer a sign-in. Asking once more.");
                self.redeem(address, instance, &request).await
            }
            answered => answered,
        };
        let token = match token {
            Redeemed::Issued(token) => Some(token),
            Redeemed::Refused => None,
            Redeemed::Unanswered => {
                warn!("Could not finish a sign-in. Check Active sessions in your browser.");
                None
            }
        };
        let Some(token) = token.map(Arc::<str>::from) else {
            return Outcome::Failed;
        };
        // Cancellation may arrive while the instance or the vault is busy.
        let host = self.clone();
        let attempt = id.to_owned();
        let replaced = self
            .0
            .credentials
            .replace(&entry_name(address, instance), token.clone(), move || {
                host.is_waiting(&attempt)
            })
            .await;
        let outcome = match replaced {
            Replaced::Done(earlier) => {
                if let Some(earlier) = earlier.filter(|earlier| *earlier != token) {
                    let (host, address) = (self.clone(), address.clone());
                    let instance = instance.to_owned();
                    tokio::spawn(async move {
                        host.end_session(&address, &instance, &earlier).await;
                    });
                }
                return Outcome::Connected;
            }
            Replaced::Refused if self.is_waiting(id) => Outcome::Storage,
            Replaced::Refused | Replaced::Unwanted => Outcome::Cancelled,
        };
        self.end_session(address, instance, &token).await;
        outcome
    }

    async fn redeem(&self, address: &Address, instance: &str, request: &Value) -> Redeemed {
        let path = "/api/client-authorization/exchange";
        let body = Some(request.to_string());
        match self.send(address, Method::POST, path, body, None).await {
            Ok(reply) if (400..500).contains(&reply.status) => Redeemed::Refused,
            Ok(reply)
                if reply.status == 200
                    && field(&reply, "instance_id").as_deref() == Some(instance) =>
            {
                field(&reply, "token").map_or(Redeemed::Unanswered, Redeemed::Issued)
            }
            _ => Redeemed::Unanswered,
        }
    }

    /// End a session this device was issued but does not use. The address may
    /// serve another installation by now, which must not receive it.
    async fn end_session(&self, address: &Address, instance: &str, token: &str) {
        let post = |path: &'static str, body: Value| {
            self.send(
                address,
                if body.is_null() {
                    Method::GET
                } else {
                    Method::POST
                },
                path,
                (!body.is_null()).then(|| body.to_string()),
                Some(token),
            )
        };
        let ended = async {
            let path = "/api/readiness";
            let serving = self
                .send(address, Method::GET, path, None, None)
                .await
                .ok()?;
            if field(&serving, "instance_id").as_deref() != Some(instance) {
                return None;
            }
            let readiness = post("/api/readiness", Value::Null).await.ok()?;
            if field(&readiness, "status").as_deref() == Some("session_ended") {
                return Some(());
            }
            let account = field(&readiness, "account_id")?;
            let actor = json!({ "instance_id": instance, "account_id": account });
            let sessions = post("/api/sessions", actor.clone()).await.ok()?;
            let sessions: Vec<Value> = serde_json::from_str(&sessions.body).ok()?;
            let own = sessions.iter().find(|s| s["current"] == true)?;
            let revoke = json!({ "actor": actor, "session_id": own["id"] });
            let reply = post("/api/sessions/revoke", revoke).await.ok()?;
            (reply.status == 204).then_some(())
        };
        if ended.await.is_none() {
            warn!("Could not end an unused session. Check Active sessions in your browser.");
        }
    }

    pub(crate) fn finished(&self, id: &str, outcome: Outcome) {
        if self.is_waiting(id) && outcome != Outcome::Connected {
            warn!(?outcome, "Sign-in ended");
        }
    }
}
