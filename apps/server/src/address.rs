//! Where people open this instance, and the domain that an instance administrator sets.
//!
//! The server connects to nothing to check a domain. It draws a secret and says it only at that
//! domain, and the administrator's browser or terminal fetches it there. So whoever brings it
//! back came through the record, the proxy and the certificate that everyone else will use.
use std::net::Ipv4Addr;

use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, Uri, header};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use crate::accounts::{AccountTurn, person};
use crate::origin::{Origins, PublicOrigin, Site};
use crate::platform::{AccountContext, Database, Failure, request, secret, session_token};

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(get_address))
        .routes(routes!(check_domain))
        .routes(routes!(set_domain))
        .routes(routes!(remove_domain))
}

/// A page at another address asks the first one, and a proxy the second.
pub(crate) fn open_routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(prove_domain))
        .routes(routes!(allow_certificate))
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Addresses {
    /// What the operator set, such as `https://203.0.113.24`. None if only the machine that runs
    /// the instance can open it.
    address: Option<String>,
    /// The domain that an instance administrator set, such as `crm.example.com`. New links lead
    /// there. Only an instance at an IP address has one.
    domain: Option<String>,
    reach: Reach,
}

/// From where the instance can be reached, as far as its own address tells. A domain that someone
/// added leads to the same machine, so it changes nothing about this.
#[derive(Serialize, ToSchema, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Reach {
    /// Only from the machine that runs it.
    Machine,
    /// Only from its own network, such as an office or a tailnet.
    Network,
    /// From everywhere, also for a chat that runs in the cloud.
    Internet,
}

/// What stands at the end of a name that no public server for names knows.
const PRIVATE: [&str; 6] = [
    // Tailscale. Funnel opens such a name to everyone, and nothing here can tell.
    ".ts.net",
    ".local",
    ".internal",
    ".home.arpa",
    ".lan",
    ".home",
];

