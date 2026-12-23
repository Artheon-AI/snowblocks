use std::fmt;

use serde::{Deserialize, Serialize};
use snowblocks_local::is_local_authority;
use tauri::Url;

use crate::host::HostError;

/// An instance the person chose. Loopback may use HTTP. Any other host needs
/// HTTPS, because the app sends it a credential.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Address {
    base: String,
    local: bool,
}

fn authority_of(raw: &str) -> Option<(&str, &str)> {
    let (scheme, rest) = raw.split_once("://")?;
    Some((scheme, rest.split_once('/').map_or(rest, |(host, _)| host)))
}

impl Address {
    /// # Errors
    /// Rejects credentials, paths, queries and unprotected remote addresses.
    pub fn parse(raw: &str) -> Result<Self, HostError> {
        let raw = raw.trim();
        let full = if raw.contains("://") {
            raw.to_owned()
        } else if is_local_authority("http", raw) {
            format!("http://{raw}")
        } else {
            format!("https://{raw}")
        };
        let invalid = HostError::InvalidAddress;
        let (scheme, authority) = authority_of(&full).ok_or(invalid)?;
        let url = Url::parse(&full).map_err(|_| invalid)?;
        // Compare with the literal input. URL parsing alone accepts shortened
        // IP addresses, hidden credentials and lookalike separators.
        let port = authority.rsplit_once(':').map(|(_, port)| port);
        if !matches!(scheme, "http" | "https")
            || authority.is_empty()
            || full.contains(['@', '?', '#', '\\', '%', '['])
            || full.contains(|c: char| c.is_whitespace() || c.is_control())
            || url.path() != "/"
            || port.is_some_and(|p| snowblocks_local::port("port", p).is_err())
        {
            return Err(invalid);
        }
        let host = port.map_or(authority, |port| {
            &authority[..authority.len() - port.len() - 1]
        });
        if !host.eq_ignore_ascii_case(url.host_str().unwrap_or_default()) {
            return Err(invalid);
        }
        let local = is_local_authority(scheme, authority);
        if !local && scheme != "https" {
            return Err(HostError::InsecureAddress);
        }
        Ok(Self {
            base: url.origin().ascii_serialization(),
            local,
        })
    }

    /// A loopback target already validated from the environment.
    pub(crate) fn loopback(base: &str) -> Self {
        Self {
            base: base.to_owned(),
            local: true,
        }
    }

    pub(crate) const fn is_local(&self) -> bool {
        self.local
    }
}

impl TryFrom<String> for Address {
    type Error = HostError;
    fn try_from(raw: String) -> Result<Self, HostError> {
        Self::parse(&raw)
    }
}

impl From<Address> for String {
    fn from(address: Address) -> Self {
        address.base
    }
}

impl fmt::Display for Address {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.base)
    }
}

/// The instance names the page where people approve this app. Accept its own
/// origin. A local instance may serve its web client from another loopback port.
pub(crate) fn authorize_page(address: &Address, raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    let origin = url.origin().ascii_serialization();
    let (scheme, authority) = authority_of(raw)?;
    let expected = format!("{origin}/authorize");
    let trusted = if address.local {
        is_local_authority(scheme, authority)
    } else {
        origin == address.base
    };
    (trusted && raw == expected).then_some(url)
}
