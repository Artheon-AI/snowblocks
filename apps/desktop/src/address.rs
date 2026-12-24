use std::fmt;

use serde::{Deserialize, Serialize};
use snowblocks_local::{AddressError, InstanceAddress, is_local_authority};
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
        // The window of the app cannot load from an IPv6 literal.
        if raw.contains('[') {
            return Err(HostError::InvalidAddress);
        }
        let InstanceAddress { origin, local } =
            InstanceAddress::parse(raw).map_err(|error| match error {
                AddressError::Invalid => HostError::InvalidAddress,
                AddressError::Insecure => HostError::InsecureAddress,
            })?;
        Ok(Self {
            base: origin,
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
