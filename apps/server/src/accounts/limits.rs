//! How often someone may try. PostgreSQL counts, so that a restart forgives nothing and
//! attempts at the same moment share one limit.
//!
//! Nothing here counts by network address. Behind a proxy everyone has the same one, and a
//! header that says otherwise can say anything.
use std::time::Duration;

use tokio::sync::Semaphore;
use tokio::time::{sleep, timeout};
use uuid::Uuid;

use crate::platform::{Database, Failure, Write, digest};

pub(crate) struct Limit {
    kind: &'static str,
    per_minute: i64,
    per_day: Option<i64>,
    /// Where strangers wait who all share one count. PostgreSQL lets them count one after the
    /// other, so without this a crowd of them would hold every connection while it waits.
    line: Option<&'static Semaphore>,
}

/// How long a stranger waits in such a line.
const LINE_PATIENCE: Duration = Duration::from_secs(4);
static TERMINALS: Semaphore = Semaphore::const_new(1);
static REGISTRATIONS: Semaphore = Semaphore::const_new(1);
static REQUESTS: Semaphore = Semaphore::const_new(1);
static GUESSERS: Semaphore = Semaphore::const_new(1);

/// For what someone typed as a name, whether or not it exists. A stranger can use these up and
/// so keep its owner from signing in for that minute, but never for longer than they go on.
pub(crate) const PASSWORDS_FOR_A_NAME: Limit = Limit {
    kind: "sign_in",
    per_minute: 6,
    per_day: None,
    line: None,
};
/// For an account, whichever of its two names someone types. `sessions::sign_in` never says
/// that these ran out, because that would tell that two names belong together.
pub(crate) const PASSWORDS_FOR_AN_ACCOUNT: Limit = Limit {
    kind: "sign_in_account",
    per_minute: 6,
    per_day: None,
    line: None,
};
/// For someone who is signed in and confirms something. Apart from the one above, so that a
/// stranger cannot keep them from changing a password.
pub(crate) const PASSWORDS_OF_A_PERSON: Limit = Limit {
    kind: "confirm",
    per_minute: 6,
    per_day: None,
    line: None,
};
/// For a link that sets a password, so that whoever has one cannot keep the others waiting.
pub(crate) const PASSWORDS_WITH_A_LINK: Limit = Limit {
    kind: "reset",
    per_minute: 6,
    per_day: None,
    line: None,
};
/// Sign-ups with one invitation. A taken username or address has to be said, so this is how
/// fast the holder of a working link can ask for them.
pub(crate) const NAMES_FOR_AN_INVITATION: Limit = Limit {
    kind: "join",
    per_minute: 6,
    per_day: Some(20),
    line: None,
};
/// Taken addresses that someone who is signed in asks for, for the same reason.
pub(crate) const ADDRESSES_OF_A_PERSON: Limit = Limit {
    kind: "address",
    per_minute: 6,
    per_day: Some(20),
    line: None,
};
/// Pictures that someone sends, their own or one of a workspace. Reading one takes long.
pub(crate) const PICTURES_OF_A_PERSON: Limit = Limit {
    kind: "picture",
    per_minute: 6,
    per_day: None,
    line: None,
};
/// Sign-ins that terminals ask for, from all of them together, because nothing tells one
/// from another. Whoever uses these up keeps new terminals out for that minute and nobody else.
///
/// It is far more than people need, so that the few addresses which a proxy lets through do not
/// fill it. It still keeps the table small: `tidy` leaves at most some forty thousand short rows.
pub(crate) const SIGN_INS_OF_TERMINALS: Limit = Limit {
    kind: "terminal",
    per_minute: 300,
    per_day: None,
    line: Some(&TERMINALS),
};
/// Agents that register, from all of them together, for the same reason. Each registers once for
/// every connection. One that nobody allowed is kept for a day, so a flood leaves at most some
/// ninety thousand short rows.
pub(crate) const REGISTRATIONS_OF_AGENTS: Limit = Limit {
    kind: "agent",
    per_minute: 60,
    per_day: None,
    line: Some(&REGISTRATIONS),
};
/// Pages that agents open for someone to allow them, from all of them together.
pub(crate) const REQUESTS_OF_AGENTS: Limit = Limit {
    kind: "agent_request",
    per_minute: 60,
    per_day: None,
    line: Some(&REQUESTS),
};
/// Secrets that belong to nothing, from everyone together. Guessing one is hopeless anyway.
/// This ends a flood of them early, and a real link is always looked up first, so that a
/// flood keeps nobody out.
const GUESSES: Limit = Limit {
    kind: "guess",
    per_minute: 30,
    per_day: None,
    line: Some(&GUESSERS),
};

/// How often attempts and links that nobody needs any more are looked for.
const TIDY: Duration = Duration::from_hours(1);

/// From how many attempts of one kind in a minute there are many, for everyone together.
const CROWD: i64 = 60;

pub(crate) struct Attempt {
    ids: Vec<Uuid>,
    /// There were many attempts of this kind for everyone together.
    pub(crate) crowded: bool,
}

