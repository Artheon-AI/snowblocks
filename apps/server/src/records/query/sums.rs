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
use crate::records::field::{Description, Made, Stored, Type};
use crate::records::kind::{Kind, Loaded, Row};

/// How a kind says what its records are worth, in the currency of the workspace. In each piece `r`
/// is the record and `$1` the workspace.
pub(crate) struct Worth {
    /// Rounded to cents. Null if nobody can say it.
    pub(crate) one: &'static str,
    /// Joins needed only for a sum of expected values.
    pub(crate) joins: &'static str,
    /// How likely that comes, in percent.
    pub(crate) chance: &'static str,
    /// Whether it has a value, also one of which nobody knows the rate.
    pub(crate) valued: &'static str,
}

/// What a list adds up of a kind that is worth nothing itself, such as the open deals of companies.
pub(crate) struct Adds {
    /// An amount that is worked out on reading, in the currency of the workspace.
    pub(crate) field: &'static Description,
    /// How many are left out of it for a record, because nobody knows a rate for their currency.
    /// The joins of the field have it.
    pub(crate) without_rate: &'static str,
}

impl Adds {
    /// The kind whose records it adds up.
    pub(in crate::records) fn reads(&self) -> Option<&'static str> {
        match self.field.stored {
            Stored::Elsewhere(at) => at.reads,
            _ => None,
        }
    }
}

/// The rest of `Sums`, by what each record in `found` as `s` is worth or by what it adds.
const BY_WORTH: &str = "amount(coalesce(sum(CASE s.chance
        WHEN 100 THEN s.one WHEN 0 THEN 0 ELSE round(s.one * s.chance * 0.01, 2) END), 0)) AS expected,
    count(*) FILTER (WHERE s.valued AND s.one IS NULL) AS without_rate";
const BY_AMOUNT: &str =
    "NULL AS expected, coalesce(sum(s.without_rate), 0)::bigint AS without_rate";

/// What all records of a list are worth together, in the currency of the workspace.
#[derive(Debug, PartialEq, Serialize, sqlx::FromRow, ToSchema)]
#[schema(as = RecordSums)]
pub(crate) struct Sums {
    currency: String,
    /// An exact text, such as `15900.50`.
    total: String,
    /// What each is worth times the chance that it comes. Only of records that have a chance.
    #[serde(skip_serializing_if = "Option::is_none")]
    expected: Option<String>,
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

/// The same with the amounts that an answer works out for each, by the field that says them. They
/// change with a rate or with another record, and not with this one.
#[derive(Default)]
pub(in crate::records) struct Valued {
    pub(in crate::records) each: Each,
    worked_out: HashMap<Uuid, Vec<(&'static str, Value)>>,
}
impl Valued {
    pub(in crate::records) fn extend(&mut self, other: Self) {
        self.each.extend(other.each);
        self.worked_out.extend(other.worked_out);
    }

    /// The record with those amounts.
    pub(in crate::records) fn on(&self, record: Record) -> Record {
        let all = self.worked_out.get(&record.id()).into_iter().flatten();
        all.fold(record, |record, (field, value)| {
            record.with(field, value.clone())
        })
    }
}

impl Query<'_> {
    /// None for a kind of which a list adds up nothing.
    pub(in crate::records) async fn sums(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
    ) -> Result<Option<Sums>, Failure> {
        let (worth, adds) = (self.kind.worth(), self.kind.adds());
        let (with, rest) = match (&worth, &adds) {
            (Some(worth), _) => (With::Worth(worth), BY_WORTH),
            (None, Some(adds)) => (With::Adds(adds.field, Some(adds.without_rate)), BY_AMOUNT),
            (None, None) => return Ok(None),
        };
        let mut all = self.found_with(workspace, with)?;
        all.sql("SELECT ");
        add_up(&mut all, rest);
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
                // Limit before building JSON. The sort can see thousands of rows per card.
                all.sql("ARRAY(SELECT json_build_array(f.id, ");
                self.keys(&mut all, "f");
                all.sql(") FROM (SELECT * FROM ")
                    .sql(ordered)
                    .sql(" f WHERE f.part0 = g.id");
                self.in_order(&mut all, "f");
                all.sql(" LIMIT ").bind(first).sql(") f)");
            } else {
                all.sql("ARRAY[]::json[]");
            }
            all.sql(" AS cards, ");
            add_up(&mut all, BY_WORTH);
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

    /// The IDs of all of them, in no order.
    pub(in crate::records) async fn every(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
    ) -> Result<Vec<Uuid>, Failure> {
        let mut all = self.found_with(workspace, With::Parts)?;
        all.sql("SELECT ARRAY(SELECT id FROM found)");
        let (ids,) = all.build_query_as().persistent(false).fetch_one(db).await?;
        Ok(ids)
    }

