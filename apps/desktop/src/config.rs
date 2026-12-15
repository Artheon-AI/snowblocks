pub use snowblocks_local::ConfigError as DesktopConfigError;
use snowblocks_local::{env, is_local_authority, server_addr};
use tauri::Url;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopConfig {
    api_base_url: String,
    connect_origin: String,
}

impl DesktopConfig {
    /// Reads desktop target configuration from environment variables.
    ///
    /// # Errors
    ///
    /// Returns [`DesktopConfigError`] when target configuration is invalid or non-loopback.
    pub fn from_env() -> Result<Self, DesktopConfigError> {
        Self::from_vars(env)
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
        let addr = server_addr(&get_var)?;
        let raw = get_var("SNOWBLOCKS_API_URL").unwrap_or_else(|| format!("http://{addr}"));
        let (scheme, rest) = raw
            .split_once("://")
            .ok_or(DesktopConfigError::InvalidApiUrl)?;
        let authority = rest.split_once('/').map_or(rest, |(host, _)| host);
        if !is_local_authority(scheme, authority)
            || raw.contains(['?', '#', '\\'])
            || raw.contains(char::is_whitespace)
            || raw.contains(char::is_control)
        {
            return Err(DesktopConfigError::InvalidApiUrl);
        }
        let parsed = Url::parse(&raw).map_err(|_| DesktopConfigError::InvalidApiUrl)?;
        // WebKit rejects bracketed IP literals in connect-src.
        if parsed.host_str() == Some("[::1]") {
            return Err(DesktopConfigError::DesktopIpv6);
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
