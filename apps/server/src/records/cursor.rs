//! Where a list goes on.
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::platform::Failure;

/// The last row that somebody has: the values that order it, and its ID. So a record that somebody
/// adds moves nothing. A client gives it back as it came.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Cursor {
    pub(crate) values: Vec<Value>,
    pub(crate) id: Uuid,
}

impl Cursor {
    pub(super) fn text(&self) -> Result<String, Failure> {
        let json = serde_json::to_vec(self).map_err(|_| Failure::Unavailable)?;
        Ok(URL_SAFE_NO_PAD.encode(json))
    }

    pub(super) fn read(text: &str) -> Result<Self, Failure> {
        let json = URL_SAFE_NO_PAD.decode(text);
        json.ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .ok_or(Failure::InvalidRequest)
    }
}