impl Reach {
    fn of(origins: &Origins) -> Self {
        let Some(address) = origins.public() else {
            return Self::Machine;
        };
        let authority = address.trim_start_matches("https://");
        let host = authority.split(':').next().unwrap_or_default();
        let private = match host.parse::<Ipv4Addr>() {
            // The last part is 100.64.0.0/10, which networks such as Tailscale use inside.
            Ok(ip) => {
                let [first, second, ..] = ip.octets();
                ip.is_private() || ip.is_link_local() || first == 100 && second & 0xc0 == 64
            }
            Err(_) => !host.contains('.') || PRIVATE.iter().any(|end| host.ends_with(end)),
        };
        if private {
            Self::Network
        } else {
            Self::Internet
        }
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CheckDomain {
    actor: AccountContext,
    /// In lower case and with nothing before or behind it.
    domain: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetDomain {
    actor: AccountContext,
    domain: String,
    /// What `proveDomain` said at that domain.
    proof: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveDomain {
    actor: AccountContext,
    /// The one that the administrator saw. Another one stays.
    domain: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct DomainProof {
    proof: String,
}

/// Read the domain, before the first request and whenever there may be another one.
pub(crate) async fn learn(db: &PgPool, origins: &Origins) -> Result<(), Failure> {
    let domain = sqlx::query_scalar!("SELECT domain FROM installation")
        .fetch_one(db)
        .await?;
    origins.set_domain(domain.as_deref().and_then(PublicOrigin::of_domain));
    Ok(())
}

/// Hear of every change of the domain, until the server stops.
pub(crate) async fn follow(db: Database, origins: Origins) {
    let id = db.id().unwrap_or_default();
    let following = async {
        loop {
            let mut waiting = db.live.wait();
            // While the database does not answer, the one from before still counts.
            if let Ok(pool) = db.pool() {
                let _ = learn(pool, &origins).await;
            }
            waiting.hint([id, id]).await;
        }
    };
    tokio::select! {
        () = following => {}
        () = db.live.stopped() => {}
    }
}

pub(crate) async fn check(
    db: &Database,
    origins: &Origins,
    input: &CheckDomain,
    token: &str,
) -> Result<(), Failure> {
    if !person(db, &input.actor, token).await?.instance_admin {
        return Err(Failure::Forbidden);
    }
    if !origins.can_have_domain() {
        return Err(Failure::DomainNeedsIp);
    }
    PublicOrigin::of_domain(&input.domain).ok_or(Failure::InvalidDomain)?;
    origins.check(&input.domain, secret().map_err(|_| Failure::Unavailable)?);
    Ok(())
}

/// The right to change the domain, which only an instance administrator has.
async fn turn(db: &Database, actor: &AccountContext, token: &str) -> Result<AccountTurn, Failure> {
    let (turn, person) = AccountTurn::take(db, actor, token).await?;
    person
        .instance_admin
        .then_some(turn)
        .ok_or(Failure::Forbidden)
}

pub(crate) async fn set(
    db: &Database,
    origins: &Origins,
    input: &SetDomain,
    token: &str,
) -> Result<(), Failure> {
    let mut turn = turn(db, &input.actor, token).await?;
    if origins.proof(&input.domain).as_ref() != Some(&input.proof) {
        return Err(Failure::DomainUnproven);
    }
    sqlx::query!("UPDATE installation SET domain = $1", input.domain)
        .execute(turn.db())
        .await?;
    turn.commit().await?;
    // Before the answer, because the person goes there next.
    origins.set_domain(PublicOrigin::of_domain(&input.domain));
    origins.end_checks();
    Ok(())
}

pub(crate) async fn remove(
    db: &Database,
    origins: &Origins,
    input: &RemoveDomain,
    token: &str,
) -> Result<(), Failure> {
    let mut turn = turn(db, &input.actor, token).await?;
    let removed = sqlx::query!(
        "UPDATE installation SET domain = NULL WHERE domain = $1 OR domain IS NULL",
        input.domain,
    )
    .execute(turn.db())
    .await?;
    if removed.rows_affected() == 0 {
        return Err(Failure::DomainChanged);
    }
    turn.commit().await?;
    origins.set_domain(None);
    origins.end_checks();
    Ok(())
}

/// Shows where people can open this instance.
#[utoipa::path(
    post,
    path = "/api/address",
    operation_id = "getAddress",
    tag = "address",
    request_body = AccountContext,
    responses(
        (status = 200, body = Addresses),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn get_address(
    State(database): State<Database>,
    Extension(origins): Extension<Origins>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        person(&database, &input, token).await?;
        Ok::<_, Failure>(Json(Addresses {
            address: origins.public().map(ToOwned::to_owned),
            domain: origins.domain().map(|domain| domain.authority().to_owned()),
            reach: Reach::of(&origins),
        }))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Lets an instance administrator check a domain, where this instance says a proof for 10 minutes.
#[utoipa::path(
    post,
    path = "/api/address/check",
    operation_id = "checkDomain",
    tag = "address",
    request_body = CheckDomain,
    responses(
        (status = 204, description = "Fetch `proveDomain` at the domain now."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "The operator set no IP address, so there can be no domain beside it.", body = Failure),
        (status = 422, description = "This is no domain.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn check_domain(
    State(database): State<Database>,
    Extension(origins): Extension<Origins>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        check(&database, &origins, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Uses a proven domain beside the address of the server, in place of an earlier domain.
#[utoipa::path(
    post,
    path = "/api/address/domain",
    operation_id = "setDomain",
    tag = "address",
    request_body = SetDomain,
    responses(
        (status = 204, description = "The instance answers at the domain, and new links lead there."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "The proof is not the one that this instance says there. Check the domain again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn set_domain(
    State(database): State<Database>,
    Extension(origins): Extension<Origins>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        set(&database, &origins, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Stops using the domain, for an instance administrator. The address of the server still works.
#[utoipa::path(
    post,
    path = "/api/address/domain/remove",
    operation_id = "removeDomain",
    tag = "address",
    request_body = RemoveDomain,
    responses(
        (status = 204, description = "There is no domain."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "The instance has another domain by now, which stays.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn remove_domain(
    State(database): State<Database>,
    Extension(origins): Extension<Origins>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        remove(&database, &origins, &input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Proves that a domain under check leads to this very instance. It answers only there.
#[utoipa::path(
    get,
    path = "/api/address/proof",
    operation_id = "proveDomain",
    tag = "address",
    responses(
        (status = 200, body = DomainProof),
        (status = 404, description = "Nobody checks the domain that this was sent to.")
    )
)]
async fn prove_domain(
    Extension(origins): Extension<Origins>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let proof = origins.proof_at(&headers).ok_or(StatusCode::NOT_FOUND);
    // The page that checks is at the address that people use until then. The proof is of use only
    // to an instance administrator who is signed in.
    let open = (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    let uncached = (header::CACHE_CONTROL, "no-store");
    (
        [open, uncached],
        proof.map(|proof| Json(DomainProof { proof })),
    )
}

/// Tells the proxy on this machine whether it may get a certificate for a name.
#[utoipa::path(
    get,
    path = "/api/address/certificate",
    operation_id = "allowCertificate",
    tag = "address",
    params(("domain" = String, Query, description = "The name or the IP address.")),
    responses(
        (status = 204, description = "It is an address of this instance, or being checked."),
        (status = 404, description = "It is not, or this was not asked on the machine itself.")
    )
)]
async fn allow_certificate(
    Extension(origins): Extension<Origins>,
    site: Option<Extension<Site>>,
    headers: HeaderMap,
    uri: Uri,
) -> StatusCode {
    // A proxy adds this to whatever it passes on for someone else, who can name any host.
    let direct = !headers.contains_key("x-forwarded-for");
    let asked_here = direct && site.is_some_and(|site| site.is_this_machine());
    let query = uri.query().unwrap_or_default().as_bytes();
    let mut query = url::form_urlencoded::parse(query);
    let name = query.find(|(name, _)| name == "domain");
    if asked_here && name.is_some_and(|(_, name)| origins.takes(&name)) {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_says_from_where_it_can_be_reached() {
        let reach = |public: Option<&str>| {
            let public = public.map(|host| PublicOrigin::parse(&format!("https://{host}")));
            Reach::of(&Origins::new(public.map(Result::unwrap), None))
        };
        assert_eq!(reach(None), Reach::Machine);
        for inside in [
            "aspen.tail1a2b.ts.net",
            "aspen.tail1a2b.ts.net:8443",
            "100.64.0.1",
            "100.127.255.254",
            "192.168.1.20",
            "10.0.0.5",
            "172.31.0.9",
            "169.254.3.4",
            "aspen",
            "aspen.local",
            "crm.corp.internal",
        ] {
            assert_eq!(reach(Some(inside)), Reach::Network, "{inside}");
        }
        for outside in [
            "203.0.113.24",
            "100.63.0.1",
            "100.128.0.1",
            "172.32.0.1",
            "crm.example.com",
            "ts.net.example.com",
            "local.example.com:8443",
        ] {
            assert_eq!(reach(Some(outside)), Reach::Internet, "{outside}");
        }
    }

    #[test]
    fn a_domain_does_not_open_a_private_network() {
        let public = PublicOrigin::parse("https://192.168.1.20").unwrap();
        let origins = Origins::new(Some(public), None);
        origins.set_domain(PublicOrigin::of_domain("crm.example.com"));
        assert!(origins.domain().is_some());
        assert_eq!(Reach::of(&origins), Reach::Network);
    }
}
