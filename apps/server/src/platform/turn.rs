//! How everything is written. A change to a workspace takes a turn: the workspace is locked,
//! access is checked under that lock, the feature makes its change, and the turn commits it.
//! `docs/adr/0005-database-access-and-writes.md` says why, `docs/shared-data.md` how to use it.
//! Records are saved beside turns, see `records/save.rs`.
//!
//! Nothing else begins or commits a transaction or writes to `changes`. Clippy and
//! `just check-sql` see to that. No function in the database writes,
//! except that a new workspace gets the options of its records from a trigger.
//!
//! Locks are always taken in this order: workspace, account, session, membership, then
//! everything else. While a turn is open, hash no password, call nobody and use no other
//! connection. Everyone who changes this workspace waits for it.
use std::time::{Duration, Instant};

use serde_json::Value;
use sqlx::{PgConnection, PgTransaction};
use tokio::sync::OwnedSemaphorePermit;
use uuid::Uuid;

use super::access::{Role, WorkspaceContext};
use super::db::Database;
use super::failure::Failure;
use super::input::digest;

/// How long a write may hold a workspace. It takes a few milliseconds, and everyone else who
/// changes that workspace waits for it.
pub(crate) const LONGEST: &str = "2s";
/// The same for what takes longer the more there is: deleting a workspace, where nobody works after,
/// and erasing records for good, which others can save beside.
const LONGEST_DELETION: &str = "30s";
/// A write that takes longer than this is worth a look.
const SLOW: Duration = Duration::from_millis(500);

/// Says in the log when a write took long, also one that failed or was given up.
struct Watch(Instant);

impl Drop for Watch {
    fn drop(&mut self) {
        let took = self.0.elapsed();
        if took >= SLOW {
            tracing::warn!(ms = took.as_millis(), "Slow write");
        }
    }
}

/// One transaction. Dropping it takes back everything, as when nobody waits for the answer.
pub(crate) struct Write {
    transaction: PgTransaction<'static>,
    /// From the start, or from when it holds its workspace. The wait before is not its fault.
    watch: Watch,
    /// Given back after the transaction, so whoever is next finds a connection free.
    _place: Option<OwnedSemaphorePermit>,
}

impl Write {
    /// For what no workspace has to wait for. Anything else takes a turn.
    pub(crate) async fn begin(db: &Database) -> Result<Self, Failure> {
        Self::before_ready(db.pool()?).await
    }

    pub(crate) async fn before_ready(pool: &sqlx::PgPool) -> Result<Self, Failure> {
        #[expect(clippy::disallowed_methods, reason = "every write begins here")]
        let transaction = pool.begin().await?;
        Ok(Self {
            transaction,
            watch: Watch(Instant::now()),
            _place: None,
        })
    }

    /// For one of the few writes of this line that may run at once.
    pub(crate) async fn in_line(db: &Database, line: &str) -> Result<Self, Failure> {
        // Before the connection, or those who wait would use them up.
        let place = db.line(line).await?;
        Ok(Self {
            _place: Some(place),
            ..Self::begin(db).await?
        })
    }

    /// Several reads of one moment, for what does not fit into one statement. Drop it at the end.
    pub(crate) async fn reading(db: &Database) -> Result<Self, Failure> {
        #[expect(clippy::disallowed_methods, reason = "it writes nothing")]
        let transaction = db
            .pool()?
            .begin_with("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .await?;
        Ok(Self {
            transaction,
            watch: Watch(Instant::now()),
            _place: None,
        })
    }

    /// The statement that ends the wait for others has run, so what is slow from now on is ours.
    pub(crate) fn waited(&mut self) {
        self.watch.0 = Instant::now();
    }

    /// Hold a workspace for someone who has no membership to take a turn with, such as whoever
    /// joins. Nothing if it is gone. This checks nobody. What was read before may be over by
    /// now, so read it again in a new statement.
    pub(crate) async fn holding(db: &Database, workspace: Uuid) -> Result<Option<Self>, Failure> {
        let mut write = Self::in_line(db, &workspace.to_string()).await?;
        let limit = write.limit();
        let held = sqlx::query!(
            "WITH held AS (SELECT id FROM workspaces WHERE id = $1 FOR NO KEY UPDATE)
            SELECT id, set_config($2, $3, true) AS longest FROM held",
            workspace,
            limit,
            LONGEST,
        )
        .fetch_optional(write.db())
        .await?;
        write.waited();
        Ok(held.map(|_| write))
    }

    /// What `LONGEST` limits. The statement that locks the workspace sets it, so it counts from
    /// then on and not during the wait. PostgreSQL 16 can only limit each statement, and each
    /// pause in between as `db.rs` asks.
    pub(crate) fn limit(&mut self) -> &'static str {
        match self.db().server_version_num() {
            Some(170_000..) => "transaction_timeout",
            _ => "statement_timeout",
        }
    }

