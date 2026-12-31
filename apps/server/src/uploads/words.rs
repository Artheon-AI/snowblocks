//! A preview for an agent. The hint is based on the first few bytes, so check the
//! rest as well. Keep only the first characters and any unfinished code point.
use crate::platform::Failure;
use axum::body::Body;
use serde_json::{Value, json};
use snowblocks_actions::file::TEXT_LIMIT;

pub(super) async fn read(mut body: Body, media: &str, name: String) -> Result<Value, Failure> {
    let mut reply = json!({"written":{"name":name}});
    if media != "text/plain" {
        return Ok(reply);
    }
    let mut prefix = String::new();
    let mut count = 0;
    let mut buffer = Vec::new();
    while let Some(bytes) = super::receive::part(&mut body).await? {
        buffer.extend_from_slice(&bytes);
        let valid = match std::str::from_utf8(&buffer) {
            Ok(text) => text,
            Err(error) if error.error_len().is_none() => {
                std::str::from_utf8(&buffer[..error.valid_up_to()])
                    .map_err(|_| Failure::FileMissing)?
            }
            Err(_) => return Ok(reply),
        };
        for letter in valid.chars() {
            if letter.is_ascii_control() && !letter.is_ascii_whitespace() {
                return Ok(reply);
            }
            if count < TEXT_LIMIT {
                prefix.push(letter);
            }
            count += 1;
        }
        buffer.drain(..valid.len());
    }
    if buffer.is_empty() {
        reply["written"]["text"] = prefix.into();
        reply["characters"] = count.into();
        if count > TEXT_LIMIT {
            reply["shown"] = TEXT_LIMIT.into();
        }
    }
    Ok(reply)
}
