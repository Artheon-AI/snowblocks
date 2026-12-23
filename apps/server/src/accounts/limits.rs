//! How often someone may try. PostgreSQL counts, see `migrations/022_passwords.sql`, so
//! that a restart forgives nothing and attempts at the same moment share one limit.
//!
//! Nothing here counts by network address. Behind a proxy everyone has the same one, and a
//! header that says otherwise can say anything.
use std::time::Duration;

use tokio::time::sleep;

use crate::{
    accounts::digest,
    instance::{Database, Instance},
    sessions::Failure,
};

pub(crate) struct Limit {
    kind: &'static str,
    per_minute: i32,
    per_day: Option<i32>,
}

/// For what someone typed as a name, whether or not it exists. A stranger can use these up and
/// so keep its owner from signing in for that minute, but never for longer than they go on.
pub(crate) const PASSWORDS_FOR_A_NAME: Limit = Limit {
    kind: "sign_in",
    per_minute: 6,
    per_day: None,
};
/// For an account, whichever of its two names someone types. `sessions::sign_in` never says
/// that these ran out, because that would tell that two names belong together.
pub(crate) const PASSWORDS_FOR_AN_ACCOUNT: Limit = Limit {
    kind: "sign_in_account",
    per_minute: 6,
    per_day: None,
};
/// For someone who is signed in and confirms something. Apart from the one above, so that a
/// stranger cannot keep them from changing a password.
pub(crate) const PASSWORDS_OF_A_PERSON: Limit = Limit {
    kind: "confirm",
    per_minute: 6,
    per_day: None,
};
/// For a link that sets a password, so that whoever has one cannot keep the others waiting.
pub(crate) const PASSWORDS_WITH_A_LINK: Limit = Limit {
    kind: "reset",
    per_minute: 6,
    per_day: None,
};
/// Sign-ups with one invitation. A taken username or address has to be said, so this is how
/// fast the holder of a working link can ask for them.
pub(crate) const NAMES_FOR_AN_INVITATION: Limit = Limit {
    kind: "join",
    per_minute: 6,
    per_day: Some(20),
};
/// Taken addresses that someone who is signed in asks for, for the same reason.
pub(crate) const ADDRESSES_OF_A_PERSON: Limit = Limit {
    kind: "address",
    per_minute: 6,
    per_day: Some(20),
};
/// Secrets that belong to nothing, from everyone together. Guessing one is hopeless anyway.
/// This ends a flood of them early, and a real link is always looked up first, so that a
/// flood keeps nobody out.
const GUESSES: Limit = Limit {
    kind: "guess",
    per_minute: 30,
    per_day: None,
};

/// How often attempts and links that nobody needs any more are looked for.
const TIDY: Duration = Duration::from_hours(1);

pub(crate) struct Attempt {
    ids: Vec<String>,
    /// There were many attempts of this kind for everyone together.
    pub(crate) crowded: bool,
}

/// Count an attempt before checking it.
pub(crate) async fn reserve(
    instance: &Instance,
    limit: Limit,
    subject: &str,
) -> Result<Attempt, Failure> {
    let row = instance
        .db()
        .query_one(
            "SELECT attempt::text, crowded, today FROM reserve_attempt($1,$2,$3,$4)",
            &[
                &limit.kind,
                &digest(subject),
                &limit.per_minute,
                &limit.per_day,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    Ok(Attempt {
        ids: vec![row.get::<_, Option<String>>(0).ok_or(if row.get(2) {
            Failure::TooManyToday
        } else {
            Failure::RateLimited
        })?],
        crowded: row.get(1),
    })
}

impl Attempt {
    /// Count for both limits, and end in the same way for both.
    pub(crate) fn join(&mut self, other: Self) {
        self.ids.extend(other.ids);
    }

    /// Go on once the password was checked. An attempt stays counted if it was `wrong`, and
    /// not if it was right or nobody got to check it.
    pub(crate) async fn settle(
        self,
        database: &Database,
        checked: Result<bool, Failure>,
        wrong: Failure,
    ) -> Result<Instance, Failure> {
        if let Ok(false) = checked {
            return Err(wrong);
        }
        let instance = database.acquire().await.ok_or(Failure::Unavailable)?;
        self.forget(&instance).await?;
        checked.map(|_| instance)
    }

    /// It does not count.
    pub(crate) async fn forget(self, instance: &Instance) -> Result<(), Failure> {
        instance
            .db()
            .execute(
                "DELETE FROM attempts WHERE id = ANY ($1::text[]::uuid[])",
                &[&self.ids],
            )
            .await
            .map_err(|_| Failure::Unavailable)?;
        Ok(())
    }
}

/// Count a secret that belongs to nothing, and say how that ends.
pub(crate) async fn guessed(instance: &Instance, unknown: Failure) -> Failure {
    match reserve(instance, GUESSES, "").await {
        Ok(_) => unknown,
        Err(limited) => limited,
    }
}

/// Forget what no limit counts and no link opens any more, until the server stops.
pub(crate) async fn tidy(database: &Database) {
    loop {
        if let Some(instance) = database.acquire().await {
            let _ = instance
                .db()
                .execute("SELECT forget_old_attempts()", &[])
                .await;
        }
        tokio::select! {
            () = sleep(TIDY) => {}
            () = database.live.stopped() => return,
        }
    }
}
