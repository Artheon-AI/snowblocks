mod address;
pub mod catalog;
pub mod levels;
mod public;

use std::io::IsTerminal;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::num::NonZeroU16;

use thiserror::Error;
use tracing_subscriber::{EnvFilter, filter::filter_fn, prelude::*};

pub use address::{AddressError, InstanceAddress};
pub use public::{is_host_name, public_origin};

pub const DEFAULT_HOST: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);
pub const DEFAULT_PORT: u16 = 3001;

#[derive(Debug, Clone, Error, PartialEq, Eq)]
pub enum ConfigError {
    #[error("SNOWBLOCKS_HOST must be 127.0.0.1 or ::1")]
    InvalidHost,
    #[error("{0} must be a decimal TCP port from 1 to 65535")]
    InvalidPort(&'static str),
    #[error(
        "SNOWBLOCKS_API_URL must be a loopback HTTP(S) URL without credentials, query or fragment"
    )]
    InvalidApiUrl,
    #[error(
        "The desktop app cannot use IPv6 literals. Set SNOWBLOCKS_HOST=127.0.0.1 for the server and desktop and unset SNOWBLOCKS_API_URL."
    )]
    DesktopIpv6,
    #[error(
        "SNOWBLOCKS_ALLOWED_ORIGINS must list explicit loopback HTTP(S) or Tauri origins separated by commas"
    )]
    InvalidOrigin,
    #[error(
        "SNOWBLOCKS_PUBLIC_ORIGIN must be one HTTPS origin with a public IPv4 address or a lowercase host name, such as https://203.0.113.24 or https://snowblocks.example.com, without a path, credentials or the default port"
    )]
    InvalidPublicOrigin,
    #[error("SNOWBLOCKS_RUNS_IN can only be compose, and only the image of Snowblocks sets it")]
    InvalidRunsIn,
    #[error("SNOWBLOCKS_RATES must be off, or an address that begins with https:// or http://")]
    InvalidRates,
    #[error("SNOWBLOCKS_DESKTOP_PROFILE must be 1 to 32 lowercase letters or digits")]
    InvalidProfile,
    #[error("RUST_LOG must be a tracing filter such as info,snowblocks_server=debug")]
    InvalidLogFilter,
}

/// Preserve invalid Unicode as invalid input instead of selecting the default.
pub fn env(key: &str) -> Option<String> {
    std::env::var_os(key).map(|value| value.to_string_lossy().into_owned())
}

/// # Errors
/// Returns an error for an empty, zero or malformed port.
pub fn port(key: &'static str, raw: &str) -> Result<u16, ConfigError> {
    raw.parse::<NonZeroU16>()
        .ok()
        .filter(|_| raw.bytes().all(|b| b.is_ascii_digit()))
        .map(NonZeroU16::get)
        .ok_or(ConfigError::InvalidPort(key))
}

/// # Errors
/// Rejects invalid addresses before any listener or client uses them.
pub fn server_addr(get: impl Fn(&str) -> Option<String>) -> Result<SocketAddr, ConfigError> {
    let host = match get("SNOWBLOCKS_HOST").as_deref() {
        None | Some("127.0.0.1") => DEFAULT_HOST,
        Some("::1") => IpAddr::V6(Ipv6Addr::LOCALHOST),
        _ => return Err(ConfigError::InvalidHost),
    };
    let port = get("SNOWBLOCKS_PORT")
        .map(|value| port("SNOWBLOCKS_PORT", &value))
        .transpose()?
        .unwrap_or(DEFAULT_PORT);
    Ok(SocketAddr::new(host, port))
}

/// Accept only literal local origins, before URL parsers can normalize ambiguous input.
pub fn is_local_authority(scheme: &str, authority: &str) -> bool {
    if !matches!(scheme, "http" | "https") {
        return false;
    }
    ["127.0.0.1", "localhost", "[::1]"].iter().any(|host| {
        authority == *host
            || authority
                .strip_prefix(host)
                .and_then(|rest| rest.strip_prefix(':'))
                .is_some_and(|value| port("port", value).is_ok())
    })
}

/// # Errors
/// Rejects malformed log filters without printing the supplied value.
pub fn init_tracing(default: &str) -> Result<(), ConfigError> {
    let filter = match std::env::var("RUST_LOG") {
        Err(std::env::VarError::NotPresent) => EnvFilter::new(default),
        Ok(raw) if !raw.trim().is_empty() => {
            EnvFilter::try_new(raw).map_err(|_| ConfigError::InvalidLogFilter)?
        }
        _ => return Err(ConfigError::InvalidLogFilter),
    };
    // The protocol library traces entire requests and answers, including
    // credentials for transfers. Even a targeted RUST_LOG must not print them.
    let safe = filter_fn(|event| !event.target().starts_with("rmcp"));
    let log = tracing_subscriber::fmt::layer().with_ansi(std::io::stdout().is_terminal());
    tracing_subscriber::registry()
        .with(filter)
        .with(safe)
        .with(log)
        .init();
    Ok(())
}
