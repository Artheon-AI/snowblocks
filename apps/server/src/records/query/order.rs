//! In which order a list has its records, and where it goes on.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::Query;
use super::statement::{Day, Has, Statement};
use crate::platform::Failure;
use crate::records::cursor::Cursor;
use crate::records::field::{Choice, Description, Stored, Type};

/// In which order.
#[derive(Clone, Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Sort {
    /// `name`, a field of the kind or a part of one. Those that say nothing there come last.
    pub(super) field: String,
    #[serde(default)]
    pub(super) descending: bool,
}

impl Sort {
    pub(crate) fn new(field: &str, descending: bool) -> Self {
        Self {
            field: field.to_owned(),
            descending,
        }
    }
}

/// One field that a list sorts by.
pub(super) struct By<'a> {
    pub(super) path: Option<&'static crate::records::Path>,
    pub(super) field: &'a Description,
    pub(super) is: &'a Type,
    pub(super) descending: bool,
}

/// How many records of a list are before today, today, later and without a day. In a list that this
/// day orders they stand in this order, so the numbers also say where each part begins.
#[derive(Debug, Serialize, sqlx::FromRow, ToSchema)]
#[schema(as = RecordDays)]
pub(crate) struct Days {
    before: i64,
    today: i64,
    after: i64,
    without: i64,
}

impl Days {
    pub(super) const fn total(&self) -> i64 {
        self.before + self.today + self.after + self.without
    }
}

/// A part of a list, with where it goes on.
pub(in crate::records) struct Listed<T> {
    pub(in crate::records) rows: Vec<T>,
    pub(in crate::records) next: Option<Cursor>,
}

/// What a list sorts by has one of these types. It says how the key comes back from a cursor.
fn cast(field: &Description, is: &Type) -> &'static str {
    match is {
        Type::Link(link) if link.by_day => "::date",
        Type::Text { .. }
        | Type::Profile { .. }
        | Type::Website
        | Type::Person { .. }
        | Type::Link(_)
        | Type::MainOf(_) => "::text COLLATE neutral",
        Type::Date { .. } if field.date().is_some() || matches!(field.stored, Stored::Own(_)) => {
            "::date"
        }
        Type::Email | Type::Phone | Type::Domain | Type::Date { .. } => "::text COLLATE \"C\"",
        Type::YesNo => "::boolean",
        Type::Choice { .. } if field.most.is_some() => "::text COLLATE neutral",
        Type::Count => "::bigint",
        Type::Number | Type::Money { .. } => "::numeric",
        Type::Choice { .. } | Type::Days => "::int",
        Type::Moment => "::timestamptz",
    }
}

impl By<'_> {
    /// A cursor carries days as text. Convert each to a date once, as in a filter.
    fn cursor_key(&self, all: &mut Statement, key: &Value) -> Result<(), Failure> {
        let as_type = cast(self.field, self.is);
        if as_type == "::date" {
            all.sql("(SELECT ")
                .bind(written(key)?)
                .sql(as_type)
                .sql(")");
        } else {
            all.bind(written(key)?).sql(as_type);
        }
        Ok(())
    }

    /// What the list sorts by, as the key at this place.
    pub(super) fn key(&self, all: &mut Statement, at: usize) -> Result<(), Failure> {
        match (self.is, self.field.stored) {
            (Type::Choice { list, .. }, Stored::Own(_)) if self.field.most.is_some() => {
                all.sql("(SELECT string_agg(o.name, ', ' ORDER BY o.name COLLATE neutral) FROM record_options o WHERE o.workspace_id=$1 AND o.list=")
                    .bind(list.to_string()).sql(" AND o.id = ANY(").value(self.field)?.sql("))");
            }
            (Type::Choice { options, .. }, _) => {
                // By their place, which is the order of this list. A list asks it of every record, and
                // `array_position` takes longer.
                if options.is_empty() {
                    all.sql("NULL::int");
                    return Ok(());
                }
                all.sql("CASE ").value(self.field)?;
                for (place, Choice { id, .. }) in options.iter().enumerate() {
                    all.sql(" WHEN ");
                    all.bind(*id);
                    all.sql(" THEN ").at(place + 1);
                }
                all.sql(" END");
            }
            (Type::Person { .. }, _) => {
                all.sql("p").at(at).sql(".name");
            }
            (_, Stored::Elsewhere(at)) => {
                all.sql(at.order.unwrap_or(at.value));
            }
            _ => {
                all.quantity(self.field)?;
            }
        }
        // Only a text has an order to choose.
        if let Some((_, order)) = cast(self.field, self.is).split_once(' ') {
            all.sql(" ").sql(order);
        }
        Ok(())
    }
}

