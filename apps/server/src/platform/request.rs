//! What every handler reads from a request.
use http::{HeaderMap, header};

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

pub(crate) fn json_request(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next() == Some("application/json"))
}

/// Read the body. `instance` is what the handler goes on with: `Database::id`, or a connection
/// of the old driver.
pub(crate) fn request<I, T: serde::de::DeserializeOwned>(
    instance: Option<I>,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(I, T), Failure> {
    if !json_request(headers) {
        return Err(Failure::InvalidRequest);
    }
    Ok((
        instance.ok_or(Failure::Unavailable)?,
        serde_json::from_slice(body).map_err(|_| Failure::InvalidRequest)?,
    ))
}
