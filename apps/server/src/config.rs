use std::net::{Ipv4Addr, SocketAddr};

use http::HeaderValue;
use snowblocks_local::{ConfigError, env, is_local_authority, port, server_addr};
use url::Url;

use crate::bank::ADDRESS;
use crate::origin::PublicOrigin;

pub const DEFAULT_WEB_PORT: u16 = 5173;
const TAURI_ORIGINS: [&str; 2] = ["tauri://localhost", "http://tauri.localhost"];

/// Who brings the programs of this server, and so who can replace them with newer ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RunsIn {
    /// Whoever set up this machine.
    Machine,
    /// The image that `docker compose` pulled. The server cannot change it.
    Compose,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerConfig {
    pub(crate) runs_in: RunsIn,
    addr: SocketAddr,
    pub(crate) database_socket: Option<std::path::PathBuf>,
    pub(crate) allowed_origins: Vec<HeaderValue>,
    pub(crate) web_origin: String,
    pub(crate) public_origin: Option<PublicOrigin>,
    pub(crate) web_dir: Option<std::path::PathBuf>,
    pub(crate) files: Option<std::path::PathBuf>,
    /// Where an update says how far it is. There can be none yet.
    pub(crate) update: Option<std::path::PathBuf>,
    /// Where to leave a request for an update. Only a server that a service updates has this.
    pub(crate) ask_for_update: Option<std::path::PathBuf>,
    /// Where the rates of currencies are from. None if nobody is asked for them.
    pub(crate) bank: Option<String>,
    /// Another place with releases than ours. They have to be signed just the same.
    pub(crate) releases: Option<String>,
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
        let runs_in = match get("SNOWBLOCKS_RUNS_IN").as_deref() {
            None => RunsIn::Machine,
            Some("compose") => RunsIn::Compose,
            Some(_) => return Err(ConfigError::InvalidRunsIn),
        };
        let mut addr = server_addr(&get)?;
        if runs_in == RunsIn::Compose {
            // The loopback of a container is its own, where nothing that Docker leads there arrives.
            // Who may come is decided by the ports in the Compose file.
            addr.set_ip(Ipv4Addr::UNSPECIFIED.into());
        }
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
            runs_in,
            addr,
            database_socket: get("SNOWBLOCKS_DATABASE_SOCKET").map(Into::into),
            allowed_origins,
            web_origin: format!("http://127.0.0.1{suffix}"),
            public_origin: get("SNOWBLOCKS_PUBLIC_ORIGIN")
                .map(|raw| PublicOrigin::parse(&raw))
                .transpose()?,
            web_dir: get("SNOWBLOCKS_WEB_DIR").map(Into::into),
            files: get("SNOWBLOCKS_FILES")
                .filter(|p| !p.is_empty())
                .map(Into::into),
            update: get("SNOWBLOCKS_UPDATE").map(Into::into),
            ask_for_update: get("SNOWBLOCKS_ASK_FOR_UPDATE").map(Into::into),
            bank: match get("SNOWBLOCKS_RATES") {
                // No test asks the real one, whatever it does.
                None => (!cfg!(test)).then(|| ADDRESS.to_owned()),
                Some(off) if off.eq_ignore_ascii_case("off") => None,
                Some(other) => match Url::parse(&other) {
                    Ok(url) if matches!(url.scheme(), "http" | "https") => Some(other),
                    _ => return Err(ConfigError::InvalidRates),
                },
            },
            releases: get("SNOWBLOCKS_RELEASES"),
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
            // A server that includes the web client is where people open it. The Compose file gives
            // it the same port on the machine.
            (None, Some(_)) => format!("http://{}", self.beside()),
            (None, None) => self.web_origin.clone(),
        }
    }

    /// Where the machine itself reaches this server.
    pub(crate) fn beside(&self) -> SocketAddr {
        match self.runs_in {
            RunsIn::Machine => self.addr,
            RunsIn::Compose => SocketAddr::from((Ipv4Addr::LOCALHOST, self.addr.port())),
        }
    }

    #[must_use]
    pub const fn socket_addr(&self) -> SocketAddr {
        self.addr
    }
}
