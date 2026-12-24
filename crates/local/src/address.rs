use thiserror::Error;
use url::Url;

use crate::{is_local_authority, port};

#[derive(Debug, Clone, Copy, Error, PartialEq, Eq)]
pub enum AddressError {
    /// No address, or one with more in it than where an instance is.
    #[error("invalid_address")]
    Invalid,
    /// Another machine without HTTPS.
    #[error("insecure_address")]
    Insecure,
}

/// Where an instance is, as someone typed it. This machine may use HTTP. Any other host needs
/// HTTPS, because a client sends it a credential.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstanceAddress {
    /// The scheme, the host and the port, unless it is the usual one.
    pub origin: String,
    /// Whether it is this machine.
    pub local: bool,
}

impl InstanceAddress {
    /// # Errors
    /// Rejects credentials, paths, queries and unprotected remote addresses.
    pub fn parse(raw: &str) -> Result<Self, AddressError> {
        let raw = raw.trim();
        let full = if raw.contains("://") {
            raw.to_owned()
        } else if is_local_authority("http", raw.trim_end_matches('/')) {
            format!("http://{raw}")
        } else {
            format!("https://{raw}")
        };
        let invalid = AddressError::Invalid;
        let (scheme, rest) = full.split_once("://").ok_or(invalid)?;
        let authority = rest.split_once('/').map_or(rest, |(host, _)| host);
        let url = Url::parse(&full).map_err(|_| invalid)?;
        let local = is_local_authority(scheme, authority);
        // Compare with the literal input. URL parsing alone accepts shortened
        // IP addresses, hidden credentials and lookalike separators.
        let host = if local {
            url.host_str().unwrap_or_default()
        } else {
            let number = authority.rsplit_once(':').map(|(_, number)| number);
            if number.is_some_and(|number| port("port", number).is_err()) {
                return Err(invalid);
            }
            number.map_or(authority, |number| {
                &authority[..authority.len() - number.len() - 1]
            })
        };
        if !matches!(scheme, "http" | "https")
            || host.is_empty()
            || full.contains(['@', '?', '#', '\\', '%'])
            // Nothing that a shell would read as more than a name.
            || (!local && !host.chars().all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c)))
            || full.contains(|c: char| c.is_whitespace() || c.is_control())
            || url.path() != "/"
            || !host.eq_ignore_ascii_case(url.host_str().unwrap_or_default())
        {
            return Err(invalid);
        }
        if !local && scheme != "https" {
            return Err(AddressError::Insecure);
        }
        Ok(Self {
            origin: url.origin().ascii_serialization(),
            local,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_this_machine_goes_without_https() {
        for (typed, origin, local) in [
            (
                "https://blocks.example.com",
                "https://blocks.example.com",
                false,
            ),
            ("blocks.example.com/", "https://blocks.example.com", false),
            (
                "https://Blocks.example.com:443",
                "https://blocks.example.com",
                false,
            ),
            (
                " https://blocks.example.com:8443 ",
                "https://blocks.example.com:8443",
                false,
            ),
            ("http://127.0.0.1:3001/", "http://127.0.0.1:3001", true),
            ("localhost:3001", "http://localhost:3001", true),
            ("http://[::1]:3001", "http://[::1]:3001", true),
            ("https://localhost:8443", "https://localhost:8443", true),
        ] {
            let address = InstanceAddress::parse(typed);
            let origin = origin.to_owned();
            assert_eq!(address, Ok(InstanceAddress { origin, local }), "{typed}");
        }
        for (typed, error) in [
            ("http://blocks.example.com", AddressError::Insecure),
            ("http://192.168.1.4:3001", AddressError::Insecure),
            ("http://127.0.0.1.example.com", AddressError::Insecure),
            ("", AddressError::Invalid),
            ("https://", AddressError::Invalid),
            (
                "https://nora:private@blocks.example.com",
                AddressError::Invalid,
            ),
            (
                "https://127.0.0.1@blocks.example.com",
                AddressError::Invalid,
            ),
            ("https://blocks.example.com/connect", AddressError::Invalid),
            (
                "https://blocks.example.com?token=private",
                AddressError::Invalid,
            ),
            ("https://blocks.example.com:0", AddressError::Invalid),
            (
                "https://blocks.example.com\\@other.example.com",
                AddressError::Invalid,
            ),
            ("https://bl\u{1b}ocks.example.com", AddressError::Invalid),
            // It is printed as a part of commands.
            ("https://$(id).example.com", AddressError::Invalid),
            ("https://blocks.example.com;id", AddressError::Invalid),
            ("https://blöcke.example.com", AddressError::Invalid),
            ("http://127.1:3001", AddressError::Invalid),
            ("https://[::2]", AddressError::Invalid),
            ("ftp://blocks.example.com", AddressError::Invalid),
        ] {
            assert_eq!(InstanceAddress::parse(typed), Err(error), "{typed}");
        }
    }
}
