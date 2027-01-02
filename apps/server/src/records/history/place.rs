//! A position can outlive the entry that gave it. Authenticate the two keys together, against
//! the selection, the membership and the history at the start of the walk.
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use uuid::Uuid;

use super::{Failure, ReadHistory, Reading};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Boundary {
    /// Writing that went on since then stays where it was.
    pub(super) start: i64,
    pub(super) revision: i64,
    pub(super) place: i32,
    /// UTC with all six fractional digits. The shorter time for display loses ties.
    pub(super) before: Option<String>,
    pub(super) entry: Option<(String, Uuid)>,
}

pub(super) struct Token(Hmac<Sha256>);

impl Token {
    pub(super) async fn open(
        reading: &mut Reading,
        input: &ReadHistory,
    ) -> Result<(Self, Boundary), Failure> {
        let decoded = input
            .cursor
            .as_deref()
            .map(|text| URL_SAFE_NO_PAD.decode(text))
            .transpose()
            .map_err(|_| Failure::InvalidRequest)?;
        let signed = decoded
            .as_deref()
            .map(|bytes| bytes.split_at_checked(32).ok_or(Failure::InvalidRequest))
            .transpose()?;
        let place = if let Some((_, body)) = signed {
            serde_json::from_slice::<Boundary>(body).map_err(|_| Failure::InvalidRequest)?
        } else {
            Boundary {
                start: reading.revision,
                revision: reading.revision,
                place: -1,
                before: None,
                entry: None,
            }
        };
        let row = sqlx::query!(
            r#"SELECT history_key,record_mark($1,$2) AS "mark?" FROM installation"#,
            reading.workspace,
            place.start
        )
        .fetch_one(reading.write.db())
        .await?;
        let mark = row.mark.ok_or(Failure::InvalidRequest)?;
        let mut mac = Hmac::<Sha256>::new_from_slice(row.history_key.as_bytes())
            .map_err(|_| Failure::Unavailable)?;
        let scope = serde_json::to_vec(&(
            "timeline/1",
            &input.workspace,
            &input.id,
            &input.fields,
            &input.show,
            mark,
        ))
        .map_err(|_| Failure::Unavailable)?;
        mac.update(&scope);
        if let Some((tag, body)) = signed {
            let mut check = mac.clone();
            check.update(body);
            check
                .verify_slice(tag)
                .map_err(|_| Failure::InvalidRequest)?;
        }
        Ok((Self(mac), place))
    }

    pub(super) fn next(mut self, place: &Boundary) -> Result<String, Failure> {
        let body = serde_json::to_vec(place).map_err(|_| Failure::Unavailable)?;
        self.0.update(&body);
        let mut signed = self.0.finalize().into_bytes().to_vec();
        signed.extend(body);
        Ok(URL_SAFE_NO_PAD.encode(signed))
    }
}
