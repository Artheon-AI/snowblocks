//! What the records of a list are worth together. A kind says in SQL what one of them is worth, and
//! which of them count is what the list has, so no two places can disagree about a sum.
use std::collections::BTreeMap;

use serde::Serialize;
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::Query;
use super::statement::Statement;
use crate::platform::Failure;
use crate::records::kind::Kind;

/// How a kind says what its records are worth, in the currency of the workspace. In each piece `r`
/// is the record and `$1` the workspace.
pub(crate) struct Worth {
    pub(crate) joins: &'static [&'static str],
    /// Rounded to cents. Null if nobody can say it.
    pub(crate) one: &'static str,
    /// How likely that comes, in percent.
    pub(crate) chance: &'static str,
    /// Whether it has a value, also one of which nobody knows the rate.
    pub(crate) valued: &'static str,
}

/// What all records of a list are worth together, in the currency of the workspace.
#[derive(Debug, Serialize, sqlx::FromRow, ToSchema)]
#[schema(as = RecordSums)]
pub(crate) struct Sums {
    currency: String,
    /// An exact text, such as `15900.50`.
    total: String,
    /// What each is worth times the chance that it comes.
    expected: String,
    /// How many are left out, because nobody knows a rate for their currency.
    without_rate: i64,
}

/// How many records a part of a list has, and what they are worth together.
#[derive(Debug, sqlx::FromRow)]
pub(crate) struct Share {
    pub(crate) id: Uuid,
    pub(crate) count: i64,
    #[sqlx(flatten)]
    pub(crate) sums: Sums,
}

/// What each record is worth in the currency of the workspace, by its ID.
pub(crate) type Each = BTreeMap<String, String>;

impl Query<'_> {
    /// None for a kind that is worth nothing.
    pub(in crate::records) async fn sums(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
    ) -> Result<Option<Sums>, Failure> {
        let Some(worth) = self.kind.worth() else {
            return Ok(None);
        };
        let mut all = self.found(workspace)?;
        all.sql("SELECT ");
        self.add_up(&mut all, &worth);
        Ok(Some(
            all.build_query_as().persistent(false).fetch_one(db).await?,
        ))
    }

    /// The same for each of these parts of a list that is split, also one without a record.
    pub(in crate::records) async fn parts(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        parts: Vec<Uuid>,
    ) -> Result<Vec<Share>, Failure> {
        let worth = self.kind.worth().ok_or(Failure::InvalidRequest)?;
        let mut all = self.found(workspace)?;
        all.sql("SELECT g.id, count(s.part) AS count, ");
        self.add_up(&mut all, &worth);
        all.sql(" RIGHT JOIN unnest(").bind(parts);
        all.sql(") g (id) ON g.id = s.part GROUP BY g.id");
        Ok(all.build_query_as().persistent(false).fetch_all(db).await?)
    }

    /// Everything of `Sums`, and as `s` the records that count.
    fn add_up(&self, all: &mut Statement, worth: &Worth) {
        // Each is rounded before it is added, so the parts always make up the whole.
        all.sql(
            "(SELECT w.currency FROM workspaces w WHERE w.id = $1) AS currency,
                amount(coalesce(sum(s.one), 0)) AS total,
                amount(coalesce(sum(round(s.one * s.chance / 100, 2)), 0)) AS expected,
                count(*) FILTER (WHERE s.valued AND s.one IS NULL) AS without_rate FROM (SELECT ",
        );
        all.sql(worth.one).sql(" AS one, ").sql(worth.chance);
        all.sql(" AS chance, ").sql(worth.valued);
        if self.split.is_some() {
            all.sql(" AS valued, f.part");
        } else {
            all.sql(" AS valued");
        }
        all.sql(" FROM found f JOIN ").sql(self.kind.table().name);
        all.sql(" r ON r.workspace_id = $1 AND r.id = f.id");
        for join in worth.joins {
            all.sql(" ").sql(join);
        }
        all.sql(") s");
    }
}

/// What each of these is worth. Those of which nobody can say it are left out.
pub(in crate::records) async fn each(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
) -> Result<Each, Failure> {
    let Some(worth) = kind.worth().filter(|_| !ids.is_empty()) else {
        return Ok(Each::new());
    };
    let mut all = Statement::new(workspace);
    all.sql("SELECT r.id::text, amount(").sql(worth.one);
    all.sql(") FROM ").sql(kind.table().name).sql(" r");
    for join in worth.joins {
        all.sql(" ").sql(join);
    }
    all.sql(" WHERE r.workspace_id = $1 AND r.id = ANY(")
        .bind(ids);
    all.sql(") AND (").sql(worth.one).sql(") IS NOT NULL");
    let rows: Vec<(String, String)> = all.build_query_as().fetch_all(db).await?;
    Ok(rows.into_iter().collect())
}