impl Query<'_> {
    /// A board orders a subset of the list. Some keys can be read directly
    /// for the matching rows instead of joining a whole workspace.
    pub(super) fn local_key(&self, by: &By<'_>) -> Option<&'static str> {
        match by.field.stored {
            Stored::Elsewhere(at)
                if by.path.is_none() && !self.cuts.is_empty() && at.order.is_none() =>
            {
                at.of_few
            }
            _ => None,
        }
    }

    /// The sort keys a row needs for an order and its cursor.
    pub(super) fn sort_keys(&self, all: &mut Statement, order: &[By<'_>]) -> Result<(), Failure> {
        for (at, by) in order.iter().enumerate() {
            all.sql(", ");
            match (&self.named, self.local_key(by)) {
                (Some(named), _) if at == 0 => named.key(all)?,
                (_, Some(key)) => {
                    all.sql(key);
                }
                _ if by.path.is_some() => {
                    all.sql("related").at(at).sql(".key");
                }
                _ => by.key(all, at)?,
            }
            all.sql(" AS k").at(at);
        }
        Ok(())
    }

    /// Which list a cursor belongs to, as far as its keys are of that order.
    fn name(&self) -> String {
        let all = self.order.iter().map(|by| {
            let direction = if by.descending { "-" } else { "" };
            let path = by.path.map_or(String::new(), |p| format!("{}.", p.name));
            format!("{direction}{path}{}", by.field.key)
        });
        all.collect::<Vec<_>>().join(",")
    }

    /// Those of `found` that come after this row, up to a limit, in their order.
    pub(super) fn after(
        &self,
        all: &mut Statement,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<(), Failure> {
        all.sql("SELECT * FROM found f");
        if let Some(Cursor { values, id }) = from {
            let keys = match &values[..] {
                [Value::String(name), keys @ ..] if *name == self.name() => keys,
                _ => return Err(Failure::InvalidRequest),
            };
            if keys.len() != self.order.len() {
                return Err(Failure::InvalidRequest);
            }
            // One comes after it by the first key that is another one, and else by its ID.
            all.sql(" WHERE (");
            for at in 0..self.order.len() {
                if keys[at].is_null() {
                    // Nothing comes after an empty value.
                    continue;
                }
                self.same(all, &keys[..at])?;
                let by = &self.order[at];
                all.sql("(f.k").at(at).sql(" ");
                all.sql(if by.descending { "<" } else { ">" }).sql(" ");
                by.cursor_key(all, &keys[at])?;
                all.sql(" OR f.k").at(at).sql(" IS NULL) OR ");
            }
            self.same(all, keys)?;
            all.sql("f.id > ").bind(*id).sql(")");
        }
        self.in_order(all, "f");
        all.sql(" LIMIT ").bind(limit);
        Ok(())
    }

    /// Whether a row has these first keys. Another condition has to follow.
    fn same(&self, all: &mut Statement, keys: &[Value]) -> Result<(), Failure> {
        for (at, (by, key)) in self.order.iter().zip(keys).enumerate() {
            all.sql("f.k").at(at).sql(" ");
            if key.is_null() {
                all.sql("IS NULL AND ");
            } else {
                all.sql("= ");
                by.cursor_key(all, key)?;
                all.sql(" AND ");
            }
        }
        Ok(())
    }

    /// How the day that orders it splits the whole list, by the day of the workspace.
    pub(in crate::records) async fn days(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
    ) -> Result<Days, Failure> {
        let by = &self.order[0];
        if by.descending || by.field.date().is_none() {
            return Err(Failure::InvalidRequest);
        }
        let today = Day::Ago(0);
        let mut all = self.found(workspace)?;
        all.sql(", day AS MATERIALIZED (SELECT ")
            .day(Has::Date, &today)
            .sql(
                " AS today) SELECT count(*) FILTER (WHERE f.k0 < d.today) AS before,
            count(*) FILTER (WHERE f.k0 = d.today) AS today,
            count(*) FILTER (WHERE f.k0 > d.today) AS after,
            count(*) FILTER (WHERE f.k0 IS NULL) AS without FROM found f, day d",
            );
        Ok(all.build_query_as().persistent(false).fetch_one(db).await?)
    }

    /// The order of the list, for the rows with this name.
    pub(super) fn in_order(&self, all: &mut Statement, rows: &'static str) {
        all.sql(" ORDER BY ");
        for (at, by) in self.order.iter().enumerate() {
            all.sql(rows).sql(".k").at(at);
            all.sql(if by.descending { " DESC" } else { "" })
                .sql(" NULLS LAST, ");
        }
        all.sql(rows).sql(".id");
    }

    /// The keys of a row as texts, for the cursor.
    pub(super) fn keys(&self, all: &mut Statement, rows: &'static str) {
        for at in 0..self.order.len() {
            all.sql(if at == 0 { "ARRAY[" } else { ", " });
            all.sql(rows).sql(".k").at(at).sql("::text");
        }
        all.sql("]");
    }

    /// The rows without the one that was only asked for to see whether there are more.
    pub(super) fn page<T>(
        &self,
        mut rows: Vec<T>,
        limit: i64,
        last: impl Fn(&T) -> (Uuid, Vec<Option<String>>),
    ) -> Listed<T> {
        let limit = usize::try_from(limit).unwrap_or_default();
        let more = rows.len() > limit;
        rows.truncate(limit);
        let last = rows.last().filter(|_| more).map(last);
        let next = last.map(|(id, keys)| self.behind(id, keys));
        Listed { rows, next }
    }

    /// The place behind this row.
    pub(in crate::records) fn behind(&self, id: Uuid, keys: Vec<Option<String>>) -> Cursor {
        let name = [self.name().into()].into_iter();
        Cursor {
            values: name.chain(keys.into_iter().map(Value::from)).collect(),
            id,
        }
    }

    /// Whether a row of this list can have these keys.
    pub(in crate::records) fn is_whole(&self, keys: &[Option<String>]) -> bool {
        keys.len() == self.order.len()
    }

    /// Which of the keys is this field.
    pub(in crate::records) fn key_of(&self, field: &str) -> Option<usize> {
        self.order
            .iter()
            .position(|by| by.path.is_none() && by.field.key == field)
    }
}

/// A key as the cursor has it.
fn written(key: &Value) -> Result<String, Failure> {
    let text = key.as_str().ok_or(Failure::InvalidRequest)?;
    Ok(text.to_owned())
}
