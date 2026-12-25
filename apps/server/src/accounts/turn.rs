//! How an account changes. Whoever changes what can get someone into it holds the account
//! first, like a turn holds a workspace, see `platform/turn.rs`. That waits for a sign-in that
//! is under way, and makes the next one see the new password.
//!
//! Work that only refers to the account, such as saving a block, does not wait for it.
use sqlx::PgConnection;
use uuid::Uuid;

use super::passwords::Happened;
use crate::platform::{AccountContext, Database, Failure, Write, digest};

/// What decides about someone who is signed in, at one moment.
pub(crate) struct Person {
    pub(crate) id: Uuid,
    pub(crate) username: String,
    pub(crate) name: String,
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
        "SELECT a.id, a.username, a.name, a.email, a.password_hash, a.instance_admin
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
    session: Option<Uuid>,
}

impl AccountTurn {
    /// For someone who is signed in. Says who they are now that nobody else changes it.
    pub(crate) async fn take(
        db: &Database,
        actor: &AccountContext,
        token: &str,
    ) -> Result<(Self, Person), Failure> {
        Self::take_with(db, actor, token, None).await
    }

    /// Also hold the account of someone else, if there is one. Everyone takes two in the same
    /// order, so that two people who do something about each other do not wait for each other.
    pub(super) async fn take_with(
        db: &Database,
        actor: &AccountContext,
        token: &str,
        other: Option<Uuid>,
    ) -> Result<(Self, Person), Failure> {
        let mut write = Write::begin(db).await?;
        let held = sqlx::query_scalar!(
            r#"WITH actor AS MATERIALIZED (SELECT * FROM active_session($1,$2,$3))
            SELECT (SELECT id FROM actor) AS "session!" FROM accounts a
            WHERE EXISTS (SELECT FROM actor)
                AND (a.id = (SELECT account_id FROM actor) OR a.id = $4)
            ORDER BY a.id FOR NO KEY UPDATE"#,
            digest(token),
            actor.instance_id,
            actor.account_id,
            other,
        )
        .fetch_all(write.db())
        .await?;
        let session = *held.first().ok_or(Failure::Unauthorized)?;
        // A statement of its own, because only a new one sees what was committed during the
        // wait. It holds on to the session, so that does not end before this.
        let person = sqlx::query_as!(
            Person,
            "SELECT a.id, a.username, a.name, a.email, a.password_hash, a.instance_admin
            FROM sessions s JOIN accounts a ON a.id = s.account_id
            WHERE s.id = $1 AND s.expires_at > clock_timestamp() FOR SHARE OF s",
            session,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        let turn = Self {
            write,
            account: person.id,
            session: Some(session),
        };
        Ok((turn, person))
    }

    /// For whoever has a link that sets the password. Read the link after this, because it can
    /// end while this waits.
    pub(super) async fn for_link(db: &Database, secret: &str) -> Result<Self, Failure> {
        let mut write = Write::begin(db).await?;
        let account = sqlx::query_scalar!(
            "SELECT a.id FROM accounts a WHERE a.id = (
                SELECT r.account_id FROM password_resets r WHERE r.secret_hash = $1)
            FOR NO KEY UPDATE",
            digest(secret),
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::ResetUnknown)?;
        Ok(Self {
            write,
            account,
            session: None,
        })
    }

    /// For the operator of the host, who needs no session. Only for an instance administrator,
    /// by either of their names.
    pub(super) async fn for_operator(db: &Database, name: &str) -> Result<Self, Failure> {
        let mut write = Write::begin(db).await?;
        let account = sqlx::query_scalar!(
            "SELECT id FROM accounts
            WHERE (lower(username) = lower($1) OR lower(email) = lower($1)) AND instance_admin
            FOR NO KEY UPDATE",
            name,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Forbidden)?;
        Ok(Self {
            write,
            account,
            session: None,
        })
    }

