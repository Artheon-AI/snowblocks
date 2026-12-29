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
    "UPDATE deal_stays s SET entered_at = c.at FROM record_changes c
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND s.workspace_id = c.workspace_id AND s.revision = c.revision",
    "UPDATE deals r SET created_at = c.at FROM record_changes c JOIN changed_records a
            ON a.workspace_id = c.workspace_id AND a.revision = c.revision AND a.what = 'added'
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND r.workspace_id = c.workspace_id AND r.id = a.record_id",
    "UPDATE companies r SET created_at = c.at FROM record_changes c JOIN changed_records a
            ON a.workspace_id = c.workspace_id AND a.revision = c.revision AND a.what = 'added'
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND r.workspace_id = c.workspace_id AND r.id = a.record_id",
    "UPDATE contacts r SET created_at = c.at FROM record_changes c JOIN changed_records a
            ON a.workspace_id = c.workspace_id AND a.revision = c.revision AND a.what = 'added'
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[])
            AND r.workspace_id = c.workspace_id AND r.id = a.record_id",
    // A rate that somebody typed is of the day on which the deal closed.
    "UPDATE deals d SET rate_of = d.closed
        WHERE d.workspace_id = $1::uuid AND d.rate IS NOT NULL
            AND d.rate_by IS DISTINCT FROM 'bank' AND EXISTS (SELECT FROM changed_records a
                JOIN record_changes c ON c.workspace_id = a.workspace_id AND c.revision = a.revision
                WHERE a.workspace_id = d.workspace_id AND a.record_id = d.id
                    AND c.mark = ANY($2::uuid[]))",
    "UPDATE deal_endings e SET rate_of = e.closed FROM record_changes c
        WHERE c.workspace_id = $1::uuid AND c.mark = ANY($2::uuid[]) AND e.rate IS NOT NULL
            AND e.rate_by IS DISTINCT FROM 'bank'
            AND e.workspace_id = c.workspace_id AND e.revision = c.revision",
];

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
