//! What every handler reads from a request.
use http::{HeaderMap, header};
use snowblocks_local::is_local_authority;
use snowblocks_local::levels::OLDEST_CLIENT;

use super::failure::Failure;

/// Whether a browser has this page from the machine itself, without a certificate. Another address
/// never says so, because `known_host` refuses a name that is not ours.
fn is_plain(headers: &HeaderMap) -> bool {
    let host = headers.get(header::HOST);
    host.and_then(|host| host.to_str().ok())
        .is_some_and(|host| is_local_authority("http", host))
}

/// `instance` is the ID of the installation, here and below.
///
/// The prefix lets nobody but this very host set the cookie, and only over HTTPS. Safari keeps
/// none with it, and an older one none that is `Secure`, on a page that came without a
/// certificate. So on this machine the name has no prefix. At any other address only the name with
/// the prefix counts.
pub(crate) fn session_name(instance: &str, headers: &HeaderMap) -> String {
    let prefix = if is_plain(headers) { "" } else { "__Host-" };
    format!("{prefix}snowblocks-{instance}")
}

/// What lets a browser keep this session, or forget it once `seconds` is zero.
pub(crate) fn session_cookie(
    instance: &str,
    headers: &HeaderMap,
    token: &str,
    seconds: u32,
) -> String {
    let secure = if is_plain(headers) { "" } else { " Secure;" };
    format!(
        "{}={token}; Path=/; HttpOnly;{secure} SameSite=Strict; Max-Age={seconds}",
        session_name(instance, headers)
    )
}

pub(crate) fn session_token<'a>(instance: &str, headers: &'a HeaderMap) -> Option<&'a str> {
    // Browsers send cookies and native clients send a bearer token. Never fall
    // back from a rejected native credential to a cookie.
    if let Some(value) = headers.get(header::AUTHORIZATION) {
        return Some(
            value
                .to_str()
                .ok()
                .and_then(|v| v.strip_prefix("Bearer "))
                .unwrap_or_default(),
        );
    }
    let name = session_name(instance, headers);
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find_map(|(key, value)| (key == name).then_some(value))
}

/// What stands before the access of an agent inside this server. The digest of a session is made
/// with it, so what the agent itself holds is no session anywhere. Only `/mcp` puts it there, and
/// `origin::from_outside` refuses whoever sends it.
const INSIDE: &str = "agent.";

pub(crate) fn inside(access: &str) -> String {
    format!("{INSIDE}{access}")
}

pub(crate) fn is_inside(token: &str) -> bool {
    token.starts_with(INSIDE)
}

/// Refuses a page that a browser loaded from an earlier version of this server, if it would not
/// understand the answer. The first pages said no level. Only a browser says where a page is from,
/// and every other client compares the levels before it asks.
pub(crate) fn readable(headers: &HeaderMap) -> Result<(), Failure> {
    let level = headers
        .get("snowblocks-level")
        .and_then(|level| level.to_str().ok()?.parse::<u32>().ok());
    if headers.contains_key(header::ORIGIN) && level.unwrap_or_default() < OLDEST_CLIENT {
        return Err(Failure::ClientTooOld);
    }
    Ok(())
}

pub(crate) fn json_request(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next() == Some("application/json"))
}

/// Read the body, once the database is ready. `instance` is `Database::id`.
pub(crate) fn request<'a, T: serde::de::DeserializeOwned>(
    instance: Option<&'a str>,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(&'a str, T), Failure> {
    if !json_request(headers) {
        return Err(Failure::InvalidRequest);
    }
    Ok((
        instance.ok_or(Failure::Unavailable)?,
        serde_json::from_slice(body).map_err(|_| Failure::InvalidRequest)?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(host: &str, cookie: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, host.parse().unwrap());
        headers.insert(header::COOKIE, cookie.parse().unwrap());
        headers
    }

    #[test]
    fn a_browser_keeps_a_session_that_only_its_own_address_can_have_set() {
        for host in [
            "crm.example.com",
            "crm.example.com:8443",
            "192.0.2.7",
            "localhost.example.com",
        ] {
            assert_eq!(
                session_cookie("one", &headers(host, ""), "secret", 60),
                "__Host-snowblocks-one=secret; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=60"
            );
            // A page at another name of the same domain could have set the first.
            let both = headers(host, "snowblocks-one=planted; __Host-snowblocks-one=own");
            assert_eq!(session_token("one", &both), Some("own"));
            let planted = headers(host, "snowblocks-one=planted");
            assert_eq!(session_token("one", &planted), None);
        }
    }

    #[test]
    fn on_this_machine_every_browser_keeps_it_without_a_certificate() {
        for host in ["127.0.0.1:3001", "localhost:3001", "[::1]:3001"] {
            assert_eq!(
                session_cookie("one", &headers(host, ""), "", 0),
                "snowblocks-one=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
            );
            let own = headers(host, "snowblocks-two=other; snowblocks-one=own");
            assert_eq!(session_token("one", &own), Some("own"));
        }
    }
}
