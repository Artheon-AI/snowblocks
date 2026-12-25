//! Where people open an instance from other machines. The server and whoever sets it up have to agree
//! on what is one.
use std::net::Ipv4Addr;

use crate::{ConfigError, port};

/// Accepts only the exact text a browser sends as `Origin`.
///
/// # Errors
/// Says what an address has to look like.
pub fn public_origin(raw: &str) -> Result<&str, ConfigError> {
    let invalid = ConfigError::InvalidPublicOrigin;
    let authority = raw.strip_prefix("https://").ok_or(invalid.clone())?;
    let (host, number) = match authority.split_once(':') {
        Some((host, number)) => (host, Some(number)),
        None => (authority, None),
    };
    let canonical_port = number.is_none_or(|raw| {
        !raw.starts_with('0') && port("port", raw).is_ok_and(|value| value != 443)
    });
    // Rust reads only the one way in which a browser writes it. It has no port, because
    // nobody gets a certificate for it without 80 or 443.
    let ip = authority
        .parse::<Ipv4Addr>()
        .is_ok_and(|ip| !ip.is_loopback() && !ip.is_unspecified());
    if ip || canonical_port && is_host_name(host) {
        Ok(raw)
    } else {
        Err(invalid)
    }
}

/// Whether a browser writes this name of a host in the same way.
pub fn is_host_name(host: &str) -> bool {
    let label = |label: &str| {
        (1..=63).contains(&label.len())
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    };
    // Browsers read a numeric last label as an IP address and rewrite it.
    let last = host.rsplit('.').next().unwrap_or_default();
    host.len() <= 253
        && !last.starts_with(|c: char| c.is_ascii_digit())
        && host.split('.').all(label)
}
