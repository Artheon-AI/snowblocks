//! Where browsers reach this instance. Loopback always works. An operator can
//! add one HTTPS origin served by their own proxy, which must keep the Host
//! header. Forwarded headers never extend this.

use axum::extract::{Request, State};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use http::{HeaderMap, StatusCode, header};
use snowblocks_local::{ConfigError, is_local_authority, port};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PublicOrigin(String);

impl PublicOrigin {
    /// Accepts only the exact text a browser sends as `Origin`.
    pub(crate) fn parse(raw: &str) -> Result<Self, ConfigError> {
        let invalid = ConfigError::InvalidPublicOrigin;
        let authority = raw.strip_prefix("https://").ok_or(invalid.clone())?;
        let (host, number) = match authority.split_once(':') {
            Some((host, number)) => (host, Some(number)),
            None => (authority, None),
        };
        let label = |label: &str| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        };
        // Browsers read a numeric last label as an IP address and rewrite it.
        let numeric = host
            .rsplit('.')
            .next()
            .is_some_and(|last| last.starts_with(|c: char| c.is_ascii_digit()));
        let canonical_port = number.is_none_or(|raw| {
            !raw.starts_with('0') && port("port", raw).is_ok_and(|value| value != 443)
        });
        if host.len() > 253 || numeric || !host.split('.').all(label) || !canonical_port {
            return Err(invalid);
        }
        Ok(Self(raw.to_owned()))
    }

    fn authority(&self) -> &str {
        self.0.trim_start_matches("https://")
    }
}

#[derive(Clone)]
pub(crate) struct Origins {
    public: Option<PublicOrigin>,
    /// The separate web client on loopback, unless this server includes it.
    web: Option<String>,
}

/// The configured origin a request arrived at.
#[derive(Clone)]
pub(crate) struct Site {
    origin: String,
    /// Where people open the web client for this address.
    pub(crate) web: String,
    /// Where other people do. The configured address, also for a manager who uses
    /// this computer's own.
    pub(crate) shared: String,
}

impl Site {
    /// Whether the operator opened this instance to others, wherever the request came from.
    pub(crate) fn has_public_address(&self) -> bool {
        self.shared.starts_with("https://")
    }
}

impl Origins {
    pub(crate) fn new(public: Option<PublicOrigin>, web: Option<String>) -> Self {
        Self { public, web }
    }

    fn site(&self, headers: &HeaderMap) -> Option<Site> {
        let mut hosts = headers.get_all(header::HOST).iter();
        let host = hosts.next()?.to_str().ok()?;
        if hosts.next().is_some() {
            return None;
        }
        if let Some(public) = self.public.as_ref().filter(|p| p.authority() == host) {
            return Some(Site {
                origin: public.0.clone(),
                web: public.0.clone(),
                shared: public.0.clone(),
            });
        }
        is_local_authority("http", host).then(|| {
            let origin = format!("http://{host}");
            let web = self.web.clone().unwrap_or_else(|| origin.clone());
            let shared = self.public.as_ref().map_or(&web, |p| &p.0).clone();
            Site {
                origin,
                web,
                shared,
            }
        })
    }
}

/// Answers only at a configured address, so another name that resolves here
/// cannot act as this instance.
pub(crate) async fn known_host(
    State(origins): State<Origins>,
    mut request: Request,
    next: Next,
) -> Response {
    let Some(site) = origins.site(request.headers()) else {
        return (
            StatusCode::MISDIRECTED_REQUEST,
            [(header::CACHE_CONTROL, "no-store")],
            "Snowblocks isn't set up for this address. Ask the person who runs it for the right one.\n",
        )
            .into_response();
    };
    request.extensions_mut().insert(site);
    next.run(request).await
}

/// Refuses requests that a browser sent from any other page.
pub(crate) async fn same_origin(
    refusal: impl IntoResponse,
    request: Request,
    next: Next,
) -> Response {
    let headers = request.headers();
    let trusted = request.extensions().get::<Site>().is_some_and(|site| {
        headers
            .get(header::ORIGIN)
            .is_none_or(|origin| *origin == site.origin)
            && headers
                .get("sec-fetch-site")
                .is_none_or(|from| from == "same-origin")
    });
    if trusted {
        next.run(request).await
    } else {
        ([(header::CACHE_CONTROL, "no-store")], refusal).into_response()
    }
}

/// Guards the routes that issue a credential. They are for a signed-in browser,
/// or for someone without a session, so a native client's own is refused.
pub(crate) async fn no_native_credential(
    refusal: impl IntoResponse,
    request: Request,
    next: Next,
) -> Response {
    if request.headers().contains_key(header::AUTHORIZATION) {
        ([(header::CACHE_CONTROL, "no-store")], refusal).into_response()
    } else {
        next.run(request).await
    }
}