    /// Give this write `LONGEST_DELETION` from now on.
    pub(crate) async fn extend(&mut self) -> Result<(), Failure> {
        let limit = self.limit();
        // The time of a transaction runs already. PostgreSQL begins another one only after there
        // was none. Every connection limits each statement as well.
        sqlx::query!(
            "SELECT set_config($1, '0', true) AS ended, set_config($1, $2, true) AS longest,
                set_config('statement_timeout', $2, true) AS statement",
            limit,
            LONGEST_DELETION,
        )
        .fetch_one(self.db())
        .await?;
        Ok(())
    }

    pub(crate) fn db(&mut self) -> &mut PgConnection {
        &mut self.transaction
    }

    pub(crate) async fn commit(mut self) -> Result<(), Failure> {
        // After a failed statement PostgreSQL answers a commit with a rollback, and SQLx says
        // that it worked. Every statement fails then, so one more has to succeed first.
        sqlx::query!("SELECT 1 AS alive")
            .fetch_one(self.db())
            .await?;
        self.finish().await
    }

    /// Only right after a statement that succeeded.
    pub(crate) async fn finish(self) -> Result<(), Failure> {
        #[expect(clippy::disallowed_methods, reason = "every write ends here")]
        let ended = self.transaction.commit().await;
        Ok(ended?)
    }
}

/// What a client asks for once, however often the request arrives.
pub(crate) struct Operation<'a> {
    pub(crate) id: &'a str,
    /// Another request with the same ID is refused.
    pub(crate) request: &'a Value,
    /// What the history keeps in place of `request` when the change is to a block that only one
    /// member knows of, see `Change::Personal`. Nothing about that block can be told from it.
    pub(crate) outline: Option<&'a Value>,
    /// The points the client relies on, and the version its change was made from, for `holds`
    /// in `migrations/003_blocks.sql`.
    pub(crate) seen: &'a Value,
    pub(crate) version: i64,
}

/// What the history says about a change.
pub(crate) enum Change<'a> {
    /// The block as it is now.
    Block(&'a Value),
    Removed(Uuid),
    /// The member who took the turn arranged their own rail. Nobody else is told.
    Arranged,
    /// The new name of the workspace.
    Named(&'a str),
    /// Something about this block, which only the member who took the turn has. Nobody else is
    /// told, and the history does not say what.
    Personal(Uuid),
}

/// Where a change is in the history of its workspace.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Recorded {
    pub(crate) position: i64,
    pub(crate) mark: Uuid,
}

pub(crate) enum Taken {
    New(Turn),
    /// The operation was saved before, there. Nothing is left to do but to answer, with what the
    /// turn reads. Then drop it.
    Repeated(Turn, Recorded),
}

/// The right to change one workspace, until it is committed or dropped. It holds what was true
/// once everyone before it was done, and nothing of that can end before the turn does.
pub(crate) struct Turn {
    write: Write,
    pub(crate) workspace: Uuid,
    pub(crate) account: Uuid,
    pub(crate) membership: Uuid,
    pub(crate) role: Role,
    /// The position that this change gets, if it is recorded.
    pub(crate) next: i64,
}

impl Turn {
    /// For a change that is not in the history, such as to the team. End it with `commit`.
    /// `who` says which roles may make it.
    pub(crate) async fn take(
        db: &Database,
        actor: &WorkspaceContext,
        token: &str,
        who: fn(Role) -> bool,
    ) -> Result<Self, Failure> {
        match Self::open(db, actor, token, who, None).await? {
            Taken::New(turn) => Ok(turn),
            Taken::Repeated(..) => Err(Failure::Unavailable),
        }
    }

    /// For a change that everyone's list follows. End it with `record`.
    pub(crate) async fn take_for(
        db: &Database,
        actor: &WorkspaceContext,
        token: &str,
        who: fn(Role) -> bool,
        operation: &Operation<'_>,
    ) -> Result<Taken, Failure> {
        Self::open(db, actor, token, who, Some(operation)).await
    }

