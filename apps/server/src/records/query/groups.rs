//! A page of headings. Group the same rows the list would show, before its
//! cursor and without sorting the records. A heading's value opens that group.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, types::Json};
use utoipa::ToSchema;
use uuid::Uuid;

use super::{
    Cursor, Description, Failure, Fields, Fits, Kind, Operator, Query, Shape, Statement, Stored,
    Test, Type, With, kept, listed,
};
use crate::records::{Path, own::OwnType};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
#[schema(as=RecordGroupValue)]
pub(crate) struct Within {
    /// The heading's value, including null for the group with no value.
    value: Value,
}

#[derive(Serialize, ToSchema)]
#[schema(as=RecordGroup)]
pub(crate) struct Head {
    value: Value,
    name: String,
    count: i64,
    sums: BTreeMap<String, Sum>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[schema(as=RecordGroupSum)]
struct Sum {
    total: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    currency: Option<String>,
    without_rate: i64,
}

pub(in crate::records) struct Groups<'a> {
    path: Option<&'static Path>,
    link: Option<&'static Path>,
    field: &'a Description,
    is: &'a Type,
    sums: Vec<&'a Description>,
    kind: &'static dyn Kind,
}

impl<'a> Groups<'a> {
    pub(in crate::records) fn read(
        kind: &'static dyn Kind,
        shape: &'a Shape,
        key: &str,
        sums: &[String],
    ) -> Result<Self, Failure> {
        let fields = Fields {
            kind,
            all: shape.of(kind),
            shape: Some(shape),
        };
        let (path, all, field) = fields.find(key)?;
        let is = kept(all, field);
        let link = match is {
            Type::Link(link) if path.is_none() && !link.by_day => kind
                .paths()
                .iter()
                .find(|p| p.many.is_none() && Some(p.kind.name()) == link.only()),
            _ => None,
        };
        let allowed = match is {
            Type::Choice { .. } | Type::Person { .. } | Type::YesNo => true,
            Type::Number => matches!(field.stored,Stored::Own(own) if own.of==OwnType::Rating),
            Type::Link(_) => link.is_some(),
            _ => false,
        };
        if !allowed
            || field.most.is_some()
            || path.is_some_and(|p| p.many.is_some())
            || sums.len() > 100
        {
            return Err(Failure::InvalidRequest);
        }
        let mut adding = Vec::new();
        for key in sums {
            let field = listed(fields.all, key).ok_or(Failure::InvalidRequest)?;
            if !matches!(
                field.is,
                Type::Count | Type::Number | Type::Money { .. } | Type::Days
            ) || adding
                .iter()
                .any(|other: &&Description| other.key == field.key)
            {
                return Err(Failure::InvalidRequest);
            }
            adding.push(field);
        }
        Ok(Self {
            path,
            link,
            field,
            is,
            sums: adding,
            kind,
        })
    }

    pub(in crate::records) fn restrict(
        &self,
        query: &mut Query<'a>,
        within: &Within,
    ) -> Result<(), Failure> {
        let test = match (&within.value, self.is) {
            (Value::Null, _) => Test::Empty,
            (value, Type::Number) => Test::Rating(
                value
                    .as_i64()
                    .filter(|n| (1..=5).contains(n))
                    .ok_or(Failure::InvalidRequest)?,
            ),
            (value, is) => Test::read(is, Operator::Is, value)
                .filter(|_| !value.is_array())
                .ok_or(Failure::InvalidRequest)?,
        };
        query.conditions.push(Fits {
            field: self.field,
            path: self.path,
            is: self.is,
            test,
            or_empty: false,
        });
        Ok(())
    }

    pub(in crate::records) fn uses_today(&self) -> bool {
        self.sums.iter().any(|field| matches!(field.is, Type::Days))
    }

    pub(super) fn local(&self) -> impl Iterator<Item = &'a Description> + '_ {
        self.sums
            .iter()
            .copied()
            .chain((self.path.is_none() && self.link.is_none()).then_some(self.field))
    }

