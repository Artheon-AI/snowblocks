//! Asks whether Snowblocks answers, here and as others see it, and where this machine is.
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::time::Duration;

use native_tls::TlsConnector;
use reqwest::{Client, ClientBuilder};
use serde::Deserialize;

use crate::Problem;

/// Who is asked for the public address of a machine that does not know it. Say so before.
pub const ADDRESS_SERVICE: &str = "checkip.amazonaws.com";
const PATIENCE: Duration = Duration::from_secs(10);
/// More than an answer about readiness takes.
const LONGEST: u64 = 64 * 1024;

/// What the instance says about itself.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct Readiness {
    pub(crate) status: String,
    pub(crate) files: Option<String>,
    /// How it is behind a door that an update keeps closed.
    database: Option<String>,
}

impl Readiness {
    /// Whether somebody has an account. None if it cannot tell.
    pub(crate) fn has_account(&self) -> Option<bool> {
        match self.status.as_str() {
            "setup_required" => Some(false),
            "claimed" | "session_ended" => Some(true),
            _ => None,
        }
    }

    /// Whether an update keeps everybody out.
    pub(crate) fn is_updating(&self) -> bool {
        self.status == "updating"
    }

    /// Whether it waits for its database, or is changing it.
    pub(crate) fn is_starting(&self) -> bool {
        self.how() == "starting"
    }

    pub(crate) fn needs_attention(&self) -> bool {
        self.how() == "needs_attention"
    }

    fn how(&self) -> &str {
        match &self.database {
            Some(how) if self.is_updating() => how,
            _ => &self.status,
        }
    }
}

/// Nothing if nobody answers there, or somebody else does.
pub(crate) async fn readiness(address: &str) -> Option<Readiness> {
    ask(Client::builder(), address).await
}

/// The same at an address whose name this machine may not know. `ip` is what the name stands for.
pub(crate) async fn readiness_at(address: &str, ip: Option<IpAddr>) -> Option<Readiness> {
    let http = Client::builder();
    let name = address.trim_start_matches("https://");
    let name = name.split_once(':').map_or(name, |(name, _)| name);
    let http = match ip {
        // The port is the one in the address.
        Some(ip) => http.resolve(name, SocketAddr::new(ip, 0)),
        None => http,
    };
    ask(http, address).await
}

async fn ask(http: ClientBuilder, address: &str) -> Option<Readiness> {
    let http = http.no_proxy().timeout(PATIENCE).build();
    let answer = http.ok()?.get(format!("{address}/api/readiness"));
    let text = answer.send().await.ok()?.text().await.ok()?;
    serde_json::from_str(&text).ok()
}

/// Whether this address answers with a certificate that everybody trusts. It asks the machine
/// itself, because not every network lets one reach its own public address. The certificate is the
/// proof that it can be reached from outside: nobody gets one otherwise.
pub(crate) fn has_certificate(address: Ipv4Addr) -> bool {
    let ask = || {
        let here = SocketAddr::from((Ipv4Addr::LOCALHOST, 443));
        let stream = TcpStream::connect_timeout(&here, PATIENCE).ok()?;
        stream.set_read_timeout(Some(PATIENCE)).ok()?;
        stream.set_write_timeout(Some(PATIENCE)).ok()?;
        let connector = TlsConnector::new().ok()?;
        let mut stream = connector.connect(&address.to_string(), stream).ok()?;
        let request =
            format!("GET /api/readiness HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
        stream.write_all(request.as_bytes()).ok()?;
        let mut answer = String::new();
        // Not every server says goodbye. What came by then counts.
        let _ = stream.take(LONGEST).read_to_string(&mut answer);
        let (_, body) = answer.split_once("\r\n\r\n")?;
        let answer: Readiness = serde_json::from_str(body).ok()?;
        Some(!answer.is_starting() && !answer.needs_attention())
    };
    ask().unwrap_or(false)
}

/// The address that this machine uses for others, if it is a public one. Sends nothing.
pub fn own_address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    // Nobody is there. The system only says which of its addresses it would come from.
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(address) if is_public(address) => Some(address),
        _ => None,
    }
}

/// Ask somebody outside from which address this machine comes. Tell the person before.
///
/// # Errors
/// Says that nobody knows it.
pub async fn ask_for_address() -> Result<Ipv4Addr, Problem> {
    let ask = async {
        let http = Client::builder()
            // Over IPv4, because that is the address in question.
            .local_address(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
            .timeout(PATIENCE)
            .build();
        let answer = http.ok()?.get(format!("https://{ADDRESS_SERVICE}"));
        let answer = answer.send().await.ok()?.error_for_status().ok()?;
        let address = answer.text().await.ok()?.trim().parse().ok()?;
        is_public(address).then_some(address)
    };
    ask.await.ok_or_else(|| {
        Problem::new(
            "no_public_address",
            format!("{ADDRESS_SERVICE} did not say which public address this server has."),
            "Name it with --ip. Your provider shows it beside the server. If this server has none, \
             use --connect tailscale, --connect local, or a proxy of your own with --proxy.",
        )
    })
}

/// Whether others can reach this address over the internet.
pub fn is_public(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    !(address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_multicast()
        || a == 0
        || a >= 240
        // Of a provider that shares one address between its customers, and of Tailscale.
        || (a == 100 && (64..128).contains(&b))
        || (a, b, c) == (192, 0, 0)
        || (a == 198 && (18..20).contains(&b)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_snowblocks_that_works_knows_whether_it_has_an_account() {
        let says = |status: &str| {
            let database = None;
            let status = status.to_owned();
            Readiness {
                status,
                database,
                files: None,
            }
            .has_account()
        };
        assert_eq!(says("setup_required"), Some(false));
        assert_eq!(says("claimed"), Some(true));
        for unknown in [
            "starting",
            "needs_attention",
            "updating",
            "of a later version",
        ] {
            assert_eq!(says(unknown), None, "{unknown}");
        }
    }

    #[test]
    fn an_address_that_others_cannot_reach_is_none() {
        for address in ["203.0.113.24", "8.8.8.8", "100.63.0.1", "172.32.0.1"] {
            assert!(is_public(address.parse().unwrap()), "{address}");
        }
        for address in [
            "10.0.0.5",
            "172.17.0.2",
            "192.168.1.4",
            "100.64.0.1",
            "100.127.1.1",
            "127.0.0.1",
            "169.254.1.1",
            "0.0.0.0",
            "224.0.0.1",
            "255.255.255.255",
        ] {
            assert!(!is_public(address.parse().unwrap()), "{address}");
        }
    }
}