    /// The one way in which a password changes. Whatever else could get someone in ends with
    /// the old one: every agent, every session but the one that asked, what that one let in and is
    /// not there yet, and an open link. `form` is the digest of the form that did it.
    pub(super) async fn set_password(
        &mut self,
        hash: &str,
        what: Happened,
        by: Option<Uuid>,
        form: Option<&[u8]>,
    ) -> Result<(), Failure> {
        let (account, kept) = (self.account, self.session);
        sqlx::query!(
            "UPDATE accounts SET password_hash = $2 WHERE id = $1",
            account,
            hash,
        )
        .execute(self.db())
        .await?;
        // Before their sessions, because one that renews its access also holds itself first.
        sqlx::query!("DELETE FROM agents WHERE account_id = $1", account)
            .execute(self.db())
            .await?;
        sqlx::query!(
            "DELETE FROM sessions WHERE account_id = $1 AND id IS DISTINCT FROM $2",
            account,
            kept,
        )
        .execute(self.db())
        .await?;
        sqlx::query!("DELETE FROM client_grants WHERE session_id = $1", kept)
            .execute(self.db())
            .await?;
        sqlx::query!("DELETE FROM terminal_requests WHERE session_id = $1", kept)
            .execute(self.db())
            .await?;
        sqlx::query!("DELETE FROM agent_requests WHERE session_id = $1", kept)
            .execute(self.db())
            .await?;
        self.end_link(account, "replaced").await?;
        self.note(account, what, by, form).await
    }

    /// End the open link of an account that this holds. Says whether there was one.
    pub(super) async fn end_link(&mut self, account: Uuid, how: &str) -> Result<bool, Failure> {
        let ended = sqlx::query!(
            "UPDATE password_resets SET ended = $2, ended_at = clock_timestamp()
            WHERE account_id = $1 AND ended IS NULL",
            account,
            how,
        )
        .execute(self.db())
        .await?;
        Ok(ended.rows_affected() > 0)
    }

    /// Write down what happened to the ways into an account, for the person it belongs to.
    /// `by` is the instance administrator who had a hand in it.
    pub(super) async fn note(
        &mut self,
        account: Uuid,
        what: Happened,
        by: Option<Uuid>,
        form: Option<&[u8]>,
    ) -> Result<(), Failure> {
        sqlx::query!(
            "INSERT INTO account_events (account_id, what, by, form_hash)
            VALUES ($1, $2, $3, $4)",
            account,
            what as Happened,
            by,
            form,
        )
        .execute(self.db())
        .await?;
        Ok(())
    }

    /// Only a browser lets someone else in, such as a terminal or an agent.
    pub(crate) async fn only_a_browser(&mut self) -> Result<(), Failure> {
        let session = self.session;
        let browser = sqlx::query_scalar!(
            r#"SELECT kind = 'browser' AS "browser!" FROM sessions WHERE id = $1"#,
            session,
        )
        .fetch_optional(self.db())
        .await?;
        if browser == Some(true) {
            Ok(())
        } else {
            Err(Failure::Forbidden)
        }
    }

    /// The session that asked. It does not end before this.
    pub(crate) const fn session(&self) -> Option<Uuid> {
        self.session
    }

    /// The only connection that a change may use.
    pub(crate) fn db(&mut self) -> &mut PgConnection {
        self.write.db()
    }

    pub(crate) async fn commit(self) -> Result<(), Failure> {
        self.write.commit().await
    }
}

/// Make an account. Both names it signs in with are checked before, and nobody else may have
/// either of them. Until the person chooses what they are called, that is their username.
pub(crate) async fn create_account(
    db: &mut PgConnection,
    username: &str,
    email: &str,
    password_hash: &str,
) -> Result<Uuid, Failure> {
    let made = sqlx::query_scalar!(
        "INSERT INTO accounts (username, name, email, password_hash) VALUES ($1, $1, $2, $3)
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
