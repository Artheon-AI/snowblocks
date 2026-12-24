//! The keychain of the system: the login keychain on macOS, and the keyring of the desktop on
//! Linux. A server has none, and says so at once.
use std::sync::Arc;

use keyring_core::{CredentialStore, Entry, Error};

/// The name of the entries, also in the question of the system whether this program may read one.
pub(crate) const SERVICE: &str = "Snowblocks CLI";

/// What a person calls it.
pub(crate) const NAME: &str = if cfg!(target_os = "macos") {
    "the keychain of this Mac"
} else {
    "the keyring of this machine"
};

/// For whoever has to take an entry out by hand.
pub(crate) fn left(entry: &str) -> String {
    format!("The entry {entry} could not be taken out of {NAME}. You can delete it there.")
}

/// Entries under one name.
pub(crate) struct Keychain {
    service: String,
}

impl Keychain {
    pub(crate) const fn named(service: String) -> Self {
        Self { service }
    }

    pub(crate) fn save(&self, name: &str, secret: &str) -> Result<(), Error> {
        self.entry(name)?.set_password(secret)
    }

    pub(crate) fn read(&self, name: &str) -> Result<String, Error> {
        self.entry(name)?.get_password()
    }

    pub(crate) fn remove(&self, name: &str) -> Result<(), Error> {
        self.entry(name)?.delete_credential()
    }

    fn entry(&self, name: &str) -> Result<Entry, Error> {
        system()?.build(&self.service, name, None)
    }
}

#[cfg(target_os = "macos")]
fn system() -> Result<Arc<CredentialStore>, Error> {
    Ok(apple_native_keyring_store::keychain::Store::new()?)
}

#[cfg(target_os = "linux")]
fn system() -> Result<Arc<CredentialStore>, Error> {
    Ok(dbus_secret_service_keyring_store::Store::new()?)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn system() -> Result<Arc<CredentialStore>, Error> {
    Err(Error::NoDefaultStore)
}