    async fn open(
        db: &Database,
        actor: &WorkspaceContext,
        token: &str,
        who: fn(Role) -> bool,
        operation: Option<&Operation<'_>>,
    ) -> Result<Taken, Failure> {
        let mut write = Write::in_line(db, &actor.workspace_id).await?;
        let limit = write.limit();
        // Wait for whoever has the workspace. No row means no session, and a row without a
        // membership means no access. What else it says may be over once the wait is.
        let waited = sqlx::query!(
            r#"WITH actor AS MATERIALIZED (SELECT * FROM active_membership($1,$2,$3,$4,$5)),
                held AS (SELECT w.id, w.sync_position FROM workspaces w
                    WHERE w.id = (SELECT workspace_id FROM actor) FOR NO KEY UPDATE)
            SELECT actor.session_id AS "session!", actor.membership_id AS "membership?",
                held.id AS "workspace?", held.sync_position AS "position?",
                set_config($6, $7, true) AS longest
            FROM actor LEFT JOIN held ON true"#,
            digest(token),
            actor.actor.instance_id,
            actor.actor.account_id,
            actor.workspace_id,
            actor.membership_id,
            limit,
            LONGEST,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        write.waited();
        let membership = waited.membership.ok_or(Failure::Forbidden)?;

        // A statement of its own, because only a new one sees what was committed during the
        // wait. It holds on to the session and the membership, so neither ends before this.
        let (nothing, nowhere) = (Value::Null, Value::Array(Vec::new()));
        let now = sqlx::query!(
            r#"WITH live AS (SELECT s.account_id FROM sessions s
                    WHERE s.id = $2 AND s.expires_at > clock_timestamp() FOR SHARE),
                member AS (SELECT m.role FROM memberships m WHERE m.id = $3 FOR SHARE)
            SELECT live.account_id AS "account?", member.role AS "role?: Role",
                earlier.position AS "position?", earlier.mark AS "mark?",
                coalesce(earlier.account_id = live.account_id AND earlier.request =
                    CASE WHEN earlier.personal IS NULL THEN $5::jsonb ELSE $8::jsonb END, false) AS "same!",
                holds($1, $6, $7) AS "holds!"
            FROM (SELECT) one LEFT JOIN live ON true LEFT JOIN member ON true
            LEFT JOIN changes earlier ON earlier.workspace_id = $1 AND earlier.operation_id = $4"#,
            waited.workspace,
            waited.session,
            membership,
            operation.map(|o| o.id),
            operation.map_or(&nothing, |o| o.request),
            operation.map_or(&nowhere, |o| o.seen),
            operation.map_or(0, |o| o.version),
            operation.and_then(|o| o.outline),
        )
        .fetch_one(write.db())
        .await?;

        // An ended session is reported before missing access.
        let account = now.account.ok_or(Failure::Unauthorized)?;
        let (Some(workspace), Some(position), Some(role)) =
            (waited.workspace, waited.position, now.role)
        else {
            return Err(Failure::Forbidden);
        };
        if !who(role) {
            return Err(Failure::Forbidden);
        }
        let turn = Self {
            write,
            workspace,
            account,
            membership,
            role,
            next: position + 1,
        };
        if let (Some(position), Some(mark)) = (now.position, now.mark) {
            return if now.same {
                Ok(Taken::Repeated(turn, Recorded { position, mark }))
            } else {
                Err(Failure::OperationReused)
            };
        }
        if !now.holds {
            return Err(Failure::Restored);
        }
        Ok(Taken::New(turn))
    }

    /// Take more time than any other change may. Only for deleting the workspace itself.
    pub(crate) async fn extend(&mut self) -> Result<(), Failure> {
        self.write.extend().await
    }

    /// The only connection that a change may use.
    pub(crate) fn db(&mut self) -> &mut PgConnection {
        self.write.db()
    }

    /// Save a change that is not in the history.
    pub(crate) async fn commit(self) -> Result<(), Failure> {
        self.write.commit().await
    }

    /// Write the change to the history at its position, and save both.
    pub(crate) async fn record(
        mut self,
        operation: &Operation<'_>,
        change: Change<'_>,
    ) -> Result<Recorded, Failure> {
        let (mut block, mut removed, mut arranged, mut named) = (None, None, None, None);
        let (mut request, mut personal, mut personal_block) = (operation.request, None, None);
        match change {
            Change::Block(record) => block = Some(record),
            Change::Removed(id) => removed = Some(id),
            Change::Arranged => arranged = Some(self.membership),
            Change::Named(name) => named = Some(name),
            Change::Personal(id) => {
                (personal, personal_block) = (Some(self.membership), Some(id));
                request = operation.outline.ok_or(Failure::Unavailable)?;
            }
        }
        let mark = sqlx::query_scalar!(
            "WITH counted AS (UPDATE workspaces SET sync_position = $2 WHERE id = $1)
            INSERT INTO changes (workspace_id, position, operation_id, account_id, request,
                block, removed, arranged, named, personal, personal_block)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING mark",
            self.workspace,
            self.next,
            operation.id,
            self.account,
            request,
            block,
            removed,
            arranged,
            named,
            personal,
            personal_block,
        )
        .fetch_one(self.write.db())
        .await?;
        let position = self.next;
        // That was the last statement, so it also proves that the transaction still works.
        self.write.finish().await?;
        Ok(Recorded { position, mark })
    }
}
