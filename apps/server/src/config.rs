use std::net::SocketAddr;

use http::HeaderValue;
use snowblocks_local::{ConfigError, env, is_local_authority, port, server_addr};

use crate::origin::PublicOrigin;

pub const DEFAULT_WEB_PORT: u16 = 5173;
const TAURI_ORIGINS: [&str; 2] = ["tauri://localhost", "http://tauri.localhost"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerConfig {
    addr: SocketAddr,
    pub(crate) database_socket: Option<std::path::PathBuf>,
    pub(crate) allowed_origins: Vec<HeaderValue>,
    pub(crate) web_origin: String,
    pub(crate) public_origin: Option<PublicOrigin>,
    pub(crate) web_dir: Option<std::path::PathBuf>,
}

impl ServerConfig {
    /// # Errors
    /// Rejects invalid listener or origin settings.
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_vars(env)
    }

    /// Reads server configuration from a custom variable lookup function.
    ///
    /// ```
    /// use snowblocks_server::ServerConfig;
    /// let defaults = ServerConfig::from_vars(|_| None)?;
    /// assert_eq!(defaults.socket_addr().to_string(), "127.0.0.1:3001");
    /// # Ok::<(), snowblocks_server::ConfigError>(())
    /// ```
    ///
    /// # Errors
    /// Rejects invalid listener or origin settings.
    pub fn from_vars(get: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let addr = server_addr(&get)?;
        let web_port = get("SNOWBLOCKS_WEB_PORT")
            .map(|value| port("SNOWBLOCKS_WEB_PORT", &value))
            .transpose()?
            .unwrap_or(DEFAULT_WEB_PORT);
        let suffix = if web_port == 80 {
            String::new()
        } else {
            format!(":{web_port}")
        };
        let origins = get("SNOWBLOCKS_ALLOWED_ORIGINS").unwrap_or_else(|| {
            format!(
                "http://127.0.0.1{suffix},http://localhost{suffix},{}",
                TAURI_ORIGINS.join(",")
            )
        });
        let allowed_origins = origins
            .split(',')
            .map(|entry| {
                let origin = entry.trim();
                if !TAURI_ORIGINS.contains(&origin)
                    && !origin
                        .split_once("://")
                        .is_some_and(|(scheme, authority)| is_local_authority(scheme, authority))
                {
                    return Err(ConfigError::InvalidOrigin);
                }
                HeaderValue::from_str(origin).map_err(|_| ConfigError::InvalidOrigin)
            })
            .collect::<Result<_, _>>()?;
        Ok(Self {
            addr,
            database_socket: get("SNOWBLOCKS_DATABASE_SOCKET").map(Into::into),
            allowed_origins,
            web_origin: format!("http://127.0.0.1{suffix}"),
            public_origin: get("SNOWBLOCKS_PUBLIC_ORIGIN")
                .map(|raw| PublicOrigin::parse(&raw))
                .transpose()?,
            web_dir: get("SNOWBLOCKS_WEB_DIR").map(Into::into),
        })
    }

    /// Let the OS choose an available port for an isolated test server.
    #[must_use]
    pub fn with_ephemeral_port(mut self) -> Self {
        self.addr.set_port(0);
        self
    }

    /// Where people open the instance, before an administrator adds a domain.
    pub(crate) fn page(&self) -> String {
        match (&self.public_origin, &self.web_dir) {
            (Some(public), _) => format!("https://{}", public.authority()),
            // A server that includes the web client is where people open it.
            (None, Some(_)) => format!("http://{}", self.addr),
            (None, None) => self.web_origin.clone(),
        }
    }

    #[must_use]
    pub const fn socket_addr(&self) -> SocketAddr {
        self.addr
    }
}
