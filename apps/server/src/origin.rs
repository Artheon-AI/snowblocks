//! Where browsers reach this instance. Loopback always works. An operator can
//! add one HTTPS origin served by their own proxy, which must keep the Host
//! header. If that is an IP address, an instance administrator can add a domain
//! beside it, see `address.rs`.
//! Forwarded headers never extend this. `docs/adr/0007-addresses.md` says why.
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::time::{Duration, Instant};

use axum::extract::{Request, State};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use http::{HeaderMap, StatusCode, header};
use snowblocks_local::{ConfigError, is_local_authority, port};

use crate::platform::set_plain;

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
        let canonical_port = number.is_none_or(|raw| {
            !raw.starts_with('0') && port("port", raw).is_ok_and(|value| value != 443)
        });
        // Rust reads only the one way in which a browser writes it. It has no port, because
        // nobody gets a certificate for it without 80 or 443.
        let ip = authority
            .parse::<Ipv4Addr>()
            .is_ok_and(|ip| !ip.is_loopback() && !ip.is_unspecified());
        if !(ip || canonical_port && is_name(host)) {
            return Err(invalid);
        }
        Ok(Self(raw.to_owned()))
    }

    fn is_ip(&self) -> bool {
        self.authority().parse::<Ipv4Addr>().is_ok()
    }

    /// The address of a domain, if the text is one and nothing more.
    pub(crate) fn of_domain(domain: &str) -> Option<Self> {
        (domain.contains('.') && is_name(domain)).then(|| Self(format!("https://{domain}")))
    }

    pub(crate) fn authority(&self) -> &str {
        self.0.trim_start_matches("https://")
    }
}