    pub(super) fn columns(&self, all: &mut Statement) -> Result<(), Failure> {
        all.sql(", ");
        if self.path.is_some() {
            all.sql("group_link.key");
        } else if let Some(link) = self.link {
            all.sql(link.local);
        } else {
            all.value(self.field)?;
        }
        all.sql(" AS part");
        let adds = self.kind.adds();
        for (at, field) in self.sums.iter().enumerate() {
            let missing = adds
                .as_ref()
                .filter(|add| add.field.key == field.key)
                .map(|add| add.without_rate);
            all.summand(field, missing, Some(at))?;
        }
        Ok(())
    }

    pub(super) fn join(&self, all: &mut Statement) -> Result<(), Failure> {
        if let Some(path) = self.path {
            all.sql(" LEFT JOIN (SELECT r.id, ");
            let typed = std::mem::replace(&mut all.typed, "r.");
            all.value(self.field)?.sql(" AS key");
            path.from(all, self.field, true);
            all.sql(
                " WHERE r.workspace_id=$1 AND r.trashed_at IS NULL) group_link ON group_link.id = ",
            )
            .sql(path.local);
            all.typed = typed;
        }
        Ok(())
    }

    fn aggregate(&self, all: &mut Statement, query: &Query<'_>) {
        all.sql(", totals AS (SELECT part, count(*) AS n");
        for at in 0..self.sums.len() {
            all.sql(", sum(one")
                .at(at)
                .sql(") AS total")
                .at(at)
                .sql(", sum(without_rate")
                .at(at)
                .sql(") AS missing")
                .at(at);
        }
        all.sql(" FROM found GROUP BY part)");
        if let Some(link) = self.link {
            // Look up each company once. All links to the trash, and records
            // with no link, belong to the same group.
            all.sql(", visible AS (SELECT k.id AS part, k.name, sum(n)::bigint AS n");
            for at in 0..self.sums.len() {
                all.sql(", sum(total")
                    .at(at)
                    .sql(") AS total")
                    .at(at)
                    .sql(", sum(missing")
                    .at(at)
                    .sql(") AS missing")
                    .at(at);
            }
            all.sql(" FROM totals t LEFT JOIN typed_")
                .sql(link.kind.table().name)
                .sql(" k ON k.workspace_id=$1 AND k.id=t.part AND k.trashed_at IS NULL GROUP BY k.id,k.name)");
        }
        all.sql(", heads AS (SELECT t.*, ");
        if query.takes_all() && !query.trash {
            query.total(all);
        } else {
            all.sql("sum(n) OVER ()::bigint");
        }
        all.sql(" AS records, ");
    }

