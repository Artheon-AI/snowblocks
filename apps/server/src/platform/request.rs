//! What every handler reads from a request.
use http::{HeaderMap, header};
use snowblocks_local::levels::OLDEST_CLIENT;

use super::failure::Failure;

/// `instance` is the ID of the installation, here and below.
pub(crate) fn session_name(instance: &str) -> String {
    format!("__Host-snowblocks-{instance}")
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
    let name = session_name(instance);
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
