//! Takes in a file that someone sends. It is far bigger than any other request, so who sends it is
//! settled before a byte of it is kept, and only a few are kept at once.
use std::future::poll_fn;
use std::pin::Pin;
use std::time::Duration;

use axum::body::{Body, HttpBody};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use http::HeaderMap;
use serde::de::DeserializeOwned;
use tokio::sync::{Semaphore, SemaphorePermit};
use tokio::time::timeout;

use super::reading::{MOST_BYTES, Picture, read};
use crate::accounts::{PICTURES_OF_A_PERSON, reserve};
use crate::platform::{Database, Failure, digest, json_request, session_token};

/// The largest file in Base64, and what a request says beside it.
const MOST_IN_A_REQUEST: usize = MOST_BYTES.div_ceil(3) * 4 + 4096;
/// How many files are kept at once. It is more than one person may send in a minute, so nobody
/// takes every place alone.
const KEPT: usize = 8;
static KEEPING: Semaphore = Semaphore::const_new(KEPT);
/// One image at a time is unpacked, because that takes the most memory by far.
static UNPACKING: Semaphore = Semaphore::const_new(1);
/// How long someone waits for a place.
const PATIENCE: Duration = Duration::from_secs(4);

/// What someone sent, until it is dealt with.
pub(super) struct Received<T> {
    pub(super) input: T,
    pub(super) token: String,
    pub(super) place: SemaphorePermit<'static>,
}

pub(super) async fn receive<T: DeserializeOwned>(
    db: &Database,
    headers: &HeaderMap,
    mut body: Body,
) -> Result<Received<T>, Failure> {
    let (token, place) = match admitted(db, headers).await {
        Ok(admitted) => admitted,
        Err(refused) => {
            discard(&mut body).await;
            return Err(refused);
        }
    };
    let request = kept(&mut body, MOST_IN_A_REQUEST).await?;
    let input = serde_json::from_slice(&request).map_err(|_| Failure::InvalidRequest)?;
    Ok(Received {
        input,
        token,
        place,
    })
}

/// Whoever has a session may send something. What it is for is checked once that is known.
async fn admitted(
    db: &Database,
    headers: &HeaderMap,
) -> Result<(String, SemaphorePermit<'static>), Failure> {
    if !json_request(headers) {
        return Err(Failure::InvalidRequest);
    }
    let instance = db.id().ok_or(Failure::Unavailable)?;
    let token = session_token(instance, headers).ok_or(Failure::Unauthorized)?;
    let account = sqlx::query_scalar!(
        "SELECT account_id FROM sessions
        WHERE token_hash = $1 AND expires_at > statement_timestamp()",
        digest(token),
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    reserve(db, PICTURES_OF_A_PERSON, &account.to_string()).await?;
    let place = timeout(PATIENCE, KEEPING.acquire())
        .await
        .map_err(|_| Failure::Busy)?
        .map_err(|_| Failure::Unavailable)?;
    Ok((token.to_owned(), place))
}

/// The next part of a body, or nothing at its end.
async fn part(body: &mut Body) -> Result<Option<axum::body::Bytes>, Failure> {
    let frame = poll_fn(|context| Pin::new(&mut *body).poll_frame(context)).await;
    match frame.transpose() {
        Ok(frame) => Ok(frame.map(|frame| frame.into_data().unwrap_or_default())),
        // Whoever sent it hung up.
        Err(_) => Err(Failure::InvalidRequest),
    }
}

/// Everything, unless it is more than `most`. The length that a request announces is not asked,
/// because it can say anything.
async fn kept(body: &mut Body, most: usize) -> Result<Vec<u8>, Failure> {
    let mut kept = Vec::new();
    while let Some(part) = part(body).await? {
        if kept.len() + part.len() > most {
            drop(kept);
            discard(body).await;
            return Err(Failure::PictureTooLarge);
        }
        kept.extend_from_slice(&part);
    }
    Ok(kept)
}

/// Let whoever is still sending finish, or they would lose the connection and never hear why.
/// Someone who sends far more than that has no use for the answer.
async fn discard(body: &mut Body) {
    let mut left = 4 * MOST_IN_A_REQUEST;
    while let Ok(Some(part)) = part(body).await {
        match left.checked_sub(part.len()) {
            Some(less) => left = less,
            None => return,
        }
    }
}

/// Make a picture out of a file in Base64. The work goes on when nobody waits for the answer any
/// more, so it keeps both places until it is done.
pub(super) async fn unpack(
    file: String,
    place: SemaphorePermit<'static>,
) -> Result<Picture, Failure> {
    let file = decoded(&file)?;
    let turn = UNPACKING.acquire().await;
    let turn = turn.map_err(|_| Failure::Unavailable)?;
    let work = tokio::task::spawn_blocking(move || {
        let _until_done = (turn, place);
        read(&file)
    });
    // A decoder that gives up in the middle was given something damaged.
    work.await.map_err(|_| Failure::InvalidPicture)?
}

fn decoded(file: &str) -> Result<Vec<u8>, Failure> {
    if file.len() > MOST_BYTES.div_ceil(3) * 4 {
        return Err(Failure::PictureTooLarge);
    }
    BASE64_STANDARD
        .decode(file)
        .map_err(|_| Failure::InvalidPicture)
}

#[cfg(test)]
mod tests {
    use axum::body::Body;

    use super::{discard, kept, part};
    use crate::platform::Failure;

    #[tokio::test]
    async fn a_request_is_kept_only_up_to_its_limit() {
        let ten = || Body::from(vec![7; 10]);
        assert_eq!(kept(&mut ten(), 10).await, Ok(vec![7; 10]));
        assert_eq!(kept(&mut ten(), 9).await, Err(Failure::PictureTooLarge));
    }

    #[tokio::test]
    async fn the_rest_of_a_request_is_taken_so_that_its_sender_hears_the_answer() {
        let mut body = Body::from(vec![7; 100_000]);
        discard(&mut body).await;
        assert_eq!(part(&mut body).await, Ok(None));
    }
}
