//! Example data that is older than its instance. The API saves everything as of now, so afterwards
//! this sets each change to the day it is said to be from, and with it what else has its time.
//!
//! This is the only place that writes to a database directly, and it writes only to the disposable
//! one of this checkout: `Own::open` gives no other, and nothing else here has a connection.
use jiff::civil::Date;
use jiff::{Timestamp, ToSpan};
use snowblocks_cli::{Outcome, Problem};
use snowblocks_server::api::Workspace;
use sqlx::postgres::{PgConnectOptions, PgSslMode};
use sqlx::{Connection, PgConnection, Postgres, Transaction};

use crate::checkout::Checkout;
use crate::doctor::AFRESH;

/// The changes of one workspace that are said to be from before now.
pub(super) struct Past {
    workspace: String,
    /// In the time zone of the workspace.
    today: Date,
    /// The marks of the changes.
    changes: Vec<String>,
    /// When each of them was, as a clock on the wall says it there.
    times: Vec<String>,
}

impl Past {
    pub(super) fn of(place: &Workspace) -> Result<Self, Outcome> {
        let now = Timestamp::now().in_tz(&place.time_zone);
        let today = now.map_err(|error| wrong(&error))?.date();
        Ok(Self {
            workspace: place.id.clone(),
            today,
            changes: Vec::new(),
            times: Vec::new(),
        })
    }

    /// So many days before today, or after it if `ago` is negative, as a field has a day.
    pub(super) fn day(&self, ago: i32) -> Result<String, Outcome> {
        day(self.today, ago)
    }

    /// Remember that this change was so many days ago, at a time such as `10:20`.
    pub(super) fn was(&mut self, mark: String, ago: i32, at: &str) -> Result<(), Outcome> {
        self.times.push(format!("{} {at}", self.day(ago)?));
        self.changes.push(mark);
        Ok(())
    }

    /// Set all of it at once, or nothing. Without a database of our own everything stays as of now.
    pub(super) async fn settle(&self, own: Option<&mut Own>) -> Result<(), Outcome> {
        match own {
            Some(own) => self.set(own).await.map_err(|error| wrong(&error)),
            None => Ok(()),
        }
    }

    async fn set(&self, own: &mut Own) -> Result<(), sqlx::Error> {
        let mut db = own.begin().await?;
        // Nothing was after now, also in the first hours of a day.
        let set = "UPDATE record_changes c
            SET at = least(c.at, said.time::timestamp AT TIME ZONE w.time_zone)
            FROM workspaces w, unnest($2::uuid[], $3::text[]) AS said (mark, time)
            WHERE w.id = $1::uuid AND c.workspace_id = w.id AND c.mark = said.mark";
        #[expect(clippy::disallowed_methods, reason = "the server has no such query")]
        sqlx::query(set)
            .bind(&self.workspace)
            .bind(&self.changes)
            .bind(&self.times)
            .execute(&mut *db)
            .await?;
        for follows in FOLLOWS {
            #[expect(clippy::disallowed_methods, reason = "the server has no such query")]
            sqlx::query(follows)
                .bind(&self.workspace)
                .bind(&self.changes)
                .execute(&mut *db)
                .await?;
        }
        #[expect(clippy::disallowed_methods, reason = "it is no turn")]
        db.commit().await
    }
}

/// What else says when a change was. `$1` is the workspace, and `$2` has the marks of the changes.
const FOLLOWS: [&str; 6] = [
    ENTRIES,
    "UPDATE deal_stays s SET entered_at = c.at FROM record_changes c
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND s.workspace_id = c.workspace_id AND s.revision = c.revision",
    // A rate that somebody typed is of the day on which the deal closed. Both at once, because each
    // of them writes all of the deals.
    "UPDATE deals r SET created_at = coalesce(said.added, r.created_at),
            rate_of = CASE WHEN r.rate IS NOT NULL AND r.rate_by IS DISTINCT FROM 'bank'
                THEN r.closed ELSE r.rate_of END
        FROM (SELECT a.record_id, min(c.at) FILTER (WHERE a.what = 'added') AS added
            FROM record_changes c JOIN changed_records a
                ON a.workspace_id = c.workspace_id AND a.revision = c.revision
            WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            GROUP BY a.record_id) said
        WHERE r.workspace_id = $1::uuid AND r.id = said.record_id",
    "UPDATE companies r SET created_at = c.at FROM record_changes c JOIN changed_records a
            ON a.workspace_id = c.workspace_id AND a.revision = c.revision AND a.what = 'added'
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND r.workspace_id = c.workspace_id AND r.id = a.record_id",
    "UPDATE contacts r SET created_at = c.at FROM record_changes c JOIN changed_records a
            ON a.workspace_id = c.workspace_id AND a.revision = c.revision AND a.what = 'added'
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND r.workspace_id = c.workspace_id AND r.id = a.record_id",
    "UPDATE deal_endings e SET rate_of = e.closed FROM record_changes c
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[]) AND e.rate IS NOT NULL
            AND e.rate_by IS DISTINCT FROM 'bank'
            AND e.workspace_id = c.workspace_id AND e.revision = c.revision",
];

