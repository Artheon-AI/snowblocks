use crate::address::Address;
pub use snowblocks_local::ConfigError as DesktopConfigError;
use snowblocks_local::{env, is_local_authority, server_addr};
use tauri::Url;

use crate::machine::Place;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopConfig {
    api_base_url: String,
    explicit: bool,
    profile: Option<String>,
    browser: Option<String>,
    hidden: bool,
    own_server: Option<Place>,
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
        let profile = get_var("SNOWBLOCKS_DESKTOP_PROFILE");
        if profile.as_ref().is_some_and(|name| {
            !(1..=32).contains(&name.len())
                || !name
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        }) {
            return Err(DesktopConfigError::InvalidProfile);
        }
        // Keeps synthetic sign-ins out of the browser a person normally uses.
        let browser = get_var("SNOWBLOCKS_DESKTOP_BROWSER").filter(|_| profile.is_some());
        // A test on somebody's Mac needs the whole app, but not its window in front of their work.
        let hidden = profile.is_some() && get_var("SNOWBLOCKS_DESKTOP_HIDDEN").is_some();
        // Nor does a test ever touch the server of a person. Without a place it has none.
        let own_server = if profile.is_some() {
            let name = get_var("SNOWBLOCKS_OWN_SERVER");
            let home = get_var("SNOWBLOCKS_DESKTOP_HOME");
            name.zip(home).map(|(name, home)| Place::apart(name, home))
        } else {
            Place::usual()
        };
        let explicit = ["SNOWBLOCKS_HOST", "SNOWBLOCKS_PORT", "SNOWBLOCKS_API_URL"]
            .iter()
            .any(|key| get_var(key).is_some());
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
        if parsed.host_str() == Some("[::1]") {
            return Err(DesktopConfigError::DesktopIpv6);
        }
        let origin = parsed.origin().ascii_serialization();
        let trimmed_path = parsed.path().trim_end_matches('/');

        Ok(Self {
            api_base_url: format!("{origin}{trimmed_path}"),
            explicit,
            profile,
            browser,
            hidden,
            own_server,
        })
    }

    #[must_use]
    pub fn api_base_url(&self) -> &str {
        &self.api_base_url
    }

    /// The operator's target for this launch. Without one, the app uses the
    /// instance the person chose earlier or asks for one.
    #[must_use]
    pub fn preset(&self) -> Option<Address> {
        self.explicit.then(|| Address::loopback(&self.api_base_url))
    }

    /// Separates preferences, webview storage and credentials of a test run
    /// from the ones this person normally uses.
    #[must_use]
    pub fn identifier(&self, base: &str) -> String {
        self.profile
            .as_ref()
            .map_or_else(|| base.to_owned(), |name| format!("{base}.{name}"))
    }

    /// Opens a page in the system browser, or in the program a test profile names.
    ///
    /// # Errors
    ///
    /// Returns an error if the browser cannot start or reports that it failed.
    pub fn open_page(&self, url: &str) -> std::io::Result<()> {
        match &self.browser {
            Some(program) => {
                let status = std::process::Command::new(program).arg(url).status()?;
                if status.success() {
                    Ok(())
                } else {
                    Err(std::io::Error::other("the browser reported a failure"))
                }
            }
            None => open::that_detached(url),
        }
    }

    /// Where the app sets up a server on this machine, for its person or for a test.
    #[must_use]
    pub fn own_server(&self) -> Option<Place> {
        self.own_server.clone()
    }

    /// A test only looks for versions where it says so, and never where ours are.
    pub(crate) fn may_ask_for_updates(&self) -> bool {
        !self.has_profile() || env("SNOWBLOCKS_RELEASES").is_some()
    }

    /// Whether a test asked for an app without a window on screen. A person's app always shows its own.
    #[must_use]
    pub const fn is_hidden(&self) -> bool {
        self.hidden
    }

    pub(crate) const fn has_profile(&self) -> bool {
        self.profile.is_some()
    }

    /// Tells the shared web client that it runs in the desktop app. Exposes no
    /// environment variables, addresses or secrets.
    #[must_use]
    pub fn init_script() -> String {
        format!(
            "Object.defineProperty(globalThis, \"__SNOWBLOCKS_DESKTOP__\", {{ value: \"{}\", writable: false, configurable: false }});",
            std::env::consts::OS
        )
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

/// Decides every link the webview wants to follow, and returns whether it stays
/// in the app. `WebKit` asks this before it reports a new window, so links to
/// other sites must reach the system browser from here too.
pub fn follow(url: &Url, open: impl FnOnce(&str) -> std::io::Result<()>) -> bool {
    if is_allowed_webview_navigation(url) {
        return true;
    }
    if !leaves(url) || open(url.as_str()).is_err() {
        tracing::warn!("Blocked a link that cannot open outside of the app");
    }
    false
}

/// Whether somebody can follow this link out of the app: to a web page, or to an email address or a
/// phone number, which the system gives to the app that writes or calls.
#[must_use]
pub fn leaves(url: &Url) -> bool {
    is_external_page(url) || matches!(url.scheme(), "mailto" | "tel")
}

/// A link that opens a new window goes to the system browser. Only web pages
/// qualify, never files, scripts, other apps or the app's own origin.
#[must_use]
pub fn is_external_page(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(|host| host != "tauri.localhost")
}
