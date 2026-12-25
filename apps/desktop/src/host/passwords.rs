//! What a person does before they are signed in: a password they type in the app, and what they
//! need for that. The password goes out once, in the body of one request, and only to the
//! installation that the connection is for. Whatever session comes back stays on this side.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use reqwest::{Method, Response, header};
use serde_json::{Map, Value};
use tokio::sync::Mutex as Turn;
use tracing::warn;

use super::{Host, HostError, Met, Reply, entry_name, read};
use crate::connections::Connection;
use crate::credentials::Replaced;
use crate::sign_in::random;

/// For each connection, what marks the session that it asks for. An answer can get lost after the
/// instance made a session. The next question then says the same, so that the instance replaces
/// that session, and a new one is drawn only once a session arrived.
#[derive(Default)]
pub(super) struct Proofs(Mutex<HashMap<String, Arc<Turn<Option<String>>>>>);

impl Proofs {
    fn of(&self, connection: &str) -> Arc<Turn<Option<String>>> {
        let mut all = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        all.entry(connection.to_owned()).or_default().clone()
    }
}

/// The session in this answer, under the one name that this installation gives it. On this machine
/// it has no prefix.
fn issued(response: &Response, instance: &str) -> Option<Arc<str>> {
    let name = format!("snowblocks-{instance}");
    let cookies = response.headers().get_all(header::SET_COOKIE).iter();
    let mut own = cookies.filter_map(|cookie| {
        let (pair, _) = cookie.to_str().ok()?.split_once(';')?;
        let (key, token) = pair.split_once('=')?;
        let usable = !token.is_empty() && token.bytes().all(|b| b.is_ascii_alphanumeric());
        (key.strip_prefix("__Host-").unwrap_or(key) == name && usable).then(|| token.into())
    });
    own.next()
}

impl Host {
    /// Ask for a session with a password, and keep it here.
    ///
    /// `Unreachable` means that nobody knows whether there is one. Asking again settles it.
    /// `Storage` means that the system vault did not take it, so it was ended.
    pub(super) async fn enter(
        &self,
        met: &Met<'_>,
        link: &Connection,
        instance: &str,
        path: &str,
        body: Option<String>,
    ) -> Result<Reply, HostError> {
        let body = body.ok_or(HostError::Unavailable)?;
        let mut body: Map<String, Value> =
            serde_json::from_str(&body).map_err(|_| HostError::Blocked)?;
        let proof = self.0.proofs.of(&link.id);
        // One after the other, so that two never share what marks their session.
        let mut proof = proof.lock().await;
        let drawn = match &*proof {
            Some(drawn) => drawn.clone(),
            None => proof.insert(random::<16>()?).clone(),
        };
        // Whatever the page said about it does not count.
        body.insert("app_proof".into(), drawn.into());
        let body = Value::Object(body).to_string();
        let response = met.send_raw(Method::POST, path, Some(body), None).await?;
        let token = issued(&response, instance);
        let reply = read(response).await?;
        if !(200..300).contains(&reply.status) {
            return Ok(reply);
        }
        let token = token.ok_or(HostError::Unreachable)?;
        *proof = None;
        self.keep(link, instance, token).await?;
        Ok(reply)
    }

    /// Use a session from now on, unless the connection went away while the instance or the vault
    /// was busy. The one it takes over from ends, and so does one that cannot be kept.
    async fn keep(
        &self,
        link: &Connection,
        instance: &str,
        token: Arc<str>,
    ) -> Result<(), HostError> {
        let (host, id) = (self.clone(), link.id.clone());
        let wanted = move || host.0.connections.get(&id).is_ok();
        let name = entry_name(&link.address, instance);
        let vault = &self.0.credentials;
        let why = match vault.replace(&name, token.clone(), wanted).await {
            Replaced::Done(earlier) => {
                if let Some(earlier) = earlier.filter(|earlier| *earlier != token) {
                    let (host, address) = (self.clone(), link.address.clone());
                    let instance = instance.to_owned();
                    tokio::spawn(async move {
                        host.end_session(&address, &instance, &earlier).await;
                    });
                }
                return Ok(());
            }
            Replaced::Refused => {
                warn!("The system vault did not take a new session, so it ends.");
                HostError::Storage
            }
            Replaced::Unwanted => HostError::Moved,
        };
        self.end_session(&link.address, instance, &token).await;
        Err(why)
    }
}
