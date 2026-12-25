//! The domain that an instance administrator sets, from the first check to its end.
use std::net::SocketAddr;
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout};

use super::{Guest, connect};
use crate::address::{check, follow, learn, remove, set};
use crate::config::ServerConfig;
use crate::origin::Origins;
use crate::platform::{Database, Failure};
use crate::router::router;
use crate::versions::Versions;

const IP: &str = "203.0.113.24";
const DOMAIN: &str = "crm.example.com";

/// A server at the address that its operator set, if any.
async fn serve(db: &Database, address: Option<&str>) -> (Origins, SocketAddr) {
    let set = |key: &str| {
        let address = address.filter(|_| key == "SNOWBLOCKS_PUBLIC_ORIGIN")?;
        Some(format!("https://{address}"))
    };
    let config = ServerConfig::from_vars(set).unwrap();
    let origins = Origins::new(config.public_origin.clone(), None);
    learn(db.pool().unwrap(), &origins).await.unwrap();
    tokio::spawn(follow(db.clone(), origins.clone()));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let versions = Versions::new(&config);
    let router = router(&config, origins.clone(), versions, db.clone());
    tokio::spawn(async move { axum::serve(listener, router).await });
    (origins, addr)
}

fn read<T: DeserializeOwned>(body: Value) -> T {
    serde_json::from_value(body).unwrap()
}

/// What answers at this name.
async fn get(addr: SocketAddr, host: &str, path: &str) -> (u16, String) {
    let mut stream = TcpStream::connect(addr).await.unwrap();
    let request = format!(
        "GET {path} HTTP/1.1\r\nHost: {host}\r\nOrigin: https://{IP}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    (answer[9..12].parse().unwrap(), answer)
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_domain_counts_once_it_led_here_and_until_it_is_removed() {
    let db = connect().await;
    let (origins, addr) = serve(&db, Some(IP)).await;
    let (other, _) = serve(&db, Some(IP)).await;
    let (admin, guest) = (Guest::arrive(&db).await, Guest::arrive(&db).await);
    sqlx::query!(
        "UPDATE accounts SET instance_admin = true WHERE id = $1",
        admin.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    let asks = |who: &Guest, more: &[(&str, &str)]| {
        let actor = json!({ "instance_id": db.id(), "account_id": who.account.to_string() });
        let mut body = json!({ "actor": actor });
        for (name, value) in more {
            body[name] = (*value).into();
        }
        body
    };
    let checked = async |who: &Guest, domain: &str| {
        let body = read(asks(who, &[("domain", domain)]));
        check(&db, &origins, &body, &who.token).await
    };
    let saved = async |who: &Guest, proof: &str| {
        let body = read(asks(who, &[("domain", DOMAIN), ("proof", proof)]));
        set(&db, &origins, &body, &who.token).await
    };
    let proof = async |host: &str| get(addr, host, "/api/address/proof").await;

    // Nothing answers at a name that nobody chose.
    assert_eq!(proof(DOMAIN).await.0, 421);
    assert_eq!(checked(&guest, DOMAIN).await, Err(Failure::Forbidden));
    for wrong in [
        "",
        "crm",
        IP,
        "Crm.example.com",
        "crm.example.com:8443",
        "crm.example.com/x",
    ] {
        assert_eq!(
            checked(&admin, wrong).await,
            Err(Failure::InvalidDomain),
            "{wrong}"
        );
    }
    assert!(!origins.takes(DOMAIN));

    // While it is checked it says the proof, to a page at another address too, and nothing else.
    checked(&admin, DOMAIN).await.unwrap();
    assert!(origins.takes(DOMAIN));
    let (status, answer) = proof(DOMAIN).await;
    assert_eq!(status, 200, "{answer}");
    assert!(
        answer.contains("access-control-allow-origin: *"),
        "{answer}"
    );
    let said: Value = serde_json::from_str(answer.split_once("\r\n\r\n").unwrap().1).unwrap();
    let said = said["proof"].as_str().unwrap();
    assert_eq!(get(addr, DOMAIN, "/api/readiness").await.0, 421);
    assert_eq!(proof(IP).await.0, 404);
    // Asking again keeps it, so that an answer on its way still counts.
    checked(&admin, DOMAIN).await.unwrap();

    assert_eq!(saved(&guest, said).await, Err(Failure::Forbidden));
    assert_eq!(saved(&admin, "guessed").await, Err(Failure::DomainUnproven));
    assert_eq!(get(addr, DOMAIN, "/api/readiness").await.0, 421);
    saved(&admin, said).await.unwrap();
    for host in [DOMAIN, IP] {
        assert_eq!(get(addr, host, "/api/readiness").await.0, 200, "{host}");
    }
    // PostgreSQL tells whoever did not save it, long before they look again by themselves.
    let heard = async |expected: bool| {
        let changed = async {
            while other.takes(DOMAIN) != expected {
                sleep(Duration::from_millis(5)).await;
            }
        };
        timeout(Duration::from_secs(4), changed).await.unwrap();
    };
    heard(true).await;

    // It is for an instance at an IP address. A copy of the database on a machine without one, or
    // an operator who chose a name since, does not hand out links to it.
    for address in [None, Some("blocks.example.com")] {
        let (origins, addr) = serve(&db, address).await;
        assert!(origins.domain().is_none(), "{address:?}");
        assert_eq!(get(addr, DOMAIN, "/api/readiness").await.0, 421);
        let body = read(asks(&admin, &[("domain", DOMAIN)]));
        let refused = check(&db, &origins, &body, &admin.token).await;
        assert_eq!(refused, Err(Failure::DomainNeedsIp), "{address:?}");
    }

    let removed = async |who: &Guest, domain: &str| {
        let body = read(asks(who, &[("domain", domain)]));
        remove(&db, &origins, &body, &who.token).await
    };
    assert_eq!(removed(&guest, DOMAIN).await, Err(Failure::Forbidden));
    // Someone else chose this one after the administrator last looked.
    let other_name = removed(&admin, "old.example.com").await;
    assert_eq!(other_name, Err(Failure::DomainChanged));
    assert_eq!(get(addr, DOMAIN, "/api/readiness").await.0, 200);
    removed(&admin, DOMAIN).await.unwrap();
    // The first answer may have got lost.
    removed(&admin, DOMAIN).await.unwrap();
    assert_eq!(get(addr, DOMAIN, "/api/readiness").await.0, 421);
    assert_eq!(get(addr, IP, "/api/readiness").await.0, 200);
    // Nor may a proxy get a certificate for it, although it was checked a moment ago.
    assert!(!origins.takes(DOMAIN));
    heard(false).await;
}
