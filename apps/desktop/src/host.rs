//! The native side of an instance connection. It keeps this device's session
//! out of the webview, attaches it to requests for the chosen instance and
//! signs in through the system browser.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use keyring_core::{CredentialStore, Entry, Error as VaultError};
use reqwest::{Client, Method, Response, header, redirect};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};
use thiserror::Error;
use tracing::warn;

use crate::address::{Address, authorize_page};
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

type Opener = dyn Fn(&str) -> io::Result<()> + Send + Sync;

/// Shared by every window and command. Cloning keeps the same connection.
#[derive(Clone)]
pub struct Host(Arc<Inner>);

struct Inner {
    local: Client,
    remote: Client,
    vault: Arc<CredentialStore>,
    service: String,
    file: PathBuf,
    open: Box<Opener>,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    address: Option<Address>,
    /// Credentials already read in this run. None marks one the person or the
    /// system refused to unlock, so that we ask only once.
    known: HashMap<String, Option<Arc<str>>>,
    attempt: Option<Attempt>,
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

/// The webview reaches the instance's ordinary API. Operations that would
/// hand a credential to a page stay out of its reach.
fn is_allowed_path(path: &str) -> bool {
    path.strip_prefix("/api/").is_some_and(|rest| {
        !rest.is_empty()
            && rest
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'/'))
            && !["claim", "sign-in"].contains(&rest)
            && !rest.starts_with("client-authorization")
    })
}

async fn read(mut response: Response) -> Result<Reply, HostError> {
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);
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
            vault,
            service: service.to_owned(),
            file,
            open: Box::new(open),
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
    /// Asks the address who it is before attaching a credential. A new
    /// installation there has no entry in the vault, so it receives nothing.
    ///
    /// # Errors
    /// Refuses other destinations and operations that issue credentials.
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
        if !is_allowed_path(path) {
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
            Some(name) => self.credential(name).await,
            None => None,
        };
        let (Some(name), Some(token)) = (name, token) else {
            if path == "/api/readiness" {
                return Ok(readiness);
            }
            return self.send(&address, method, path, body, None).await;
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
            self.forget(&name, &token).await;
        }
        Ok(reply)
    }

    async fn vault<T: Send + 'static>(
        &self,
        name: &str,
        run: impl FnOnce(&Entry) -> keyring_core::Result<T> + Send + 'static,
    ) -> keyring_core::Result<T> {
        let inner = self.0.clone();
        let name = name.to_owned();
        // The system may ask the person to unlock the vault.
        tokio::task::spawn_blocking(move || {
            run(&Entry::new_in_store(&inner.vault, &inner.service, &name)?)
        })
        .await
        .unwrap_or_else(|error| Err(VaultError::PlatformFailure(Box::new(error))))
    }

    async fn credential(&self, name: &str) -> Option<Arc<str>> {
        if let Some(known) = self.state().known.get(name) {
            return known.clone();
        }
        let found = match self.vault(name, Entry::get_password).await {
            Ok(token) => Some(token.into()),
            Err(VaultError::NoEntry) => return None,
            Err(_) => {
                warn!("Could not read this device's saved session. Sign in again.");
                None
            }
        };
        self.state()
            .known
            .entry(name.to_owned())
            .or_insert(found)
            .clone()
    }

    /// Leaves a newer credential alone if someone has just signed in again.
    async fn forget(&self, name: &str, token: &Arc<str>) {
        {
            let mut state = self.state();
            if state.known.get(name).and_then(Option::as_ref) != Some(token) {
                return;
            }
            state.known.remove(name);
        }
        match self.vault(name, Entry::delete_credential).await {
            Ok(()) | Err(VaultError::NoEntry) => {}
            Err(_) => warn!("Could not remove an ended session from the system vault."),
        }
    }

    /// Open the instance's own sign-in page and wait for its answer on a
    /// temporary listener. Retires any earlier attempt.
    ///
    /// # Errors
    /// Fails if the instance changed, cannot be reached or names an
    /// unacceptable page, or the system browser cannot open.
    pub async fn begin_sign_in(&self, instance: &str) -> Result<Started, HostError> {
        let address = self.current()?;
        let page = self.sign_in_page(&address, Some(instance)).await?;
        let (attempt, listener) = Attempt::prepare(instance, &page).await?;
        let started = attempt.started();
        let url = attempt.url().to_owned();
        {
            let mut state = self.state();
            if state.address.as_ref() != Some(&address) {
                return Err(HostError::Moved);
            }
            state.attempt = Some(attempt);
        }
        listener.run(self.clone(), address);
        self.launch(&url)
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

    fn launch(&self, url: &str) -> Result<(), HostError> {
        (self.0.open)(url).map_err(|_| {
            warn!("Could not open the system browser");
            HostError::Browser
        })
    }

    /// Show the connected instance in the system browser.
    ///
    /// # Errors
    /// Fails if the instance or the browser is unavailable.
    pub async fn open_instance(&self) -> Result<(), HostError> {
        let address = self.current()?;
        let mut page = self.sign_in_page(&address, None).await?;
        page.set_path("/");
        self.launch(page.as_str())
    }

    /// # Errors
    /// Fails if this attempt has ended or the browser cannot open.
    pub fn reopen_sign_in(&self, id: &str) -> Result<(), HostError> {
        let url = self
            .state()
            .attempt
            .as_ref()
            .filter(|attempt| attempt.is(id))
            .map(|attempt| attempt.url().to_owned())
            .ok_or(HostError::Moved)?;
        self.launch(&url)
    }

    /// Dropping the attempt closes its listener.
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
        let reply = self
            .send(
                address,
                Method::POST,
                "/api/client-authorization/exchange",
                Some(request.to_string()),
                None,
            )
            .await;
        let token = match reply {
            Ok(reply)
                if reply.status == 200
                    && field(&reply, "instance_id").as_deref() == Some(instance) =>
            {
                field(&reply, "token")
            }
            _ => None,
        };
        let Some(token) = token.map(Arc::<str>::from) else {
            return Outcome::Failed;
        };
        let name = entry_name(address, instance);
        let secret = token.clone();
        let saved = self
            .vault(&name, move |entry| entry.set_password(&secret))
            .await
            .is_ok();
        // Cancellation may arrive while the instance or the vault is busy.
        let waiting = {
            let mut state = self.state();
            let waiting = state.attempt.as_ref().is_some_and(|a| a.is(id));
            if saved {
                state.known.insert(name.clone(), Some(token.clone()));
            }
            waiting
        };
        if saved && waiting {
            return Outcome::Connected;
        }
        if saved {
            self.forget(&name, &token).await;
        }
        self.end_session(address, instance, &token).await;
        if waiting {
            Outcome::Storage
        } else {
            Outcome::Cancelled
        }
    }

    /// End a session this device was issued but did not keep.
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
            let account = field(
                &post("/api/readiness", Value::Null).await.ok()?,
                "account_id",
            )?;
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