    // Only the distinct values need a name. The final ID breaks ties between
    // names, also when the neutral collation considers two spellings equal.
    fn ordered(&self, all: &mut Statement) -> Result<(), Failure> {
        let no = format!("No {}", self.field.name.to_lowercase());
        match self.is {
            Type::Choice { list, .. } => {
                all.sql("o.name, row_number() OVER (ORDER BY o.place,o.id)::int AS priority, '' AS label FROM totals t LEFT JOIN record_options o ON o.workspace_id=$1 AND o.id=part AND o.list=").bind(list.to_string());
            }
            Type::Person { .. } => {
                all.sql("a.name, coalesce(array_position(ARRAY['owner','admin','editor','viewer'], m.role),5) AS priority,
                    lower(a.username) AS label FROM totals t LEFT JOIN accounts a ON a.id=part
                    LEFT JOIN memberships m ON m.workspace_id=$1 AND m.account_id=part");
            }
            Type::Number => {
                all.sql("part::int::text || ' of 5' AS name, -part::int AS priority, '' AS label FROM totals t");
            }
            Type::YesNo => {
                all.sql("CASE WHEN part THEN ")
                    .bind(self.field.name.to_string())
                    .sql(" WHEN NOT part THEN ")
                    .bind(format!("Not {}", self.field.name.to_lowercase()))
                    .sql(" END AS name, -part::int AS priority, '' AS label FROM totals t");
            }
            Type::Link(_) => {
                all.sql("0 AS priority, t.name AS label FROM visible t");
            }
            _ => return Err(Failure::InvalidRequest),
        }
        all.sql("), named_heads AS (SELECT h.*, coalesce(name,").bind(no)
            .sql(") AS title, coalesce(priority,0) AS position, coalesce(label,'') COLLATE neutral AS alpha, coalesce(part::text,'') COLLATE \"C\" AS tie FROM heads h)");
        Ok(())
    }

    fn answer(&self, all: &mut Statement) {
        all.sql(" SELECT coalesce(to_jsonb(part),'null'::jsonb) AS value, title, n, records, position, alpha, tie, ARRAY[");
        for (at, field) in self.sums.iter().enumerate() {
            if at > 0 {
                all.sql(", ");
            }
            all.sql("json_build_object('total', ");
            if matches!(field.is, Type::Money { .. }) {
                all.sql("amount(coalesce(total")
                    .at(at)
                    .sql(",0)), 'currency', (SELECT currency FROM workspaces WHERE id=$1)");
            } else {
                all.sql("trim_scale(coalesce(total")
                    .at(at)
                    .sql(",0)::numeric)::text");
            }
            all.sql(", 'without_rate', coalesce(missing")
                .at(at)
                .sql(",0))");
        }
        all.sql("]::json[] AS sums FROM named_heads");
    }
}

#[derive(FromRow)]
struct Counted {
    value: Json<Value>,
    title: String,
    n: i64,
    records: i64,
    position: i32,
    alpha: String,
    tie: String,
    sums: Vec<Json<Sum>>,
}

pub(in crate::records) struct Page {
    pub(in crate::records) count: i64,
    pub(in crate::records) groups: Vec<Head>,
    pub(in crate::records) next: Option<String>,
    pub(in crate::records) depends_on: Vec<&'static str>,
}

impl Query<'_> {
    pub(in crate::records) async fn heads(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        groups: &Groups<'_>,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<Page, Failure> {
        let mut all = self.found_with(workspace, With::Groups(groups))?;
        groups.aggregate(&mut all, self);
        groups.ordered(&mut all)?;
        groups.answer(&mut all);
        let prefix = groups.path.map_or("", |p| p.name);
        let key = format!("group:{prefix}.{}", groups.field.key);
        if let Some(cursor) = from {
            let [
                Value::String(name),
                priority,
                Value::String(alpha),
                Value::String(tie),
            ] = &cursor.values[..]
            else {
                return Err(Failure::InvalidRequest);
            };
            if name != &key {
                return Err(Failure::InvalidRequest);
            }
            let priority = priority.as_i64().ok_or(Failure::InvalidRequest)?;
            all.sql(" WHERE (part IS NULL, position, alpha, tie) > (false, ")
                .bind(priority)
                .sql(", ")
                .bind(alpha.clone())
                .sql(", ")
                .bind(tie.clone())
                .sql(")");
        }
        all.sql(" ORDER BY part IS NULL, position, alpha, tie LIMIT ")
            .bind(limit + 1);
        let mut rows: Vec<Counted> = all.build_query_as().persistent(false).fetch_all(db).await?;
        let count = rows.first().map_or(0, |row| row.records);
        let limit = usize::try_from(limit).map_err(|_| Failure::InvalidRequest)?;
        let next = if rows.len() > limit {
            rows.truncate(limit);
            let last = rows.last().ok_or(Failure::InvalidRequest)?;
            Some(
                Cursor {
                    values: vec![
                        key.into(),
                        json!(last.position),
                        last.alpha.clone().into(),
                        last.tie.clone().into(),
                    ],
                    id: Uuid::nil(),
                }
                .text()?,
            )
        } else {
            None
        };
        let heads = rows
            .into_iter()
            .map(|one| {
                let sums = groups
                    .sums
                    .iter()
                    .zip(one.sums)
                    .map(|(field, sum)| (field.key.to_string(), sum.0))
                    .collect();
                Head {
                    value: one.value.0,
                    name: one.title,
                    count: one.n,
                    sums,
                }
            })
            .collect();
        let mut depends_on = self.depends_on();
        if let Some(path) = groups.path.or(groups.link) {
            depends_on.push(path.kind.name());
        }
        for field in groups.sums.iter().copied().chain([groups.field]) {
            if let Stored::Elsewhere(at) = field.stored {
                depends_on.extend(at.reads);
            }
        }
        depends_on.sort_unstable();
        depends_on.dedup();
        Ok(Page {
            count,
            groups: heads,
            next,
            depends_on,
        })
    }
}
