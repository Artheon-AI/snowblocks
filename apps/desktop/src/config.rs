use std::net::IpAddr;

use tauri::Url;
use thiserror::Error;

pub const DEFAULT_API_HOST: &str = "127.0.0.1";
pub const DEFAULT_API_PORT: u16 = 3001;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopConfig {
    api_base_url: String,
    connect_origin: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum DesktopConfigError {
    #[error(
        "SNOWBLOCKS_HOST must be a loopback host or IP (for example 127.0.0.1, localhost, or ::1), got `{value}`"
    )]
    InvalidHost { value: String },

    #[error(
        "SNOWBLOCKS_HOST must be a loopback address (127.0.0.1, localhost, or ::1); refusing non-loopback target `{value}`"
    )]
    NonLoopbackHost { value: String },

    #[error("SNOWBLOCKS_PORT must be a TCP port between 1 and 65535, got `{value}`")]
    InvalidPort { value: String },

    #[error("SNOWBLOCKS_API_URL must be a valid http:// or https:// URL, got `{value}`")]
    InvalidApiUrl { value: String },

    #[error("SNOWBLOCKS_API_URL must use http:// or https://, got `{value}`")]
    InvalidScheme { value: String },

    #[error("SNOWBLOCKS_API_URL must not contain embedded credentials")]
    CredentialsNotAllowed,

    #[error("SNOWBLOCKS_API_URL must not contain query parameters or fragments")]
    QueryOrFragmentNotAllowed,
}

impl DesktopConfig {
    /// Reads desktop target configuration from environment variables.
    ///
    /// # Errors
    ///
    /// Returns [`DesktopConfigError`] when target configuration is invalid or non-loopback.
    pub fn from_env() -> Result<Self, DesktopConfigError> {
        Self::from_vars(|key| std::env::var(key).ok())
    }

    /// Reads desktop target configuration from a custom variable lookup function.
    ///
    /// # Errors
    ///
    /// Returns [`DesktopConfigError`] when target configuration is invalid or non-loopback.
    pub fn from_vars<F>(get_var: F) -> Result<Self, DesktopConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        if let Some(raw_url) = get_var("SNOWBLOCKS_API_URL") {
            let trimmed = raw_url.trim();
            if !trimmed.is_empty() {
                return Self::from_api_url(trimmed);
            }
        }

        let host = match get_var("SNOWBLOCKS_HOST") {
            Some(raw) if !raw.trim().is_empty() => parse_loopback_host(&raw)?,
            _ => DEFAULT_API_HOST.to_owned(),
        };

        let port = match get_var("SNOWBLOCKS_PORT") {
            Some(raw) if !raw.trim().is_empty() => parse_tcp_port(&raw)?,
            _ => DEFAULT_API_PORT,
        };

        let formatted_host = if host.contains(':') && !host.starts_with('[') {
            format!("[{host}]")
        } else {
            host
        };
        let candidate = format!("http://{formatted_host}:{port}");
        Self::from_api_url(&candidate)
    }

    fn from_api_url(raw: &str) -> Result<Self, DesktopConfigError> {
        let parsed = Url::parse(raw).map_err(|_| DesktopConfigError::InvalidApiUrl {
            value: raw.to_owned(),
        })?;

        if parsed.scheme() != "http" && parsed.scheme() != "https" {
            return Err(DesktopConfigError::InvalidScheme {
                value: raw.to_owned(),
            });
        }

        if !parsed.username().is_empty() || parsed.password().is_some() {
            return Err(DesktopConfigError::CredentialsNotAllowed);
        }

        if parsed.query().is_some() || parsed.fragment().is_some() {
            return Err(DesktopConfigError::QueryOrFragmentNotAllowed);
        }

        if !is_loopback_url_host(&parsed) {
            let host_display = parsed.host_str().unwrap_or(raw).to_owned();
            return Err(DesktopConfigError::NonLoopbackHost {
                value: host_display,
            });
        }

        let connect_origin = parsed.origin().ascii_serialization();
        let trimmed_path = parsed.path().trim_end_matches('/');
        let api_base_url = format!("{connect_origin}{trimmed_path}");

        Ok(Self {
            api_base_url,
            connect_origin,
        })
    }

    #[must_use]
    pub fn api_base_url(&self) -> &str {
        &self.api_base_url
    }

    #[must_use]
    pub fn connect_origin(&self) -> &str {
        &self.connect_origin
    }

    #[must_use]
    pub fn build_csp(&self) -> String {
        format!(
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self' {}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
            self.connect_origin
        )
    }

    /// Builds a minimal initialization script that exposes only the validated target base URL
    /// to the shared web client (never raw environment variables or secrets).
    ///
    /// # Errors
    ///
    /// Returns [`serde_json::Error`] if serializing the target payload fails.
    pub fn runtime_target_init_script(&self) -> Result<String, serde_json::Error> {
        let payload = serde_json::json!({ "apiUrl": self.api_base_url });
        let serialized = serde_json::to_string(&payload)?;
        Ok(format!(
            "Object.defineProperty(globalThis, \"__SNOWBLOCKS_RUNTIME_TARGET__\", {{ value: Object.freeze({serialized}), writable: false, configurable: false }});"
        ))
    }
}

/// Allows top-level webview navigation only within the bundled Tauri app origin.
#[must_use]
pub fn is_allowed_webview_navigation(url: &Url) -> bool {
    if url.port().is_some() {
        return false;
    }

    matches!(
        (url.scheme(), url.host_str()),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
    )
}

fn parse_loopback_host(raw: &str) -> Result<String, DesktopConfigError> {
    let trimmed = raw.trim();
    if trimmed.contains("://")
        || trimmed.contains('/')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.chars().any(char::is_whitespace)
    {
        return Err(DesktopConfigError::InvalidHost {
            value: raw.to_owned(),
        });
    }

    let unbracketed = trimmed
        .strip_prefix('[')
        .and_then(|value| value.strip_suffix(']'))
        .unwrap_or(trimmed);

    if unbracketed.eq_ignore_ascii_case("localhost") {
        return Ok("localhost".to_owned());
    }

    let ip: IpAddr = unbracketed
        .parse()
        .map_err(|_| DesktopConfigError::NonLoopbackHost {
            value: raw.to_owned(),
        })?;

    if !ip.is_loopback() {
        return Err(DesktopConfigError::NonLoopbackHost {
            value: raw.to_owned(),
        });
    }

    Ok(ip.to_string())
}

fn parse_tcp_port(raw: &str) -> Result<u16, DesktopConfigError> {
    let trimmed = raw.trim();
    let port = trimmed
        .parse::<u16>()
        .map_err(|_| DesktopConfigError::InvalidPort {
            value: raw.to_owned(),
        })?;

    if port == 0 {
        return Err(DesktopConfigError::InvalidPort {
            value: raw.to_owned(),
        });
    }

    Ok(port)
}

fn is_loopback_url_host(url: &Url) -> bool {
    match url.host_str() {
        Some(host) if host.eq_ignore_ascii_case("localhost") => true,
        Some(host) => {
            let unbracketed = host
                .strip_prefix('[')
                .and_then(|value| value.strip_suffix(']'))
                .unwrap_or(host);
            unbracketed
                .parse::<IpAddr>()
                .is_ok_and(|ip| ip.is_loopback())
        }
        None => false,
    }
}