/// Whether a browser writes this name of a host in the same way.
fn is_name(host: &str) -> bool {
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

/// How long an administrator can take to prove a domain after asking.
const CHECKING: Duration = Duration::from_secs(600);

/// A domain that an administrator wants to use. Whoever reads the proof at that domain has
/// reached this very server, because it is said nowhere else.
struct Check {
    domain: String,
    proof: String,
    until: Instant,
}

/// The addresses of this instance. Every copy is about the same ones.
#[derive(Clone)]
pub(crate) struct Origins(Arc<Known>);

struct Known {
    /// What the operator set.
    public: Option<PublicOrigin>,
    /// The separate web client on loopback, unless this server includes it.
    web: Option<String>,
    /// The domain in the database, as far as this server has heard.
    domain: RwLock<Option<PublicOrigin>>,
    checks: Mutex<Vec<Check>>,
}

/// The configured origin a request arrived at.
#[derive(Clone)]
pub(crate) struct Site {
    origin: String,
    /// Where people open the web client for this address.
    pub(crate) web: String,
    /// Where other people do: the domain, or else what the operator set, also for a manager who
    /// uses this machine's own.
    pub(crate) shared: String,
}

impl Site {
    /// Whether this instance is open to others, wherever the request came from.
    pub(crate) fn has_public_address(&self) -> bool {
        self.shared.starts_with("https://")
    }

    pub(crate) fn is_this_machine(&self) -> bool {
        self.origin.starts_with("http://")
    }
}

/// Where a request is for. Nothing if that is not clear.
fn host(headers: &HeaderMap) -> Option<&str> {
    let mut hosts = headers.get_all(header::HOST).iter();
    let host = hosts.next()?.to_str().ok()?;
    hosts.next().is_none().then_some(host)
}

impl Origins {
    pub(crate) fn new(public: Option<PublicOrigin>, web: Option<String>) -> Self {
        Self(Arc::new(Known {
            public,
            web,
            domain: RwLock::default(),
            checks: Mutex::default(),
        }))
    }

    /// The address that the operator set, as a browser shows it.
    pub(crate) fn public(&self) -> Option<&str> {
        self.0.public.as_ref().map(|public| &*public.0)
    }

    pub(crate) fn domain(&self) -> Option<PublicOrigin> {
        let domain = self.0.domain.read();
        domain.unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Whether an administrator can add a domain. A name, or an instance that only its machine
    /// opens, is what the operator decided.
    pub(crate) fn can_have_domain(&self) -> bool {
        self.0.public.as_ref().is_some_and(PublicOrigin::is_ip)
    }

    /// One that came with a copy of the database does not count where there can be none.
    pub(crate) fn set_domain(&self, domain: Option<PublicOrigin>) {
        let known = self.0.domain.write();
        *known.unwrap_or_else(PoisonError::into_inner) = domain.filter(|_| self.can_have_domain());
    }

    /// Say the proof at this domain from now on, or for longer.
    pub(crate) fn check(&self, domain: &str, proof: String) {
        let until = Instant::now() + CHECKING;
        self.checks(|checks| {
            if let Some(check) = checks.iter_mut().find(|check| check.domain == domain) {
                check.until = until;
            } else {
                checks.push(Check {
                    domain: domain.to_owned(),
                    proof,
                    until,
                });
            }
        });
    }

    /// No name is checked any more. Whoever still tries one asks again.
    pub(crate) fn end_checks(&self) {
        self.checks(Vec::clear);
    }

    /// What proves this domain, while it is checked.
    pub(crate) fn proof(&self, domain: &str) -> Option<String> {
        self.checks(|checks| {
            let mut all = checks.iter();
            let check = all.find(|check| check.domain == domain)?;
            Some(check.proof.clone())
        })
    }

    /// The same for whoever sent this request to that domain.
    pub(crate) fn proof_at(&self, headers: &HeaderMap) -> Option<String> {
        self.proof(host(headers)?)
    }

    fn checks<T>(&self, work: impl FnOnce(&mut Vec<Check>) -> T) -> T {
        let checks = self.0.checks.lock();
        let mut checks = checks.unwrap_or_else(PoisonError::into_inner);
        checks.retain(|check| check.until > Instant::now());
        work(&mut checks)
    }

    /// Whether a proxy may get a certificate for this name.
    pub(crate) fn takes(&self, name: &str) -> bool {
        self.at(name).is_some() || self.proof(name).is_some()
    }

    /// The public address with this host.
    fn at(&self, host: &str) -> Option<PublicOrigin> {
        let mut all = self.domain().into_iter().chain(self.0.public.clone());
        all.find(|public| public.authority() == host)
    }

    fn site(&self, headers: &HeaderMap) -> Option<Site> {
        let host = host(headers)?;
        let shared = self.domain().or_else(|| self.0.public.clone());
        if let Some(PublicOrigin(origin)) = self.at(host) {
            return Some(Site {
                web: origin.clone(),
                shared: shared.map_or_else(|| origin.clone(), |shared| shared.0),
                origin,
            });
        }
        is_local_authority("http", host).then(|| {
            let origin = format!("http://{host}");
            let web = self.0.web.clone().unwrap_or_else(|| origin.clone());
            Site {
                shared: shared.map_or_else(|| web.clone(), |shared| shared.0),
                origin,
                web,
            }
        })
    }
}

/// Where a domain under check is proven. The rest of the API does not answer there.
pub(crate) const PROOF: &str = "/api/address/proof";

/// Answers only at an address of this instance, so another name that resolves here
/// cannot act as this instance.
pub(crate) async fn known_host(
    State(origins): State<Origins>,
    mut request: Request,
    next: Next,
) -> Response {
    let site = origins.site(request.headers());
    let is_plain = site.as_ref().is_some_and(Site::is_this_machine);
    set_plain(request.headers_mut(), is_plain);
    if let Some(site) = site {
        request.extensions_mut().insert(site);
    } else if request.uri().path() != PROOF || origins.proof_at(request.headers()).is_none() {
        return (
            StatusCode::MISDIRECTED_REQUEST,
            [(header::CACHE_CONTROL, "no-store")],
            "Snowblocks isn't set up for this address, or it is still starting. Ask the person who runs it for the right one.\n",
        )
            .into_response();
    }
    request.extensions_mut().insert(origins);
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

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::routing::get;
    use axum::{Router, middleware};
    use tower::ServiceExt as _;

    use super::*;
    use crate::platform::session_cookie;

    /// The cookie that a session gets at this address, whatever the browser says about it.
    async fn cookie(public: Option<&str>, host: &str) -> String {
        let public = public.map(|public| PublicOrigin::parse(public).unwrap());
        let sets = |headers: HeaderMap| async move { session_cookie("one", &headers, "own", 60) };
        let guard = middleware::from_fn_with_state(Origins::new(public, None), known_host);
        let router = Router::new().route("/", get(sets)).layer(guard);
        let request = Request::get("/")
            .header(header::HOST, host)
            .header("x-snowblocks-plain", "1");
        let answer = router.oneshot(request.body(Body::empty()).unwrap());
        let body = answer.await.unwrap().into_body();
        let body = axum::body::to_bytes(body, 1000).await.unwrap();
        String::from_utf8(body.to_vec()).unwrap()
    }

    #[tokio::test]
    async fn a_cookie_is_as_safe_as_the_address_it_is_for() {
        let safe =
            "__Host-snowblocks-one=own; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=60";
        let plain = "snowblocks-one=own; Path=/; HttpOnly; SameSite=Strict; Max-Age=60";
        // Somebody can have a proxy with a certificate on their own machine.
        let own = Some("https://localhost:8443");
        assert_eq!(cookie(own, "localhost:8443").await, safe);
        assert_eq!(cookie(own, "localhost:3001").await, plain);
        assert_eq!(cookie(None, "127.0.0.1:3001").await, plain);
        let public = Some("https://crm.example.com");
        assert_eq!(cookie(public, "crm.example.com").await, safe);
    }
}