/// Count an attempt before checking it. It is saved when this returns, so it counts even if
/// nobody waits for the check. `subject` is kept as a digest, because people type their
/// password into the wrong field.
pub(crate) async fn reserve(
    db: &Database,
    limit: Limit,
    subject: &str,
) -> Result<Attempt, Failure> {
    let subject = digest(subject);
    // Before the connection. The place is kept until the count is saved.
    let _place = match limit.line {
        Some(line) => match timeout(LINE_PATIENCE, line.acquire()).await {
            Ok(place) => Some(place.map_err(|_| Failure::Unavailable)?),
            Err(_) => return Err(Failure::Busy),
        },
        None => None,
    };
    let mut write = Write::begin(db).await?;
    // A statement of its own, because only a new one sees what others counted during the
    // wait. Together with the count, thirteen of forty got past a limit of six.
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtext('snowblocks.attempts'),
            hashtext($1::text || encode($2::bytea, 'hex')))",
        limit.kind,
        subject,
    )
    .execute(write.db())
    .await?;
    let counted = sqlx::query!(
        r#"WITH forgotten AS (DELETE FROM attempts WHERE id IN (
            SELECT id FROM attempts WHERE forget_at <= clock_timestamp()
            ORDER BY forget_at LIMIT 64 FOR UPDATE SKIP LOCKED))
        SELECT (SELECT count(*) FROM attempts WHERE kind = $1
                AND at > clock_timestamp() - interval '1 minute') AS "everyone!",
            (SELECT count(*) FROM attempts WHERE kind = $1 AND subject = $2
                AND at > clock_timestamp() - interval '1 minute') AS "minute!",
            (SELECT count(*) FROM attempts WHERE kind = $1 AND subject = $2
                AND at > clock_timestamp() - interval '1 day') AS "day!""#,
        limit.kind,
        subject,
    )
    .fetch_one(write.db())
    .await?;
    if limit.per_day.is_some_and(|most| counted.day >= most) {
        return Err(Failure::TooManyToday);
    }
    if counted.minute >= limit.per_minute {
        return Err(Failure::RateLimited);
    }
    let id = sqlx::query_scalar!(
        "INSERT INTO attempts (kind, subject, forget_at) VALUES ($1, $2, clock_timestamp()
            + CASE WHEN $3 THEN interval '1 day' ELSE interval '1 minute' END)
        RETURNING id",
        limit.kind,
        subject,
        limit.per_day.is_some(),
    )
    .fetch_one(write.db())
    .await?;
    write.commit().await?;
    Ok(Attempt {
        ids: vec![id],
        crowded: counted.everyone >= CROWD,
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
        db: &Database,
        checked: Result<bool, Failure>,
        wrong: Failure,
    ) -> Result<(), Failure> {
        if let Ok(false) = checked {
            return Err(wrong);
        }
        self.forget(db).await?;
        checked.map(drop)
    }

    /// It does not count.
    pub(crate) async fn forget(self, db: &Database) -> Result<(), Failure> {
        sqlx::query!("DELETE FROM attempts WHERE id = ANY ($1)", &self.ids)
            .execute(db.pool()?)
            .await?;
        Ok(())
    }
}

/// Count a secret that belongs to nothing, and say how that ends.
pub(crate) async fn guessed(db: &Database, unknown: Failure) -> Failure {
    match reserve(db, GUESSES, "").await {
        Ok(_) => unknown,
        Err(limited) => limited,
    }
}

/// Forget what no limit counts, no link opens, no terminal waits for and no agent uses any more,
/// until the server stops.
pub(crate) async fn tidy(db: Database) {
    loop {
        // The next round comes to what this one could not do.
        let _ = forget_old_attempts(&db).await;
        tokio::select! {
            () = sleep(TIDY) => {}
            () = db.live.stopped() => return,
        }
    }
}

/// It holds no account, so it leaves whatever someone else holds for the next time.
async fn forget_old_attempts(db: &Database) -> Result<(), Failure> {
    sqlx::query!(
        "DELETE FROM password_resets WHERE id IN (
            SELECT id FROM password_resets
            WHERE expires_at < clock_timestamp() - interval '30 days' FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    // Until then a terminal can still hear how its request ended.
    sqlx::query!(
        "DELETE FROM terminal_requests WHERE id IN (
            SELECT id FROM terminal_requests
            WHERE expires_at < clock_timestamp() - interval '1 hour' FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    sqlx::query!(
        "DELETE FROM agent_requests WHERE id IN (
            SELECT id FROM agent_requests
            WHERE expires_at < clock_timestamp() - interval '1 hour' FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    sqlx::query!(
        "DELETE FROM agents WHERE id IN (
            SELECT id FROM agents
            WHERE used_at < clock_timestamp() - interval '90 days' FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    // One with neither access nor a request. A program that had access once keeps its ID, and could
    // never connect again without its registration. Strangers cannot make many of those.
    sqlx::query!(
        "DELETE FROM agent_clients WHERE id IN (
            SELECT id FROM agent_clients c
            WHERE created_at < clock_timestamp() - interval '1 day'
                AND (had_access_at IS NULL
                    OR had_access_at < clock_timestamp() - interval '1 year')
                AND NOT EXISTS (SELECT FROM agents g WHERE g.client_id = c.id)
                AND NOT EXISTS (SELECT FROM agent_requests r WHERE r.client_id = c.id)
            FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    sqlx::query!(
        "DELETE FROM attempts WHERE id IN (
            SELECT id FROM attempts
            WHERE forget_at <= clock_timestamp() FOR UPDATE SKIP LOCKED)"
    )
    .execute(db.pool()?)
    .await?;
    Ok(())
}
