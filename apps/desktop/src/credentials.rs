//! This device's saved sessions. Each one is read, replaced and removed in
//! turn, together with the copy this run uses, so a slow vault operation
//! never undoes a newer one. Other sessions and network requests do not wait.
//! Another run of the app may share the vault, so a change starts from what the
//! vault holds rather than from that copy.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use keyring_core::{CredentialStore, Entry, Error as VaultError};
use tracing::warn;

pub(crate) struct Credentials {
    vault: Arc<CredentialStore>,
    service: String,
    slots: Mutex<HashMap<String, Arc<Mutex<Slot>>>>,
}

pub(crate) enum Replaced {
    /// Saved and in use. Carries the session it took over from, if any.
    Done(Option<Arc<str>>),
    /// No longer wanted, so the earlier session stays.
    Unwanted,
    /// The vault refused.
    Refused,
}

/// What this run knows about one vault entry.
#[derive(Default)]
enum Known {
    #[default]
    Unread,
    Held(Arc<str>),
    /// The person or the system refused access, or an ended session could not
    /// be removed. We do not ask again until the next sign-in.
    Unusable,
}

struct Slot {
    vault: Arc<CredentialStore>,
    service: String,
    name: String,
    known: Known,
}

impl Slot {
    fn entry(&self) -> keyring_core::Result<Entry> {
        Entry::new_in_store(&self.vault, &self.service, &self.name)
    }

    fn read(&mut self) -> keyring_core::Result<Option<Arc<str>>> {
        match &self.known {
            Known::Held(token) => return Ok(Some(token.clone())),
            Known::Unusable => return Ok(None),
            Known::Unread => {}
        }
        self.read_vault()
    }

    fn read_vault(&mut self) -> keyring_core::Result<Option<Arc<str>>> {
        match self.entry().and_then(|entry| entry.get_password()) {
            Ok(token) => {
                let token = Arc::<str>::from(token);
                self.known = Known::Held(token.clone());
                Ok(Some(token))
            }
            Err(VaultError::NoEntry) => {
                self.known = Known::Unread;
                Ok(None)
            }
            Err(error) => {
                self.known = Known::Unusable;
                Err(error)
            }
        }
    }

    fn write(&self, token: &str) -> keyring_core::Result<()> {
        self.entry()?.set_password(token)
    }

    fn forget(&mut self, ended: &str) {
        match self.read_vault() {
            Ok(Some(token)) if *token == *ended => self.remove(),
            // Nothing is saved, or a newer session is and stays in use.
            Ok(_) => {}
            Err(_) => warn!("Could not remove an ended session from the system vault."),
        }
    }

    fn remove(&mut self) {
        self.known = match self.entry().and_then(|entry| entry.delete_credential()) {
            Ok(()) | Err(VaultError::NoEntry) => Known::Unread,
            Err(_) => {
                warn!("Could not remove an ended session from the system vault.");
                Known::Unusable
            }
        };
    }

    /// Remove whatever is saved. Reading it may be refused where removing is not.
    fn take(&mut self) -> keyring_core::Result<Option<Arc<str>>> {
        let token = self.read_vault().ok().flatten();
        let removed = self.entry().and_then(|entry| entry.delete_credential());
        match removed {
            Ok(()) | Err(VaultError::NoEntry) => {
                self.known = Known::Unread;
                Ok(token)
            }
            Err(error) => Err(error),
        }
    }

    fn replace(&mut self, token: Arc<str>, wanted: impl Fn() -> bool) -> Replaced {
        if !wanted() {
            return Replaced::Unwanted;
        }
        let Ok(earlier) = self.read_vault() else {
            return Replaced::Refused;
        };
        if self.write(&token).is_err() {
            return Replaced::Refused;
        }
        // The person may cancel while the vault is busy.
        if wanted() {
            self.known = Known::Held(token);
            return Replaced::Done(earlier);
        }
        match earlier {
            None => self.forget(&token),
            Some(earlier) => {
                // Another run may have saved its own session meanwhile.
                let ours = matches!(self.read_vault(), Ok(Some(held)) if held == token);
                if ours && self.write(&earlier).is_ok() {
                    self.known = Known::Held(earlier);
                } else if ours {
                    warn!("Could not restore the saved session after a cancelled sign-in.");
                }
            }
        }
        Replaced::Unwanted
    }
}

impl Credentials {
    pub(crate) fn new(vault: Arc<CredentialStore>, service: &str) -> Self {
        Self {
            vault,
            service: service.to_owned(),
            slots: Mutex::default(),
        }
    }

    /// Runs to completion even if the caller goes away.
    async fn with<T: Send + 'static>(
        &self,
        name: &str,
        run: impl FnOnce(&mut Slot) -> T + Send + 'static,
    ) -> Option<T> {
        let slot = self
            .slots
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .entry(name.to_owned())
            .or_insert_with(|| {
                Arc::new(Mutex::new(Slot {
                    vault: self.vault.clone(),
                    service: self.service.clone(),
                    name: name.to_owned(),
                    known: Known::default(),
                }))
            })
            .clone();
        // The system may ask the person to unlock the vault.
        tokio::task::spawn_blocking(move || {
            run(&mut slot.lock().unwrap_or_else(PoisonError::into_inner))
        })
        .await
        .ok()
    }

    /// Nothing is saved, or it cannot be read.
    pub(crate) async fn read(&self, name: &str) -> Option<Arc<str>> {
        self.with(name, |slot| {
            slot.read().unwrap_or_else(|_| {
                warn!("Could not read this device's saved session. Sign in again.");
                None
            })
        })
        .await?
    }

    /// Start using a session if it is still wanted once the vault has saved it.
    pub(crate) async fn replace(
        &self,
        name: &str,
        token: Arc<str>,
        wanted: impl Fn() -> bool + Send + 'static,
    ) -> Replaced {
        self.with(name, move |slot| slot.replace(token, wanted))
            .await
            .unwrap_or(Replaced::Refused)
    }

    /// Remove an ended session, unless a newer one has taken its place.
    pub(crate) async fn forget(&self, name: &str, ended: Arc<str>) {
        self.with(name, move |slot| slot.forget(&ended)).await;
    }

    /// Remove a session, whichever it is, and hand it over so that it can be
    /// ended. Fails if the vault keeps it.
    pub(crate) async fn take(&self, name: &str) -> Result<Option<Arc<str>>, ()> {
        let taken = self.with(name, |slot| slot.take().map_err(|_| ())).await;
        taken.unwrap_or(Err(()))
    }
}
