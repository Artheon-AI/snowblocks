//! What every handler reads from a request.
use http::{HeaderMap, header};

use super::db::Instance;
use super::failure::Failure;

pub(crate) fn session_name(instance: &Instance) -> String {
    format!("__Host-snowblocks-{}", instance.id)
}

pub(crate) fn session_token<'a>(instance: &Instance, headers: &'a HeaderMap) -> Option<&'a str> {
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

pub(crate) fn request<T: serde::de::DeserializeOwned>(
    instance: Option<Instance>,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(Instance, T), Failure> {
    if !json_request(headers) {
        return Err(Failure::InvalidRequest);
    }
    Ok((
        instance.ok_or(Failure::Unavailable)?,
        serde_json::from_slice(body).map_err(|_| Failure::InvalidRequest)?,
    ))
}
