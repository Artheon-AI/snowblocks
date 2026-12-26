//! Password work, which is slow and takes memory on purpose, so only a little of it happens
//! at once.
//!
//! There are two lanes. What a stranger can ask for never takes a place from someone who has
//! shown something first: a session, a link or an invitation that works, or a setup code.
//! Whoever waits in a lane keeps a place, which costs next to nothing. A slot is only taken
//! for the work itself. Nobody may hold a database connection while they wait or work.
use std::time::Duration;

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use tokio::sync::{Semaphore, SemaphorePermit};
use tokio::time::timeout;

use crate::platform::Failure;

/// The longest wait for a slot. With `sessions::PACE` it stays below what a request may take.
const PATIENCE: Duration = Duration::from_secs(4);

pub(crate) struct Lane {
    places: Semaphore,
    slots: Semaphore,
}

/// Sign-ins, which anyone can try.
pub(crate) static STRANGERS: Lane = Lane::new(64, 2);
/// People who have shown something that strangers do not have. Each of them is counted
/// before they come here, so that one alone cannot fill it.
pub(crate) static KNOWN: Lane = Lane::new(64, 2);

/// A place in a lane, from before an attempt is counted until its password work is done.
pub(crate) struct Place {
    lane: &'static Lane,
    /// Gives the place back when it is dropped.
    _permit: SemaphorePermit<'static>,
}

impl Lane {
    const fn new(places: usize, slots: usize) -> Self {
        Self {
            places: Semaphore::const_new(places),
            slots: Semaphore::const_new(slots),
        }
    }

    pub(crate) fn enter(&'static self) -> Result<Place, Failure> {
        let place = self.places.try_acquire().map_err(|_| Failure::Busy)?;
        Ok(Place {
            lane: self,
            _permit: place,
        })
    }
}

impl Place {
    /// The slot stays with the work, also when nobody waits for its result any more.
    async fn work<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, Failure> {
        let slot = timeout(PATIENCE, self.lane.slots.acquire())
            .await
            .map_err(|_| Failure::Busy)?
            .map_err(|_| Failure::Unavailable)?;
        tokio::task::spawn_blocking(move || {
            let _slot = slot;
            work()
        })
        .await
        .map_err(|_| Failure::Unavailable)
    }

    /// Whether a password belongs to a stored hash. Without one it takes as long to say no.
    pub(crate) async fn matches(
        &self,
        hash: Option<String>,
        password: String,
    ) -> Result<bool, Failure> {
        self.work(move || {
            let argon = Argon2::default();
            if let Some(hash) = hash
                .as_deref()
                .and_then(|hash| PasswordHash::new(hash).ok())
            {
                return argon.verify_password(password.as_bytes(), &hash).is_ok();
            }
            // Give unknown usernames the same password work and public result.
            let _ = argon.hash_password(password.as_bytes());
            false
        })
        .await
    }

    pub(crate) async fn hash(&self, password: String) -> Result<String, Failure> {
        self.work(move || {
            Argon2::default()
                .hash_password(password.as_bytes())
                .map(|hash| hash.to_string())
        })
        .await?
        .map_err(|_| Failure::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_full_lane_turns_people_away_until_someone_leaves() {
        static LANE: Lane = Lane::new(2, 1);
        let first = LANE.enter().ok().unwrap();
        let second = LANE.enter().ok().unwrap();
        assert!(matches!(LANE.enter(), Err(Failure::Busy)));
        drop(first);
        assert!(LANE.enter().is_ok());
        assert!(!second.matches(None, "any".into()).await.ok().unwrap());
    }
}
