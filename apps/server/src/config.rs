use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use http::HeaderValue;
use thiserror::Error;

pub const DEFAULT_HOST: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);
pub const DEFAULT_PORT: u16 = 3001;
pub const DEFAULT_WEB_PORT: u16 = 5173;

const TAURI_MACOS_LINUX_ORIGIN: &str = "tauri://localhost";
const TAURI_WINDOWS_ORIGIN: &str = "http://tauri.localhost";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerConfig {
    pub host: IpAddr,
    pub port: u16,
    pub allowed_origins: Vec<HeaderValue>,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error(
        "SNOWBLOCKS_HOST must be a valid loopback IP address (for example 127.0.0.1 or ::1), got `{value}`"
    )]
    InvalidHost { value: String },

    #[error(
        "SNOWBLOCKS_HOST must be a loopback address (for example 127.0.0.1 or ::1); refusing non-loopback address `{host}`"
    )]
    NonLoopbackHost { host: IpAddr },

    #[error("{name} must be a valid TCP port (0..=65535), got `{value}`")]
    InvalidPort { name: &'static str, value: String },

    #[error("SNOWBLOCKS_ALLOWED_ORIGINS must contain at least one explicit origin")]
    EmptyAllowedOrigins,

    #[error(
        "SNOWBLOCKS_ALLOWED_ORIGINS cannot contain wildcard `*`; list explicit browser or Tauri origins"
    )]
    WildcardOriginNotAllowed,

    #[error(
        "SNOWBLOCKS_ALLOWED_ORIGINS contains an invalid origin `{value}` (expected scheme://host[:port])"
    )]
    InvalidOrigin { value: String },
}

impl ServerConfig {
    /// Reads server configuration from environment variables.
    ///
    /// # Errors
    ///
    /// Returns [`ConfigError`] if any configured variable is malformed, non-loopback,
    /// or contains an invalid or wildcard CORS origin.
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_vars(|key| std::env::var(key).ok())
    }

    /// Reads server configuration from a custom variable lookup function.
    ///
    /// # Examples
    ///
    /// ```
    /// use snowblocks_server::{DEFAULT_HOST, DEFAULT_PORT, ServerConfig};
    ///
    /// let defaults = ServerConfig::from_vars(|_| None)?;
    /// assert_eq!(defaults.host, DEFAULT_HOST);
    /// assert_eq!(defaults.port, DEFAULT_PORT);
    ///
    /// let rejected = ServerConfig::from_vars(|key| match key {
    ///     "SNOWBLOCKS_HOST" => Some("0.0.0.0".to_owned()),
    ///     _ => None,
    /// });
    /// assert!(rejected.is_err());
    /// # Ok::<(), snowblocks_server::ConfigError>(())
    /// ```
    ///
    /// # Errors
    ///
    /// Returns [`ConfigError`] if any configured variable is malformed, non-loopback,
    /// or contains an invalid or wildcard CORS origin.
    pub fn from_vars<F>(get_var: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let host = match get_var("SNOWBLOCKS_HOST") {
            None => DEFAULT_HOST,
            Some(raw) => parse_loopback_host(&raw)?,
        };

        let port = match get_var("SNOWBLOCKS_PORT") {
            None => DEFAULT_PORT,
            Some(raw) => parse_port("SNOWBLOCKS_PORT", &raw)?,
        };

        let web_port = match get_var("SNOWBLOCKS_WEB_PORT") {
            None => DEFAULT_WEB_PORT,
            Some(raw) => parse_port("SNOWBLOCKS_WEB_PORT", &raw)?,
        };

        let allowed_origins = match get_var("SNOWBLOCKS_ALLOWED_ORIGINS") {
            None => default_allowed_origins(web_port)?,
            Some(raw) => parse_allowed_origins(&raw)?,
        };

        Ok(Self {
            host,
            port,
            allowed_origins,
        })
    }

    #[must_use]
    pub const fn socket_addr(&self) -> SocketAddr {
        SocketAddr::new(self.host, self.port)
    }
}

fn parse_loopback_host(raw: &str) -> Result<IpAddr, ConfigError> {
    let trimmed = raw.trim();
    let ip: IpAddr = trimmed.parse().map_err(|_| ConfigError::InvalidHost {
        value: raw.to_owned(),
    })?;
    if !ip.is_loopback() {
        return Err(ConfigError::NonLoopbackHost { host: ip });
    }
    Ok(ip)
}

fn parse_port(name: &'static str, raw: &str) -> Result<u16, ConfigError> {
    raw.trim()
        .parse::<u16>()
        .map_err(|_| ConfigError::InvalidPort {
            name,
            value: raw.to_owned(),
        })
}

fn default_allowed_origins(web_port: u16) -> Result<Vec<HeaderValue>, ConfigError> {
    let candidates = [
        format!("http://127.0.0.1:{web_port}"),
        format!("http://localhost:{web_port}"),
        TAURI_MACOS_LINUX_ORIGIN.to_owned(),
        TAURI_WINDOWS_ORIGIN.to_owned(),
    ];

    candidates
        .iter()
        .map(|origin| parse_single_origin(origin))
        .collect()
}

fn parse_allowed_origins(raw: &str) -> Result<Vec<HeaderValue>, ConfigError> {
    let mut origins = Vec::new();
    for entry in raw.split(',') {
        let trimmed = entry.trim();
        if trimmed.is_empty() {
            return Err(ConfigError::InvalidOrigin {
                value: entry.to_owned(),
            });
        }
        origins.push(parse_single_origin(trimmed)?);
    }

    if origins.is_empty() {
        return Err(ConfigError::EmptyAllowedOrigins);
    }

    Ok(origins)
}

fn parse_single_origin(raw: &str) -> Result<HeaderValue, ConfigError> {
    if raw == "*" {
        return Err(ConfigError::WildcardOriginNotAllowed);
    }

    let Some((scheme, rest)) = raw.split_once("://") else {
        return Err(ConfigError::InvalidOrigin {
            value: raw.to_owned(),
        });
    };

    let valid_scheme = !scheme.is_empty()
        && scheme
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'-' | b'.'));
    let valid_authority =
        !rest.is_empty() && !rest.contains('/') && !rest.contains(char::is_whitespace);

    if !valid_scheme || !valid_authority {
        return Err(ConfigError::InvalidOrigin {
            value: raw.to_owned(),
        });
    }

    HeaderValue::from_str(raw).map_err(|_| ConfigError::InvalidOrigin {
        value: raw.to_owned(),
    })
}
