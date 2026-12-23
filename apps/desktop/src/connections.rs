//! The instances this device remembers. Each connection stands for one address
//! and one installation there for as long as it exists. A new address or a new
//! installation gets a connection of its own, so whatever still names the
//! earlier one can only fail.
//!
//! Another run of the app may change the same file, so everything starts from
//! what the file says. Nothing in it is secret.

use std::fs::{File, create_dir_all, read, remove_file, rename, write};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::warn;

use crate::address::Address;
use crate::host::{HostError, is_uuid};
use crate::sign_in::random;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Connection {
    /// Names this connection on this device only. No instance ever sees it.
    pub id: String,
    pub address: Address,
    /// The installation the person chose. Unknown for a target from the
    /// environment, or one saved by an earlier version, until it is confirmed.
    pub instance: Option<String>,
}

impl Connection {
    pub(crate) fn new(address: Address, instance: Option<String>) -> Result<Self, HostError> {
        let id = random::<16>()?;
        Ok(Self {
            id,
            address,
            instance,
        })
    }
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Known {
    pub connections: Vec<Connection>,
    /// The one this run shows, or the one shown last.
    pub current: Option<String>,
}

#[derive(Deserialize)]
struct Saved {
    connections: Vec<Value>,
    current: Option<String>,
}

/// What versions with a single connection saved.
#[derive(Deserialize)]
struct Single {
    address: String,
}

#[derive(Default)]
struct State {
    saved: Known,
    /// Only for this run: the operator's target, or what could not be saved.
    fleeting: Vec<Connection>,
    current: Option<String>,
}

pub(crate) struct Connections {
    dir: PathBuf,
    state: Mutex<State>,
}

impl Connections {
    pub(crate) fn open(dir: &Path, preset: Option<Address>) -> Result<Self, HostError> {
        let all = Self {
            dir: dir.to_owned(),
            state: Mutex::default(),
        };
        all.adopt()?;
        if let Some(address) = preset {
            let known = all.list().connections;
            let id = if let Some(same) = known.into_iter().find(|c| c.address == address) {
                same.id
            } else {
                let target = Connection::new(address, None)?;
                let id = target.id.clone();
                all.state().fleeting.push(target);
                id
            };
            all.state().current = Some(id);
        }
        Ok(all)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn file(&self) -> PathBuf {
        self.dir.join("connections.json")
    }

    /// Take over the one connection an earlier version saved.
    fn adopt(&self) -> Result<(), HostError> {
        let earlier = self.dir.join("connection.json");
        let Ok(text) = read(&earlier) else {
            return Ok(());
        };
        if !self.file().exists()
            && let Ok(single) = serde_json::from_slice::<Single>(&text)
            && let Ok(address) = Address::parse(&single.address)
        {
            let first = Connection::new(address, None)?;
            let saved = self.change(|known| {
                if known.connections.is_empty() {
                    known.current = Some(first.id.clone());
                    known.connections.push(first.clone());
                }
            });
            if saved.is_err() {
                let mut state = self.state();
                state.current = Some(first.id.clone());
                state.fleeting.push(first);
                return Ok(());
            }
        }
        // Forgetting a connection must not leave its address behind here.
        if remove_file(&earlier).is_err() {
            warn!("Could not remove the settings of an earlier version.");
        }
        Ok(())
    }

    /// Nothing if the file cannot be read as a list.
    fn load(&self) -> Option<Known> {
        let text = match read(self.file()) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return Some(Known::default()),
            Err(_) => return None,
        };
        let Saved {
            connections,
            current,
        } = serde_json::from_slice(&text).ok()?;
        let connections = connections
            .into_iter()
            .filter_map(|one| serde_json::from_value::<Connection>(one).ok())
            .filter(|one| one.instance.as_deref().is_none_or(is_uuid))
            .collect();
        Some(Known {
            connections,
            current,
        })
    }

    pub(crate) fn list(&self) -> Known {
        let loaded = self.load();
        let mut state = self.state();
        if let Some(loaded) = loaded {
            state.saved = loaded;
        }
        let mut connections = state.saved.connections.clone();
        connections.extend(state.fleeting.iter().cloned());
        let there = |id: &&String| connections.iter().any(|c| c.id == **id);
        let current = state.current.as_ref().filter(there);
        let current = current.or(state.saved.current.as_ref().filter(there));
        Known {
            current: current.or(connections.first().map(|c| &c.id)).cloned(),
            connections,
        }
    }

