//! The native side of an instance connection. It keeps this device's session
//! out of the webview, attaches it to requests for the chosen instance and
//! signs in, with a password or through the system browser.
//!
//! The app and the server can be updated without each other. `Host::meet` finds out whether the
//! two fit, and only what it gives can send anything but the two questions that everyone may ask.

mod browser;
pub(crate) mod files;
mod passwords;
mod way;

use std::io;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use keyring_core::CredentialStore;
use reqwest::{Client, Method, Response, header, redirect};
use serde::{Serialize, Serializer};
use serde_json::{Value, json};
use snowblocks_local::levels::{self, Misfit, Server};
use thiserror::Error;
use tracing::warn;

use self::passwords::Proofs;
use self::way::{Way, removes_much, way};
use crate::address::Address;
use crate::connections::{Connection, Connections, Known};
use crate::credentials::Credentials;
use crate::sign_in::Attempt;

const TIMEOUT: Duration = Duration::from_secs(15);
/// The longest request that is only text. Beyond it is a picture, which takes a while to send on a
/// slow connection.
const TEXT: usize = 8 * 1024;
/// A little longer than the instance gives a picture, and what removes or brings back much at once.
const LONG_TIMEOUT: Duration = Duration::from_secs(65);
/// Forgetting an instance does not wait longer than this for its answer.
const FAREWELL: Duration = Duration::from_secs(5);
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
    /// Snowblocks answers there, and cannot say yet which installation it is.
    #[error("not_ready")]
    NotReady,
    /// The address serves another installation than the connection is for.
    #[error("replaced")]
    Replaced,
    /// The server does not accept this version of the app any more.
    #[error("client_too_old")]
    ClientTooOld,
    /// The app cannot work with a server from so long ago.
    #[error("server_too_old")]
    ServerTooOld,
    /// Only this request is unknown to an older server. Nothing was sent.
    #[error("needs_newer_server")]
    NeedsNewerServer,
    /// This installation has a connection already, at another address.
    #[error("known")]
    Known,
    /// The connection or sign-in is not there any more.
    #[error("moved")]
    Moved,
    #[error("blocked")]
    Blocked,
    #[error("browser")]
    Browser,
    /// The system vault or the settings would not let go of something.
    #[error("storage")]
    Storage,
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

/// What came of an address someone chose.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum Chosen {
    Connected {
        connection: Connection,
    },
    /// The installation there says it is one that this device knows at another
    /// address. Anyone can say that, so the person decides.
    Known {
        connection: Connection,
        address: Address,
    },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Forgotten {
    /// Whether no session of this device is left on the instance.
    pub ended: bool,
}

type Opener = dyn Fn(&str) -> io::Result<()> + Send + Sync;

/// Shared by every window and command. Cloning keeps the same connections.
#[derive(Clone)]
pub struct Host(Arc<Inner>, &'static levels::Client);

/// A server that fits this app, as it just said. Sends whatever is about a person.
struct Met<'a> {
    host: &'a Host,
    address: &'a Address,
    server: Server,
}

struct Inner {
    local: Client,
    remote: Client,
    credentials: Credentials,
    connections: Connections,
    proofs: Proofs,
    files: files::Files,
    open: Arc<Opener>,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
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
        .connect_timeout(TIMEOUT);
    if local { builder.no_proxy() } else { builder }.build()
}

/// The vault entry names both the installation and its address. A familiar
/// address or a copied public ID alone never selects a credential.
pub(crate) fn entry_name(address: &Address, instance: &str) -> String {
    format!("{instance}@{address}")
}

pub(crate) fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => matches!(b, b'0'..=b'9' | b'a'..=b'f'),
        })
}

