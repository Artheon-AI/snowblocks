//! The one place where text becomes SQL.
//!
//! No text of a request can become part of a statement: `Statement::sql` takes only text of our own
//! code, and everything else is bound.
use sqlx::postgres::{PgArguments, PgRow};
use sqlx::query::QueryAs;
use sqlx::{Encode, FromRow, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::field::{Description, Stored, Type};

/// A pattern for `LIKE` that finds this text anywhere.
pub(super) fn anywhere(text: &str) -> String {
    beginning("%", text)
}
/// One that finds this text behind `start`, which is a pattern itself.
pub(super) fn beginning(start: &str, text: &str) -> String {
    let mut pattern = String::from(start);
    for letter in text.chars() {
        if matches!(letter, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(letter);
    }
    pattern.push('%');
    pattern
}

const ZONE: &str = "(SELECT w.time_zone FROM workspaces w WHERE w.id = $1)";

/// A statement on its way.
pub(super) struct Statement(QueryBuilder<Postgres>);

impl Statement {
    /// `workspace` is `$1` in every piece.
    pub(super) fn new(workspace: Uuid) -> Self {
        #[expect(
            clippy::disallowed_methods,
            reason = "a list is a filter that people build"
        )]
        let mut this = Self(QueryBuilder::new("WITH here AS (SELECT "));
        this.bind(workspace).sql(" AS id) ");
        this
    }

    /// The number of a key, behind its letter.
    pub(super) fn at(&mut self, place: usize) -> &mut Self {
        #[expect(clippy::disallowed_methods, reason = "a number is no text of anybody")]
        self.0.push(place);
        self
    }

    pub(super) fn sql(&mut self, text: &'static str) -> &mut Self {
        #[expect(clippy::disallowed_methods, reason = "it is text from our own code")]
        self.0.push(text);
        self
    }

    pub(super) fn bind<T>(&mut self, value: T) -> &mut Self
    where
        T: for<'q> Encode<'q, Postgres> + sqlx::Type<Postgres> + Send + 'static,
    {
        self.0.push_bind(value);
        self
    }

    pub(super) fn build_query_as<T>(&mut self) -> QueryAs<'_, Postgres, T, PgArguments>
    where
        T: for<'r> FromRow<'r, PgRow>,
    {
        self.0.build_query_as()
    }

    /// Being exactly this text.
    pub(super) fn equals(&mut self, text: &str) {
        self.sql(" = ").bind(text.to_owned());
    }

    /// Whether this text has one of these in it.
    pub(super) fn like(&mut self, column: &'static str, ways: &[String]) -> &mut Self {
        self.sql("(");
        for (at, way) in ways.iter().enumerate() {
            self.sql(if at == 0 { "" } else { " OR " });
            self.sql(column).sql(" LIKE ").bind(anywhere(way));
        }
        self.sql(")")
    }

    /// The value of a field, or of several the one that counts first. Of money it is all of it.
    pub(super) fn value(&mut self, field: &Description) -> Result<&mut Self, Failure> {
        Ok(match (&field.stored, &field.key) {
            (Stored::Column, std::borrow::Cow::Borrowed(key)) => self.sql("r.").sql(key),
            (Stored::Elsewhere(at), _) => self.sql(at.value),
            (Stored::Own(_), key) => {
                // A number stays one, so that nothing that is stored can fail to be read as one.
                let gives = if matches!(field.is, Type::Number) || field.most.is_some() {
                    "(r.own->"
                } else {
                    "(r.own->>"
                };
                let key = key.strip_prefix("own.").unwrap_or(key).to_owned();
                if matches!(field.is, Type::YesNo) {
                    self.sql("coalesce((r.own->>")
                        .bind(key)
                        .sql(")::boolean,false)")
                } else if matches!(field.is, Type::Money { .. }) {
                    self.sql("(r.own->").bind(key).sql("->>'total')::numeric")
                } else {
                    self.sql(gives).bind(key).sql(")")
                }
            }
            (Stored::Column, _) => return Err(Failure::Unavailable),
        })
    }

    /// The value as a condition compares it, which is the `date` of a day that has one.
    pub(super) fn compared(&mut self, field: &Description) -> Result<&mut Self, Failure> {
        match field.date() {
            Some(date) => Ok(self.sql(date)),
            None => self.value(field),
        }
    }

    /// This piece, with the pattern that finds the text for each `?`.
    pub(super) fn finds(&mut self, piece: &'static str, text: &str) -> &mut Self {
        for (at, piece) in piece.split('?').enumerate() {
            if at > 0 {
                self.bind(anywhere(text));
            }
            self.sql(piece);
        }
        self
    }

    /// Being one of these, as this field has them.
    pub(super) fn one_of(&mut self, field: &Description, ids: &[Uuid]) -> &mut Self {
        let own = matches!(field.stored, Stored::Own(_));
        if own && field.most.is_some() {
            return self
                .sql(" ?| ")
                .bind(ids.iter().map(Uuid::to_string).collect::<Vec<_>>());
        }
        if let [id] = ids {
            self.sql(" = ");
            return if own {
                self.bind(id.to_string())
            } else {
                self.bind(*id)
            };
        }
        self.sql(" = ANY(");
        if own {
            self.bind(ids.iter().map(Uuid::to_string).collect::<Vec<_>>());
        } else {
            self.bind(ids.to_vec());
        }
        self.sql(")")
    }

    /// Whether a value is on the first of these days or later, and before the other one.
    pub(super) fn days(
        &mut self,
        has: Has,
        value: impl Fn(&mut Self) -> Result<(), Failure>,
        first: &Day,
        after: &Day,
    ) -> Result<(), Failure> {
        self.sql("(");
        value(self)?;
        self.sql(" >= ").day(has, first).sql(" AND ");
        value(self)?;
        self.sql(" < ").day(has, after).sql(")");
        Ok(())
    }

    /// The moment at which a day begins in the time zone of the workspace, or the day itself for a
    /// field that has days.
    pub(super) fn day(&mut self, has: Has, day: &Day) -> &mut Self {
        self.sql(match has {
            Has::Moment => "((",
            Has::Date => "(",
            Has::Text => "to_char((",
        });
        match day {
            Day::Given(day) => self.bind(day.clone()).sql("::text::date"),
            Day::Ago(days) => {
                self.sql("(now() AT TIME ZONE ").sql(ZONE);
                self.sql(")::date - ").bind(*days)
            }
            Day::After(day) => self.bind(day.clone()).sql("::text::date + 1"),
            Day::Begins((unit, long), by) => {
                // Compute the boundary once, even in a sum over many rows.
                self.sql("(SELECT (date_trunc(").sql(unit);
                self.sql(", now() AT TIME ZONE ").sql(ZONE);
                self.sql(") + ").bind(*by).sql(" * ").sql(long);
                self.sql(")::date)")
            }
        };
        match has {
            Has::Moment => self.sql(")::timestamp AT TIME ZONE ").sql(ZONE).sql(")"),
            Has::Date => self.sql(")"),
            Has::Text => self.sql(")::timestamp, 'YYYY-MM-DD')"),
        }
    }
}