    /// Fails once the person has forgotten it, or gave it another address.
    pub(crate) fn get(&self, id: &str) -> Result<Connection, HostError> {
        let found = self.list().connections.into_iter().find(|c| c.id == id);
        found.ok_or(HostError::Moved)
    }

    /// Change the saved list, one run of the app at a time.
    fn change<T>(&self, apply: impl FnOnce(&mut Known) -> T) -> io::Result<T> {
        create_dir_all(&self.dir)?;
        let lock = File::create(self.dir.join("connections.lock"))?;
        lock.lock()?;
        let mut known = self.load().unwrap_or_else(|| self.state().saved.clone());
        let result = apply(&mut known);
        // A crash halfway leaves the list from before.
        let next = self.dir.join("connections.next");
        write(&next, serde_json::to_vec(&known)?)?;
        rename(&next, self.file())?;
        self.state().saved = known;
        Ok(result)
    }

    fn is_fleeting(&self, id: &str) -> bool {
        self.state().fleeting.iter().any(|c| c.id == id)
    }

    /// Another run may have added the same one meanwhile, which is then used.
    pub(crate) fn add(&self, added: Connection) -> Connection {
        let saved = self.change(|known| {
            let same = known
                .connections
                .iter()
                .find(|c| c.instance == added.instance);
            if let Some(same) = same {
                return same.clone();
            }
            known.connections.push(added.clone());
            added.clone()
        });
        saved.unwrap_or_else(|_| {
            warn!("Could not remember this connection. Choose it again after a restart.");
            self.state().fleeting.push(added.clone());
            added
        })
    }

    /// The installation to insist on from now. It is chosen once.
    pub(crate) fn confirm(&self, id: &str, instance: &str) -> Result<Connection, HostError> {
        let settle = |all: &mut Vec<Connection>| {
            let found = all.iter_mut().find(|c| c.id == id)?;
            Some(found.instance.get_or_insert_with(|| instance.to_owned()) == instance)
        };
        let settled = if self.is_fleeting(id) {
            settle(&mut self.state().fleeting)
        } else {
            self.change(|known| settle(&mut known.connections))
                .map_err(|_| HostError::Unavailable)?
        };
        match settled {
            Some(true) => self.get(id),
            Some(false) => Err(HostError::Replaced),
            None => Err(HostError::Moved),
        }
    }

    /// Remove a connection, and put another in its place if there is one.
    pub(crate) fn replace(&self, id: &str, next: Option<&Connection>) -> Result<(), HostError> {
        let swap = |all: &mut Vec<Connection>| {
            let at = all.iter().position(|c| c.id == id);
            if let Some(at) = at {
                all.splice(at..=at, next.cloned());
            }
            at.is_some()
        };
        let found = if self.is_fleeting(id) {
            swap(&mut self.state().fleeting)
        } else {
            self.change(|known| swap(&mut known.connections))
                .map_err(|_| HostError::Unavailable)?
        };
        // Another run was faster.
        if found { Ok(()) } else { Err(HostError::Moved) }
    }

    /// Show this one, also after the next start.
    pub(crate) fn select(&self, id: &str) -> Result<(), HostError> {
        self.get(id)?;
        self.state().current = Some(id.to_owned());
        if !self.is_fleeting(id)
            && self
                .change(|known| known.current = Some(id.to_owned()))
                .is_err()
        {
            warn!("Could not remember which connection was used last.");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_runs_that_settle_the_same_connection_agree_on_one_installation() {
        let dir = std::env::temp_dir().join(random::<16>().expect("id"));
        create_dir_all(&dir).expect("folder");
        let all = Connections::open(&dir, None).expect("connections");
        let address = Address::parse("http://127.0.0.1:3001").expect("address");
        let link = all.add(Connection::new(address, None).expect("connection"));
        let (first, second) = (
            "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11",
            "7c9ad3c0-1b7e-4a59-8a5e-6e1b0f3c2d22",
        );
        let settled = all.confirm(&link.id, first).expect("settled");
        assert_eq!(settled.instance.as_deref(), Some(first));
        assert_eq!(all.confirm(&link.id, second), Err(HostError::Replaced));
        assert_eq!(all.get(&link.id), Ok(settled));
        std::fs::remove_dir_all(dir).expect("clean up");
    }
}
