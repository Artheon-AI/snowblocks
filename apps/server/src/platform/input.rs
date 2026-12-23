//! Secrets, their digests, and the checks of values that several features take.
use anyhow::Result;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::failure::Failure;

pub(crate) fn secret() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| anyhow::anyhow!("Random source unavailable"))?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}

pub(crate) fn digest(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

/// Thirty-two hexadecimal digits, as `secret` writes them.
pub(crate) fn is_secret(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// An ID from a request, to look for. One that cannot be read belongs to nothing, like one
/// that does not exist, so look for `NULL` and say the same. Never refuse it earlier, because
/// an ended session comes first.
pub(crate) fn id(value: &str) -> Option<Uuid> {
    Uuid::try_parse(value).ok()
}

/// The name of a workspace or a block.
pub(crate) fn valid_name(value: &str) -> bool {
    (1..=100).contains(&value.trim().chars().count()) && !value.chars().any(char::is_control)
}

/// The name of a workspace or a block as it will be stored.
pub(crate) fn stored_name(value: &str) -> Result<String, Failure> {
    let valid = valid_name(value).then(|| value.trim().to_owned());
    valid.ok_or(Failure::InvalidName)
}

/// An identity a client gives one operation, so a retry can be recognised.
pub(crate) fn valid_operation(value: &str) -> bool {
    (1..=128).contains(&value.len())
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
}