/// How a field has its time.
#[derive(Clone, Copy)]
pub(super) enum Has {
    Moment,
    /// A `date` in a column of its own.
    Date,
    /// A day as a text, such as one of a field that the team added.
    Text,
}

impl Has {
    pub(super) const fn of(field: &Description, is: &Type) -> Self {
        match is {
            Type::Moment => Self::Moment,
            _ if field.date().is_some() => Self::Date,
            _ => Self::Text,
        }
    }
}

#[derive(Clone)]
pub(super) enum Day {
    Given(String),
    /// The one after it.
    After(String),
    /// So many days before today.
    Ago(i32),
    /// The first one of a period, so many after that of today.
    Begins((&'static str, &'static str), i32),
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use sqlx::Execute;

    use super::super::condition::{Fits, Operator, Test};
    use super::*;
    use crate::database_tests::connect;
    use crate::records::field::Elsewhere;

    /// The first and the last day that fit, asked at this moment in Prague.
    async fn found(db: &sqlx::PgPool, now: &str, is: Operator, value: &Value) -> (String, String) {
        let field = Description::new("day", "Day", Type::Date { ahead: true })
            .elsewhere(Elsewhere::value("d.day"));
        let mut all = Statement::new(Uuid::new_v4());
        all.sql(
            "SELECT min(d.day), max(d.day) FROM (SELECT to_char(day, 'YYYY-MM-DD') AS day
                FROM generate_series(timestamp '2020-01-01', '2030-01-01', '1 day') day) d WHERE ",
        );
        let fits = Fits {
            field: &field,
            is: &field.is,
            test: Test::read(&field.is, is, value).unwrap(),
            or_empty: false,
        };
        fits.write(&mut all).unwrap();
        let bound = all.0.build().take_arguments().unwrap().unwrap();
        // Nothing but the clock and the time zone is another one.
        let sql = all.0.into_string();
        assert_eq!(sql.contains("now()"), sql.contains(ZONE));
        let sql = sql.replace("now()", &format!("timestamptz '{now}'"));
        let sql = sql.replace(ZONE, "'Europe/Prague'");
        let mut asked = QueryBuilder::<Postgres>::with_arguments(sql, bound);
        asked.build_query_as().fetch_one(db).await.unwrap()
    }

    /// `condition.test.ts` has the same ones, for the words on the page.
    #[tokio::test]
    #[ignore = "needs PostgreSQL: just test-database"]
    async fn a_period_has_its_days_at_the_turn_of_a_month_a_quarter_and_a_year() {
        let db = connect().await;
        let db = db.pool().unwrap();
        // One minute before midnight in Prague, in winter and in summer.
        let (year, month) = ("2026-12-31T22:59:00Z", "2028-01-31T22:59:00Z");
        let quarter = "2027-06-30T21:59:00Z";
        // One minute after it.
        let (new_year, leap) = ("2026-12-31T23:01:00Z", "2028-02-28T23:01:00Z");
        for (now, period, first, last) in [
            (year, "today", "2026-12-31", "2026-12-31"),
            (year, "tomorrow", "2027-01-01", "2027-01-01"),
            (year, "this week", "2026-12-28", "2027-01-03"),
            (year, "next week", "2027-01-04", "2027-01-10"),
            (year, "next month", "2027-01-01", "2027-01-31"),
            (year, "this quarter", "2026-10-01", "2026-12-31"),
            (year, "next quarter", "2027-01-01", "2027-03-31"),
            (year, "next year", "2027-01-01", "2027-12-31"),
            (new_year, "today", "2027-01-01", "2027-01-01"),
            (new_year, "last week", "2026-12-21", "2026-12-27"),
            (new_year, "last month", "2026-12-01", "2026-12-31"),
            (new_year, "last quarter", "2026-10-01", "2026-12-31"),
            (new_year, "last year", "2026-01-01", "2026-12-31"),
            (new_year, "next quarter", "2027-04-01", "2027-06-30"),
            (month, "tomorrow", "2028-02-01", "2028-02-01"),
            (month, "next month", "2028-02-01", "2028-02-29"),
            (leap, "today", "2028-02-29", "2028-02-29"),
            (leap, "next month", "2028-03-01", "2028-03-31"),
            (quarter, "this quarter", "2027-04-01", "2027-06-30"),
            (quarter, "next month", "2027-07-01", "2027-07-31"),
            (quarter, "next quarter", "2027-07-01", "2027-09-30"),
        ] {
            let days = found(db, now, Operator::During, &json!(period)).await;
            let expected = (first.to_owned(), last.to_owned());
            assert_eq!(days, expected, "{period} at {now}");
        }
        let (before, after) = (Operator::Before, Operator::After);
        for (now, is, period, day) in [
            (year, before, "today", "2026-12-30"),
            (new_year, before, "today", "2026-12-31"),
            (new_year, before, "this week", "2026-12-27"),
            (new_year, before, "2027-01-01", "2026-12-31"),
            (year, after, "today", "2027-01-01"),
            (new_year, after, "tomorrow", "2027-01-03"),
            (new_year, after, "this month", "2027-02-01"),
            (new_year, after, "2027-01-01", "2027-01-02"),
        ] {
            let (first, last) = found(db, now, is, &json!(period)).await;
            let found = if is == before { last } else { first };
            assert_eq!(found, day, "{is:?} {period} at {now}");
        }
        for (now, is, days, first, last) in [
            (year, Operator::InNext, 1, "2026-12-31", "2027-01-01"),
            (year, Operator::InNext, 90, "2026-12-31", "2027-03-31"),
            (leap, Operator::InNext, 1, "2028-02-29", "2028-03-01"),
            (new_year, Operator::InLast, 30, "2026-12-02", "2027-01-01"),
        ] {
            let found = found(db, now, is, &json!(days)).await;
            let expected = (first.to_owned(), last.to_owned());
            assert_eq!(found, expected, "{is:?} {days} at {now}");
        }
    }
}
