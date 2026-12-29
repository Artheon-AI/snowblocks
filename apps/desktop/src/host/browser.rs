//! Signing in through the system browser, and the other pages that open there.

use std::sync::Arc;

use reqwest::Method;
use serde_json::Value;
use tracing::warn;

use super::{Host, HostError, entry_name, field};
use crate::address::{Address, authorize_page};
use crate::config::leaves;
use crate::connections::Connection;
use crate::credentials::Replaced;
use crate::sign_in::{Attempt, Outcome, Started};

/// What came of asking for a session with an approved code.
enum Redeemed {
    Issued(String),
    Refused,
    /// No usable reply, so whether a session exists is unknown.
    Unanswered,
}

impl Host {
    /// Open the instance's own sign-in page and wait for its answer on a
    /// temporary listener. Retires any earlier attempt.
    ///
    /// # Errors
    /// Fails if the instance changed, cannot be reached or names an
    /// unacceptable page, if a newer attempt took over or the connection is gone, or if
    /// the system browser cannot open.
    pub async fn begin_sign_in(&self, connection: &str) -> Result<Started, HostError> {
        let link = self.0.connections.get(connection)?;
        let instance = link.instance.as_deref().ok_or(HostError::Unavailable)?;
        let begun = {
            let mut state = self.state();
            state.begun += 1;
            state.begun
        };
        let page = self.sign_in_page(&link.address, Some(instance)).await?;
        let (attempt, listener) = Attempt::prepare(&link, instance, &page).await?;
        let started = attempt.started();
        let url = attempt.url().to_owned();
        {
            let mut state = self.state();
            if state.begun != begun {
                return Err(HostError::Moved);
            }
            state.attempt = Some(attempt);
        }
        listener.run(self.clone());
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
        let met = self.meet(address).await?;
        let reply = met
            .send(Method::GET, "/api/client-authorization", None, None)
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
    /// Refuses anything but a web page, an email address or a phone number, whatever was saved, and
    /// fails if the system browser cannot open.
    pub async fn open_page(&self, url: &str) -> Result<(), HostError> {
        let page = tauri::Url::parse(url)
            .ok()
            .filter(leaves)
            .ok_or(HostError::Blocked)?;
        self.launch(page.into()).await
    }

    /// Show an instance in the system browser.
    ///
    /// # Errors
    /// Fails if the instance or the browser is unavailable.
    pub async fn open_instance(&self, connection: &str) -> Result<(), HostError> {
        let Connection {
            address, instance, ..
        } = self.0.connections.get(connection)?;
        let mut page = self.sign_in_page(&address, instance.as_deref()).await?;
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
        connection: &Connection,
        instance: &str,
        request: Value,
    ) -> Outcome {
        let address = &connection.address;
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
        // Cancellation may arrive while the instance or the vault is busy. So may
        // the end of the connection, also from another run of the app.
        let host = self.clone();
        let (attempt, link) = (id.to_owned(), connection.id.clone());
        let replaced = self
            .0
            .credentials
            .replace(&entry_name(address, instance), token.clone(), move || {
                host.is_waiting(&attempt) && host.0.connections.get(&link).is_ok()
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
        let met = match self.meet(address).await {
            Ok(met) => met,
            // It was updated since the sign-in began. Nothing was sent, so there is no session.
            Err(HostError::ClientTooOld | HostError::ServerTooOld) => return Redeemed::Refused,
            Err(_) => return Redeemed::Unanswered,
        };
        match met.send(Method::POST, path, body, None).await {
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

    pub(crate) fn finished(&self, id: &str, outcome: Outcome) {
        if self.is_waiting(id) && outcome != Outcome::Connected {
            warn!(?outcome, "Sign-in ended");
        }
    }
}
