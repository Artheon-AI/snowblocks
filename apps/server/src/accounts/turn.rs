//! How an account changes. Whoever changes what can get someone into it holds the account
//! first, like a turn holds a workspace, see `platform/turn.rs`. That waits for a sign-in that
//! is under way, and makes the next one see the new password.
//!
//! Work that only refers to the account, such as saving a block, does not wait for it.
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::{AccountContext, Database, Failure, Write, digest};

/// What decides about someone who is signed in, at one moment.
#[expect(
    dead_code,
    reason = "a change of the password is the first to look at them"
)]
pub(crate) struct Person {
    pub(crate) username: String,
    pub(crate) email: String,
    pub(crate) password_hash: String,
    pub(crate) instance_admin: bool,
}

/// Who asks, without holding anything. A change looks again once it holds the account.
pub(crate) async fn person(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<Person, Failure> {
    sqlx::query_as!(
        Person,
        "SELECT a.username, a.email, a.password_hash, a.instance_admin
        FROM active_session($1,$2,$3) actor JOIN accounts a ON a.id = actor.account_id",
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)
}

/// The right to change one account, until it is committed or dropped. While it is open, hash
/// no password and use no other connection.
pub(crate) struct AccountTurn {
    write: Write,
    pub(crate) account: Uuid,
    /// The session that asked. Nobody has one who uses a link or the host.
    #[expect(dead_code, reason = "a change of the password keeps it")]
    session: Option<Uuid>,
}

impl AccountTurn {
    /// For someone who is signed in. Says who they are now that nobody else changes it.
    pub(crate) async fn take(
        db: &Database,
        actor: &AccountContext,
        token: &str,
    ) -> Result<(Self, Person), Failure> {
        let mut write = Write::begin(db).await?;
        let waited = sqlx::query!(
            r#"WITH actor AS MATERIALIZED (SELECT * FROM active_session($1,$2,$3))
            SELECT a.id AS account, (SELECT id FROM actor) AS "session!" FROM accounts a
            WHERE a.id = (SELECT account_id FROM actor) FOR NO KEY UPDATE"#,
            digest(token),
            actor.instance_id,
            actor.account_id,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        // A statement of its own, because only a new one sees what was committed during the
        // wait. It holds on to the session, so that does not end before this.
        let person = sqlx::query_as!(
            Person,
            "SELECT a.username, a.email, a.password_hash, a.instance_admin
            FROM sessions s JOIN accounts a ON a.id = s.account_id
            WHERE s.id = $1 AND s.expires_at > clock_timestamp() FOR SHARE OF s",
            waited.session,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        let turn = Self {
            write,
            account: waited.account,
            session: Some(waited.session),
        };
        Ok((turn, person))
    }

    /// The only connection that a change may use.
    pub(crate) fn db(&mut self) -> &mut PgConnection {
        self.write.db()
    }

    pub(crate) async fn commit(self) -> Result<(), Failure> {
        self.write.commit().await
    }
}

/// Make an account. Its names are checked before, and nobody else may have either of them.
#[cfg_attr(
    not(test),
    expect(dead_code, reason = "joining still uses the database function")
)]
pub(crate) async fn create_account(
    db: &mut PgConnection,
    username: &str,
    email: &str,
    password_hash: &str,
) -> Result<Uuid, Failure> {
    let made = sqlx::query_scalar!(
        "INSERT INTO accounts (username, email, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING RETURNING id",
        username,
        email,
        password_hash,
    )
    .fetch_optional(&mut *db)
    .await?;
    if let Some(account) = made {
        return Ok(account);
    }
    let taken = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM accounts WHERE lower(username) = lower($1)) AS "taken!""#,
        username,
    )
    .fetch_one(db)
    .await?;
    Err(if taken {
        Failure::UsernameTaken
    } else {
        Failure::EmailTaken
    })
}