// A task can be part of a deal's change. Only finished tasks have a place in the
// timeline, and the finish is also a field in the history that an undo compares.
// Each example is added once and can be finished or deleted once.
const ENTRIES: &str = "WITH events AS (
        SELECT a.record_id AS id, a.kind, a.what, a.revision, c.at, a.fields
        FROM record_changes c JOIN changed_records a USING (workspace_id, revision)
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND a.kind IN ('task', 'note', 'file')
    ), times AS (
        SELECT id, kind, min(at) FILTER (WHERE what = 'added') AS added,
            min(at) FILTER (WHERE what = 'deleted') AS deleted,
            min(at) FILTER (WHERE fields @> '[{\"field\":\"finished_at\"}]') AS finished
        FROM events GROUP BY id, kind
    ), tasks_set AS (
        UPDATE tasks t SET created_at = s.added, finished_at = s.finished, trashed_at = s.deleted
        FROM times s WHERE t.workspace_id = $1::uuid AND t.id = s.id
    ), steps AS (
        UPDATE entry_about a SET task_created_at = s.added
        FROM times s WHERE a.workspace_id = $1::uuid AND a.task_id = s.id
    ), finishes AS (
        UPDATE changed_records r SET fields = jsonb_set(r.fields,
            ARRAY[(f.n - 1)::text, 'after'], to_jsonb(moment(e.at)))
        FROM events e, jsonb_array_elements(e.fields) WITH ORDINALITY AS f(value, n)
        WHERE r.workspace_id = $1::uuid AND r.record_id = e.id AND r.revision = e.revision
            AND f.value->>'field' = 'finished_at'
    ), notes_set AS (
        UPDATE notes n SET created_at = s.added, trashed_at = s.deleted
        FROM times s WHERE n.workspace_id = $1::uuid AND n.id = s.id
    ), mentions AS (
        UPDATE note_mentions m SET gone_at = e.at
        FROM events e WHERE m.workspace_id = $1::uuid AND m.note_id = e.id AND m.gone_in = e.revision
    ), files_set AS (
        UPDATE files f SET created_at = s.added, trashed_at = s.deleted
        FROM times s WHERE f.workspace_id = $1::uuid AND f.id = s.id
        RETURNING f.content_id, f.created_at
    ), uploads AS (
        UPDATE file_contents b SET sent_at = f.created_at, used_at = f.created_at
        FROM files_set f WHERE b.workspace_id = $1::uuid AND b.id = f.content_id
    )
    UPDATE timeline t SET happened_at = CASE WHEN s.kind = 'task' THEN s.finished ELSE s.added END
    FROM times s WHERE t.workspace_id = $1::uuid AND t.entry_id = s.id";

/// The disposable database of this checkout, while an instance uses it.
pub(super) struct Own {
    db: PgConnection,
    instance: String,
}

impl Own {
    /// None if `instance` uses another one, or if this may be the database of a real one.
    pub(super) async fn open(checkout: &Checkout, instance: &str) -> Result<Option<Self>, Outcome> {
        let (Ok(()), Some(socket)) = (checkout.only_for_development(), checkout.socket()) else {
            return Ok(None);
        };
        if !checkout.holds(instance).await {
            return Ok(None);
        }
        let place = PgConnectOptions::new_without_pgpass()
            .socket(socket)
            .port(5432)
            .username("snowblocks")
            .database("snowblocks")
            .application_name("snowblocks-dev")
            .ssl_mode(PgSslMode::Disable);
        let db = PgConnection::connect_with(&place).await;
        Ok(Some(Self {
            db: db.map_err(|error| wrong(&error))?,
            instance: instance.to_owned(),
        }))
    }

    /// Everything here happens in one of these. Another database can listen in the same place by
    /// now, so each one looks again.
    async fn begin(&mut self) -> Result<Transaction<'_, Postgres>, sqlx::Error> {
        #[expect(clippy::disallowed_methods, reason = "it is no turn")]
        let mut db = self.db.begin().await?;
        let look = "SELECT id::text FROM installation";
        #[expect(clippy::disallowed_methods, reason = "the server has no such query")]
        let there: String = sqlx::query_scalar(look).fetch_one(&mut *db).await?;
        if there == self.instance {
            Ok(db)
        } else {
            Err(sqlx::Error::RowNotFound)
        }
    }

    /// Have PostgreSQL count what is there now, so that it plans the next question right.
    pub(super) async fn count_again(&mut self) -> Result<(), Outcome> {
        #[expect(clippy::disallowed_methods, reason = "it only counts")]
        let counted = sqlx::query("ANALYZE").execute(&mut self.db).await;
        counted.map(|_| ()).map_err(|error| wrong(&error))
    }
}

pub(super) fn day(today: Date, ago: i32) -> Result<String, Outcome> {
    let day = today.checked_sub(ago.days());
    day.map(|day| day.to_string())
        .map_err(|error| wrong(&error))
}

fn wrong(error: &dyn std::error::Error) -> Outcome {
    let message = format!("The example data did not get its days: {error}.");
    Outcome::Unknown(Problem::new("seed_unfinished", message, AFRESH))
}