/// Which installation this readiness answer names, if it is ready to say so.
fn installation(readiness: &Reply) -> Result<String, HostError> {
    match field(readiness, "status").as_deref() {
        Some("starting" | "updating" | "needs_attention") if readiness.status == 503 => {
            Err(HostError::NotReady)
        }
        Some(_) => field(readiness, "instance_id")
            .filter(|id| is_uuid(id))
            .ok_or(HostError::NotSnowblocks),
        None => Err(HostError::NotSnowblocks),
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
        let inner = Inner {
            local: client(true)?,
            remote: client(false)?,
            credentials: Credentials::new(vault, service),
            connections: Connections::open(dir, preset)?,
            proofs: Proofs::default(),
            files: files::Files::default(),
            open: Arc::new(open),
            state: Mutex::default(),
        };
        Ok(Self(Arc::new(inner), &levels::Client::TODAY))
    }

    /// The same app at another level, as a later version is.
    #[must_use]
    pub fn for_client(self, client: &'static levels::Client) -> Self {
        Self(self.0, client)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Every instance this device remembers, in the order they were added.
    #[must_use]
    pub fn connections(&self) -> Known {
        self.0.connections.list()
    }

    /// Show this connection, also after the next start.
    ///
    /// # Errors
    /// Fails if it is not there any more.
    pub fn select(&self, connection: &str) -> Result<(), HostError> {
        self.0.connections.select(connection)
    }

    /// Ask an address who answers there. Sends nothing about this device.
    async fn identify(&self, address: &Address) -> Result<String, HostError> {
        let (_, readiness) = self.greet(address).await?;
        installation(&readiness)
    }

    /// One of the two questions that every server answers to everyone.
    async fn ask(&self, address: &Address, path: &str) -> Result<Reply, HostError> {
        let response = self.deliver(address, Method::GET, path, None, None);
        read(response.await?).await
    }

    /// Whether this is the health of a server that fits.
    fn judge<'a>(&'a self, address: &'a Address, health: &Reply) -> Result<Met<'a>, HostError> {
        let said = serde_json::from_str(&health.body).ok();
        let said = said.filter(|_| health.status == 200).unwrap_or_default();
        let server = self.1.meet(&said).map_err(|why| match why {
            Misfit::Stranger => HostError::NotSnowblocks,
            Misfit::ClientTooOld => HostError::ClientTooOld,
            Misfit::ServerTooOld => HostError::ServerTooOld,
        })?;
        Ok(Met {
            host: self,
            address,
            server,
        })
    }

    /// Asked every time, because the app may stay open while its server is updated.
    async fn meet<'a>(&'a self, address: &'a Address) -> Result<Met<'a>, HostError> {
        let health = self.ask(address, "/api/health").await?;
        self.judge(address, &health)
    }

    /// The same, and who answers there. Both at once, so that it takes no longer.
    async fn greet<'a>(&'a self, address: &'a Address) -> Result<(Met<'a>, Reply), HostError> {
        let health = self.meet(address);
        let readiness = self.ask(address, "/api/readiness");
        let (met, readiness) = tokio::join!(health, readiness);
        Ok((met?, readiness?))
    }

    /// Choose an instance by its address. The person typed it or agreed to it,
    /// so whoever answers there now is who this connection is for.
    ///
    /// With `moved`, the address is where that connection's own installation is
    /// now. The person says so here, and signs in there again. The session for
    /// the earlier address never goes to the new one.
    ///
    /// # Errors
    /// Explains an address that is invalid, insecure or not Snowblocks, and
    /// another installation where `moved` expects its own.
    pub async fn connect(&self, raw: &str, moved: Option<&str>) -> Result<Chosen, HostError> {
        let address = Address::parse(raw)?;
        let moved = moved.map(|id| self.0.connections.get(id)).transpose()?;
        let instance = self.identify(&address).await?;
        let known = self.connections().connections;
        let is_it = |c: &&Connection| c.instance.as_ref() == Some(&instance);
        let same = known.iter().filter(is_it).find(|c| c.address == address);
        // Someone who says where one of them is now does not mean another one.
        let same = same.filter(|c| moved.as_ref().is_none_or(|own| own.id == c.id));
        if let Some(same) = same {
            let connection = same.clone();
            return Ok(Chosen::Connected { connection });
        }
        if let Some(moved) = moved {
            if moved.instance.as_ref().is_some_and(|own| *own != instance) {
                return Err(HostError::Replaced);
            }
            let connection = Connection::new(address, Some(instance.clone()))?;
            let earlier = self.part(&moved, Some(&connection)).await?;
            if let Some(token) = earlier {
                let host = self.clone();
                tokio::spawn(async move {
                    host.end_session(&moved.address, &instance, &token).await;
                });
            }
            return Ok(Chosen::Connected { connection });
        }
        if let Some(elsewhere) = known.iter().find(is_it) {
            let connection = elsewhere.clone();
            return Ok(Chosen::Known {
                connection,
                address,
            });
        }
        // Another installation was here before. Its connection says so.
        let connection = match known.into_iter().find(|c| c.address == address) {
            Some(earlier) => earlier,
            None => self
                .0
                .connections
                .add(Connection::new(address, Some(instance))?),
        };
        Ok(Chosen::Connected { connection })
    }

    /// Settle which installation a connection is for. The first one is noted, and
    /// from then on nothing else gets this device's session. Another one replaces
    /// it only if it answers there now, as a connection of its own that starts
    /// with nothing.
    ///
    /// # Errors
    /// Fails if that installation does not answer there, or has a connection.
    pub async fn trust(&self, connection: &str, instance: &str) -> Result<Connection, HostError> {
        if !is_uuid(instance) {
            return Err(HostError::Blocked);
        }
        let earlier = self.0.connections.get(connection)?;
        if earlier
            .instance
            .as_deref()
            .is_none_or(|own| own == instance)
        {
            return self.0.connections.confirm(connection, instance);
        }
        if self.identify(&earlier.address).await? != instance {
            return Err(HostError::Replaced);
        }
        let known = self.connections().connections;
        if known
            .iter()
            .any(|c| c.instance.as_deref() == Some(instance))
        {
            return Err(HostError::Known);
        }
        let next = Connection::new(earlier.address.clone(), Some(instance.to_owned()))?;
        // The installation that issued its session does not answer here any more.
        self.part(&earlier, Some(&next)).await?;
        Ok(next)
    }

    /// Remove a connection with its session. Also works when nobody answers there.
    ///
    /// # Errors
    /// Fails if the vault or the settings keep something. The connection then
    /// stays, so that the person can try again.
    pub async fn forget(&self, connection: &str) -> Result<Forgotten, HostError> {
        let link = self.0.connections.get(connection)?;
        let token = self.part(&link, None).await?;
        // Of a connection from before the app noted who answers there, nobody can tell
        // whether it ever had a session, or where that is.
        let ended = match (link.instance, token) {
            (None, _) => false,
            (Some(instance), Some(token)) => {
                let farewell = self.end_session(&link.address, &instance, &token);
                tokio::time::timeout(FAREWELL, farewell)
                    .await
                    .unwrap_or(false)
            }
            (Some(_), None) => true,
        };
        Ok(Forgotten { ended })
    }

    /// Remove a connection and hand over the session it had.
    async fn part(
        &self,
        link: &Connection,
        next: Option<&Connection>,
    ) -> Result<Option<Arc<str>>, HostError> {
        {
            let mut state = self.state();
            state.begun += 1;
            state.attempt.take_if(|a| a.is_for(&link.id));
        }
        let Some(instance) = &link.instance else {
            self.0.connections.replace(&link.id, next)?;
            return Ok(None);
        };
        let name = entry_name(&link.address, instance);
        let take = || self.0.credentials.take(&name);
        let token = take().await.map_err(|()| HostError::Storage)?;
        if let Err(error) = self.0.connections.replace(&link.id, next) {
            if let Some(token) = token {
                self.end_session(&link.address, instance, &token).await;
            }
            return Err(error);
        }
        // Another run may have signed in until the connection was gone.
        let late = take().await.unwrap_or_default();
        Ok(late.or(token))
    }

    fn client(&self, address: &Address) -> &Client {
        if address.is_local() {
            &self.0.local
        } else {
            &self.0.remote
        }
    }

    /// Only for `ask` and `Met`.
    async fn deliver(
        &self,
        address: &Address,
        method: Method,
        path: &str,
        body: Option<String>,
        token: Option<&str>,
    ) -> Result<Response, HostError> {
        let long = body.as_ref().is_some_and(|text| text.len() > TEXT) || removes_much(path);
        let mut request = self
            .client(address)
            .request(method, format!("{address}{path}"))
            .timeout(if long { LONG_TIMEOUT } else { TIMEOUT });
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

    /// Only the installation the connection remembers can receive its session.
    async fn session(
        &self,
        link: &Connection,
        there: Option<&str>,
    ) -> Result<Option<(String, Arc<str>)>, HostError> {
        let Some(id) = there.filter(|id| link.instance.as_deref() == Some(*id)) else {
            return Ok(None);
        };
        let name = entry_name(&link.address, id);
        let Some(token) = self.0.credentials.read(&name).await else {
            return Ok(None);
        };
        // The vault can take its time, and the person may have forgotten it since.
        self.0.connections.get(&link.id)?;
        Ok(Some((name, token)))
    }

    /// Forward one API operation for the webview.
    ///
    /// The page names a connection and never an address. Asks who answers there
    /// before attaching a credential or sending a password. Unless that is the
    /// installation the connection is for, private operations stay here. So do
    /// those that need a session while this device has none. The instance could
    /// only refuse them, and that refusal would read as the end of a session.
    ///
    /// # Errors
    /// Refuses other destinations and operations that let another client in.
    /// `Unavailable` means that nothing was sent, so trying again is safe.
    /// `Replaced` means the same, and that another installation answers there. So do
    /// `ClientTooOld` and `ServerTooOld`, until someone updates that side, and
    /// `NeedsNewerServer` about this one operation. `Storage` means that the system
    /// vault did not take the session of a sign-in, so nobody is signed in.
    pub async fn request(
        &self,
        connection: &str,
        method: &str,
        path: &str,
        body: Option<String>,
    ) -> Result<Reply, HostError> {
        let method = match method {
            "GET" => Method::GET,
            "POST" => Method::POST,
            _ => return Err(HostError::Blocked),
        };
        let way = way(&method, path, body.as_deref()).ok_or(HostError::Blocked)?;
        let link = self.0.connections.get(connection)?;
        let Connection {
            address, instance, ..
        } = &link;
        if path == "/api/health" {
            let health = self.ask(address, path).await?;
            return match self.judge(address, &health) {
                // The page explains what else can be at an address.
                Ok(_) | Err(HostError::NotSnowblocks) => Ok(health),
                Err(why) => Err(why),
            };
        }
        let (met, readiness) = self.greet(address).await.map_err(|why| match why {
            // Such as a proxy, while the server behind it starts.
            HostError::NotSnowblocks => HostError::Unavailable,
            why => why,
        })?;
        let there = field(&readiness, "instance_id").filter(|id| instance.as_ref() == Some(id));
        match (&there, way) {
            (Some(_), Way::Stranger) => return met.send(method, path, body, None).await,
            (Some(id), Way::Entering) => return self.enter(&met, &link, id, path, body).await,
            _ => {}
        }
        let Some((name, token)) = self.session(&link, there.as_deref()).await? else {
            if path == "/api/readiness" {
                return Ok(readiness);
            }
            // Only a clear answer from somebody else says so. The rest can pass.
            let there = installation(&readiness).ok();
            return Err(
                if there.is_some() && instance.is_some() && there != *instance {
                    HostError::Replaced
                } else {
                    HostError::Unavailable
                },
            );
        };
        let response = met.send_raw(method, path, body, Some(&token)).await?;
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

    /// End a session this device was issued but does not use. The address may
    /// serve another installation by now, which must not receive it. Returns
    /// whether it is known to be over.
    async fn end_session(&self, address: &Address, instance: &str, token: &str) -> bool {
        let ended = async {
            let (met, serving) = self.greet(address).await.ok()?;
            if field(&serving, "instance_id").as_deref() != Some(instance) {
                return None;
            }
            let post = |path: &'static str, body: Value| {
                met.send(Method::POST, path, Some(body.to_string()), Some(token))
            };
            let readiness = met.send(Method::GET, "/api/readiness", None, Some(token));
            let readiness = readiness.await.ok()?;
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
        let ended = ended.await.is_some();
        if !ended {
            warn!("Could not end an unused session. Check Active sessions in your browser.");
        }
        ended
    }
}

impl Met<'_> {
    async fn send(
        &self,
        method: Method,
        path: &str,
        body: Option<String>,
        token: Option<&str>,
    ) -> Result<Reply, HostError> {
        read(self.send_raw(method, path, body, token).await?).await
    }

    async fn send_raw(
        &self,
        method: Method,
        path: &str,
        body: Option<String>,
        token: Option<&str>,
    ) -> Result<Response, HostError> {
        let said = body
            .as_ref()
            .and_then(|body| serde_json::from_str(body).ok());
        if self.server.lacks(path, said.as_ref()).is_some() {
            return Err(HostError::NeedsNewerServer);
        }
        let Self { host, address, .. } = self;
        host.deliver(address, method, path, body, token).await
    }
}