    /// Count one column at a time so even a broad filter can use the covering index.
    pub(in crate::records) async fn counts(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        columns: Vec<Uuid>,
    ) -> Result<HashMap<Uuid, i64>, Failure> {
        let mut all = self.found_with(workspace, With::Parts)?;
        all.sql("SELECT g.id, (SELECT count(*) FROM found WHERE part0 = g.id) FROM unnest(")
            .bind(columns)
            .sql(") g(id)");
        let rows: Vec<_> = all.build_query_as().persistent(false).fetch_all(db).await?;
        Ok(rows.into_iter().collect())
    }
}

/// Everything of `Sums`, of the records in `found` as `s`.
fn add_up(all: &mut Statement, rest: &'static str) {
    // Each is rounded before it is added, so the parts always make up the whole.
    all.sql(
        "(SELECT w.currency FROM workspaces w WHERE w.id = $1) AS currency,
            amount(coalesce(sum(s.one), 0)) AS total, ",
    );
    // What one is worth is added up in several ways, and PostgreSQL works it out for each of them unless
    // it has to finish these first.
    all.sql(rest).sql(" FROM (SELECT * FROM found OFFSET 0) s");
}

/// What these are worth together, whatever list they are in. None for a kind that has no value.
pub(in crate::records) async fn together(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
) -> Result<Option<Sums>, Failure> {
    let Some(worth) = kind.worth() else {
        return Ok(None);
    };
    let mut all = Statement::new(workspace);
    all.sql(", found AS (SELECT ").sql(worth.one);
    all.sql(" AS one, ").sql(worth.chance);
    all.sql(" AS chance, ").sql(worth.valued);
    all.sql(" AS valued FROM ")
        .sql(kind.table().name)
        .sql(" r")
        .sql(worth.joins);
    all.sql(" WHERE r.workspace_id = $1 AND r.id = ANY(")
        .bind(ids)
        .sql(")) SELECT ");
    add_up(&mut all, BY_WORTH);
    Ok(Some(all.build_query_as().fetch_one(db).await?))
}

/// The ID of a record, what it is worth, the currency of the workspace, and what is worked out in
/// the order of the fields.
type Amounts = (
    Uuid,
    Option<String>,
    String,
    Vec<Option<String>>,
    Option<Json<Row>>,
);

/// What each of these is worth, and the amounts that are worked out for it.
pub(in crate::records) async fn each(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
) -> Result<Valued, Failure> {
    Ok(read(db, workspace, kind, ids, false).await?.1)
}

/// Read the cards and their amounts together. A list has already read its
/// records, but a board has only their IDs at this point.
pub(in crate::records) async fn cards(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
) -> Result<(Vec<Loaded>, Valued), Failure> {
    read(db, workspace, kind, ids, true).await
}

async fn read(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
    ids: Vec<Uuid>,
    cards: bool,
) -> Result<(Vec<Loaded>, Valued), Failure> {
    let worth = kind.worth();
    let worked_out = kind.fields().iter().filter_map(|field| match field {
        Description {
            key: Cow::Borrowed(key),
            is: Type::Money { .. },
            made: Some(Made::Read),
            stored: Stored::Elsewhere(at),
            ..
        } => Some((*key, at.of_few.unwrap_or(at.value))),
        _ => None,
    });
    let worked_out: Vec<_> = worked_out.collect();
    if ids.is_empty() || !cards && worth.is_none() && worked_out.is_empty() {
        return Ok((Vec::new(), Valued::default()));
    }
    let mut all = Statement::new(workspace);
    all.sql("SELECT r.id, amount(")
        .sql(worth.map_or("NULL", |worth| worth.one));
    all.sql("), (SELECT w.currency FROM workspaces w WHERE w.id = $1), ARRAY[");
    for (at, (_, value)) in worked_out.iter().enumerate() {
        all.sql(if at == 0 { "amount(" } else { ", amount(" });
        all.sql(value).sql(")");
    }
    let table = kind.table();
    all.sql("]::text[], ")
        .sql(if cards { "row" } else { "NULL::json" });
    all.sql(" FROM ").sql(table.name).sql(" r");
    if cards {
        all.sql(" CROSS JOIN LATERAL ")
            .sql(table.row)
            .sql("(r) row");
    }
    all.sql(" WHERE r.workspace_id = $1 AND r.id = ANY(")
        .bind(ids)
        .sql(")");
    let rows: Vec<Amounts> = all.build_query_as().fetch_all(db).await?;
    let mut records = Vec::new();
    let mut valued = Valued::default();
    for (id, one, currency, amounts, row) in rows {
        if let Some(Json(row)) = row {
            records.push(row.loaded(kind.fields()));
        }
        valued.each.extend(one.map(|one| (id.to_string(), one)));
        let amounts = worked_out.iter().zip(amounts);
        let amounts = amounts.filter_map(|(&(field, _), all)| {
            let value = json!({ "once": all.as_ref()?, "currency": currency, "total": all });
            Some((field, value))
        });
        valued.worked_out.insert(id, amounts.collect());
    }
    Ok((records, valued))
}
