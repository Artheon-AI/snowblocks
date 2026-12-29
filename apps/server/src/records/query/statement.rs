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
    let mut pattern = String::from("%");
    for letter in text.chars() {
        if matches!(letter, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(letter);
    }
    pattern.push('%');
    pattern
}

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

    /// Whether this text has one of these in it.
    pub(super) fn like(&mut self, column: &'static str, ways: &[String]) -> &mut Self {
        self.sql("(");
        for (at, way) in ways.iter().enumerate() {
            self.sql(if at == 0 { "" } else { " OR " });
            self.sql(column).sql(" LIKE ").bind(anywhere(way));
        }
        self.sql(")")
    }

    /// The value of a field, or of several the one that counts first.
    pub(super) fn value(&mut self, field: &Description) -> Result<&mut Self, Failure> {
        Ok(match (&field.stored, &field.key) {
            (Stored::Column, std::borrow::Cow::Borrowed(key)) => self.sql("r.").sql(key),
            (Stored::Elsewhere(at), _) => self.sql(at.value),
            (Stored::Own, key) => {
                // A number stays one, so that nothing that is stored can fail to be read as one.
                let gives = if matches!(field.is, Type::Number) {
                    "(r.own->"
                } else {
                    "(r.own->>"
                };
                let key = key.strip_prefix("own.").unwrap_or(key).to_owned();
                self.sql(gives).bind(key).sql(")")
            }
            (Stored::Column, _) => return Err(Failure::Unavailable),
        })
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
        let own = matches!(field.stored, Stored::Own);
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

    /// The moment at which a day begins in the time zone of the workspace, or the day itself for a
    /// field that has days.
    pub(super) fn day(&mut self, is: &Type, day: &Day) -> &mut Self {
        const ZONE: &str = "(SELECT w.time_zone FROM workspaces w WHERE w.id = $1)";
        let moment = matches!(is, Type::Moment);
        self.sql(if moment { "((" } else { "to_char((" });
        match day {
            Day::Given(day) => self.bind(day.clone()).sql("::text::date"),
            Day::Ago(days) => {
                self.sql("(statement_timestamp() AT TIME ZONE ").sql(ZONE);
                self.sql(")::date - ").bind(*days)
            }
            Day::After(day) => self.bind(day.clone()).sql("::text::date + 1"),
            Day::Begins((unit, long), by) => {
                self.sql("(date_trunc(").sql(unit);
                self.sql(", statement_timestamp() AT TIME ZONE ").sql(ZONE);
                self.sql(") + ").bind(*by).sql(" * ").sql(long);
                self.sql(")::date")
            }
        };
        if moment {
            self.sql(")::timestamp AT TIME ZONE ").sql(ZONE).sql(")")
        } else {
            self.sql(")::timestamp, 'YYYY-MM-DD')")
        }
    }
}

pub(super) enum Day {
    Given(String),
    /// The one after it.
    After(String),
    /// So many days before today.
    Ago(i32),
    /// The first one of a period, so many after that of today.
    Begins((&'static str, &'static str), i32),
}
