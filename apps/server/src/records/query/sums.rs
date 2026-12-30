//! What the records of a list are worth together. A kind says in SQL what one of them is worth, and
//! which of them count is what the list has, so no two places can disagree about a sum.
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};

use serde::Serialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::statement::Statement;
use super::{Query, With};
use crate::platform::Failure;
use crate::records::answer::Record;
use crate::records::field::{Description, Stored};
use crate::records::kind::Kind;

/// How a kind says what its records are worth, in the currency of the workspace. In each piece `r`
/// is the record and `$1` the workspace.
pub(crate) struct Worth {
    /// Rounded to cents. Null if nobody can say it.
    pub(crate) one: &'static str,
    /// How likely that comes, in percent.
    pub(crate) chance: &'static str,
    /// Whether it has a value, also one of which nobody knows the rate.
    pub(crate) valued: &'static str,
    /// The field that says the one times the other. An answer has it for each record, because it
    /// changes with a rate and not with the record.
    pub(crate) expected: &'static Description,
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
#[derive(Debug)]
pub(crate) struct Share {
    pub(crate) count: i64,
    pub(crate) sums: Sums,
    /// The first ones in their order, as many as somebody asked for. Only the first way to split a
    /// list has them.
    pub(in crate::records) cards: Vec<Placed>,
}

#[derive(sqlx::FromRow)]
struct Counted {
    /// The place of the way to split the list.
    cut: i32,
    id: Uuid,
    count: i64,
    #[sqlx(flatten)]
    sums: Sums,
    cards: Vec<Json<Placed>>,
}

/// The ID of a record with what orders it in the list.
pub(in crate::records) type Placed = (Uuid, Vec<Option<String>>);

/// What each record is worth in the currency of the workspace, by its ID.
pub(crate) type Each = BTreeMap<String, String>;

/// The same with what is expected of each, as the value of a field.
#[derive(Default)]
pub(in crate::records) struct Valued {
    pub(in crate::records) each: Each,
    expected: HashMap<Uuid, (&'static str, Value)>,
}
impl Valued {
    pub(in crate::records) fn extend(&mut self, other: Self) {
        self.each.extend(other.each);
        self.expected.extend(other.expected);
    }

    /// The record with what is expected of it.
    pub(in crate::records) fn on(&self, record: Record) -> Record {
        match self.expected.get(&record.id()) {
            Some((field, value)) => record.with(field, value.clone()),
            None => record,
        }
    }
}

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
        let mut all = self.found_with(workspace, With::Worth(&worth))?;
        all.sql("SELECT ");
        add_up(&mut all);
        Ok(Some(
            all.build_query_as().persistent(false).fetch_one(db).await?,
        ))
    }

    /// The same for each of these parts of a list, also one without a record. It has the parts of each
    /// way to split it, in their order.
    pub(in crate::records) async fn parts(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        parts: Vec<Vec<Uuid>>,
        first: i64,
    ) -> Result<Vec<HashMap<Uuid, Share>>, Failure> {
        let worth = self.kind.worth().ok_or(Failure::InvalidRequest)?;
        let mut all = Statement::new(workspace);
        let ordered = if self.plain {
            // Looking for them twice takes less than keeping them, and a sum needs no order.
            all.sql(", found AS NOT MATERIALIZED (");
            self.rows_with(&mut all, With::Worth(&worth))?;
            all.sql("), ordered AS NOT MATERIALIZED (");
            self.rows_with(&mut all, With::Keys)?;
            all.sql(") ");
            "ordered"
        } else {
            all = self.found_with(workspace, With::Board(&worth))?;
            "found"
        };
        let mut found: Vec<_> = parts.iter().map(|_| HashMap::new()).collect();
        for (at, of) in parts.into_iter().enumerate() {
            all.sql(if at == 0 {
                "SELECT "
            } else {
                " UNION ALL SELECT "
            });
            all.at(at).sql(" AS cut, g.id, count(s.part").at(at);
            all.sql(") AS count, ");
            if at == 0 {
                // Finding the first ones of a part takes less than sorting all of it.
                all.sql("ARRAY(SELECT json_build_array(f.id, ");
                self.keys(&mut all, "f");
                all.sql(") FROM ")
                    .sql(ordered)
                    .sql(" f WHERE f.part0 = g.id");
                self.in_order(&mut all, "f");
                all.sql(" LIMIT ").bind(first).sql(")");
            } else {
                all.sql("ARRAY[]::json[]");
            }
            all.sql(" AS cards, ");
            add_up(&mut all);
            all.sql(" RIGHT JOIN unnest(").bind(of);
            all.sql(") g (id) ON g.id = s.part").at(at);
            all.sql(" GROUP BY g.id");
        }
        let rows: Vec<Counted> = all.build_query_as().persistent(false).fetch_all(db).await?;
        for Counted {
            cut,
            id,
            count,
            sums,
            cards,
        } in rows
        {
            let found = usize::try_from(cut).ok().and_then(|at| found.get_mut(at));
            let found = found.ok_or(Failure::Unavailable)?;
            let cards = cards.into_iter().map(|Json(card)| card).collect();
            found.insert(id, Share { count, sums, cards });
        }
        Ok(found)
    }

    /// How many records each part of a list has that is split once. A part without any is left out.
    pub(in crate::records) async fn counts(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
    ) -> Result<HashMap<Uuid, i64>, Failure> {
        let mut all = self.found_with(workspace, With::Parts)?;
        all.sql("SELECT part0, count(*) FROM found WHERE part0 IS NOT NULL GROUP BY part0");
        let rows: Vec<_> = all.build_query_as().persistent(false).fetch_all(db).await?;
        Ok(rows.into_iter().collect())
    }
}

/// Everything of `Sums`, of the records in `found` as `s`.
fn add_up(all: &mut Statement) {
    // Each is rounded before it is added, so the parts always make up the whole.
    all.sql(
        "(SELECT w.currency FROM workspaces w WHERE w.id = $1) AS currency,
            amount(coalesce(sum(s.one), 0)) AS total,
            amount(coalesce(sum(round(s.one * s.chance / 100, 2)), 0)) AS expected,
            count(*) FILTER (WHERE s.valued AND s.one IS NULL) AS without_rate FROM found s",
    );
}

/// What each of these is worth. Those of which nobody can say it are left out.
pub(in crate::records) async fn each(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
) -> Result<Valued, Failure> {
    let Some(worth) = kind.worth().filter(|_| !ids.is_empty()) else {
        return Ok(Valued::default());
    };
    let Description {
        key: Cow::Borrowed(field),
        stored: Stored::Elsewhere(expected),
        ..
    } = worth.expected
    else {
        return Err(Failure::Unavailable);
    };
    let mut all = Statement::new(workspace);
    all.sql("SELECT r.id, amount(").sql(worth.one);
    all.sql("), amount(").sql(expected.value);
    all.sql("), (SELECT w.currency FROM workspaces w WHERE w.id = $1) FROM ")
        .sql(kind.table().name)
        .sql(" r");
    all.sql(" WHERE r.workspace_id = $1 AND r.id = ANY(")
        .bind(ids);
    all.sql(") AND (").sql(worth.one).sql(") IS NOT NULL");
    let rows: Vec<(Uuid, String, Option<String>, String)> =
        all.build_query_as().fetch_all(db).await?;
    let mut valued = Valued::default();
    for (id, one, expected, currency) in rows {
        valued.each.insert(id.to_string(), one);
        if let Some(all) = expected {
            let value = json!({ "once": all, "currency": currency, "total": all });
            valued.expected.insert(id, (field, value));
        }
    }
    Ok(valued)
}
