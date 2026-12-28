//! Which records a list has, and in which order. One request becomes one statement here, made of
//! the pieces that the kinds and the types of the fields give. `docs/adr/0019-lists-of-any-size.md`
//! says why it works this way.
//!
//! No text of a request can become part of a statement: `Statement::sql` takes only text of our own
//! code, and everything else is bound.
use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::types::Json;
use sqlx::{Encode, FromRow, PgConnection, Postgres, QueryBuilder};
use utoipa::ToSchema;
use uuid::Uuid;

use super::cursor::Cursor;
use super::field::{
    Choice, Description, LONGEST_NAME, Says, Stored, Type, find as described, is_day, number, text,
};
use super::kind::{Kind, Row};
use crate::platform::{Failure, id};

const MOST_CONDITIONS: usize = 20;
/// The most fields that one list is sorted by.
const MOST_SORTS: usize = 10;
const MOST_SHOWN: usize = 100;
/// A hundred years.
const MOST_DAYS: u64 = 36_500;

/// Every table has it, whether it is one field of the kind or made of several.
static NAME: Description = Description::new("name", "Name", Type::line(LONGEST_NAME)).searched();
/// The order of the trash.
static TRASHED: Description = Description::new("trashed_at", "Deleted", Type::Moment);

/// In which order.
#[derive(Clone, Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Sort {
    /// `name`, a field of the kind or a part of one. Those that say nothing there come last.
    field: String,
    #[serde(default)]
    descending: bool,
}

/// What a record has to say to be in the list.
#[derive(Clone, Debug, Deserialize, ToSchema)]
#[schema(as = FilterCondition)]
#[serde(deny_unknown_fields)]
pub(crate) struct Condition {
    /// `name`, a field of the kind or a part of one. Of several values one has to fit.
    field: String,
    /// One of the operators of that field, see `describeFields`.
    is: Operator,
    /// What to compare with, if the operator needs it: a text, a number, a day such as `2026-12-27`,
    /// an ID, how many days, or a period such as `this month`. For `is` and `is_not` also a list of
    /// IDs, of which one has to fit, or none.
    #[serde(default)]
    value: Value,
    /// Those that say nothing there fit too. Only with an operator that compares.
    #[serde(default)]
    or_empty: bool,
}

const MOST_VALUES: usize = 100;

/// A stretch of days that somebody names. Weeks begin on Monday.
#[derive(Clone, Copy)]
struct Period {
    /// What PostgreSQL calls the unit, and how long it is. None for a single day.
    unit: Option<(&'static str, &'static str)>,
    /// Which one: the one of today, or so many after it.
    by: i32,
}
impl Period {
    fn read(text: &str) -> Option<Self> {
        if text == "today" {
            return Some(Self { unit: None, by: 0 });
        }
        let (which, unit) = text.split_once(' ')?;
        let by = match which {
            "this" => 0,
            "last" => -1,
            "next" => 1,
            _ => return None,
        };
        let unit = match unit {
            "week" => ("'week'", "interval '1 week'"),
            "month" => ("'month'", "interval '1 month'"),
            "quarter" => ("'quarter'", "interval '3 months'"),
            "year" => ("'year'", "interval '1 year'"),
            _ => return None,
        };
        Some(Self {
            unit: Some(unit),
            by,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = FilterOperator)]
pub(crate) enum Operator {
    /// Without regard to accents and capital letters.
    Contains,
    Is,
    /// Also those that say nothing.
    IsNot,
    MoreThan,
    LessThan,
    /// Days begin in the time zone of the workspace.
    Before,
    After,
    /// Today and so many days before.
    InLast,
    MoreThanAgo,
    /// `today`, or `this`, `last` or `next` with `week`, `month`, `quarter` or `year`.
    During,
    Empty,
    Filled,
}

/// What a value of this field is. A main one is what its field has.
fn kept<'a>(all: &'a [Description], field: &'a Description) -> &'a Type {
    match field.is {
        Type::MainOf(of) => described(all, of).map_or(&field.is, |of| &of.is),
        _ => &field.is,
    }
}

/// How a list can filter by this field.
pub(super) fn operators(all: &[Description], field: &Description) -> &'static [Operator] {
    use Operator::{
        After, Before, Contains, During, Empty, Filled, InLast, Is, IsNot, LessThan, MoreThan,
        MoreThanAgo,
    };
    match kept(all, field) {
        Type::Text { .. }
        | Type::Email
        | Type::Phone
        | Type::Profile { .. }
        | Type::Domain
        | Type::Website => &[Contains, Empty, Filled],
        Type::Count | Type::Number => &[MoreThan, LessThan, Empty, Filled],
        Type::Choice { .. } | Type::Person | Type::Link { .. } => &[Is, IsNot, Empty, Filled],
        Type::Date | Type::Moment => &[Before, After, InLast, MoreThanAgo, During, Empty, Filled],
        Type::MainOf(_) => &[],
    }
}

/// The field that a list can sort or filter by.
fn listed<'a>(all: &'a [Description], key: &str) -> Option<&'a Description> {
    let parts = all.iter().flat_map(|field| field.parts);
    let mut every = all
        .iter()
        .chain(parts)
        .chain((key == "name").then_some(&NAME));
    every.find(|one| one.key == key)
}

/// A condition whose value was read.
struct Fits<'a> {
    field: &'a Description,
    is: &'a Type,
    test: Test,
    or_empty: bool,
}

#[derive(Clone)]
enum Test {
    /// The text as `fold` made it.
    Contains(String),
    Is(Vec<Uuid>),
    IsNot(Vec<Uuid>),
    MoreThan(String),
    LessThan(String),
    Before(String),
    After(String),
    InLast(i32),
    MoreThanAgo(i32),
    During(Period),
    Empty,
    Filled,
}

impl Test {
    fn read(is: &Type, operator: Operator, value: &Value) -> Option<Self> {
        let number = || Some(number(value).ok()??.to_string());
        let chosen = || match value {
            Value::Array(all) if (1..=MOST_VALUES).contains(&all.len()) => {
                all.iter().map(|one| one.as_str().and_then(id)).collect()
            }
            one => one.as_str().and_then(id).map(|id| vec![id]),
        };
        let day = || value.as_str().filter(|day| is_day(day)).map(str::to_owned);
        let days = || {
            let days = value.as_u64().filter(|days| (1..=MOST_DAYS).contains(days));
            days.and_then(|days| i32::try_from(days).ok())
        };
        let test = match operator {
            Operator::Contains => Self::Contains(text(value, LONGEST_NAME).ok()??.to_owned()),
            Operator::Is => Self::Is(chosen()?),
            Operator::IsNot => Self::IsNot(chosen()?),
            Operator::MoreThan => Self::MoreThan(number()?),
            Operator::LessThan => Self::LessThan(number()?),
            Operator::Before => Self::Before(day()?),
            Operator::After => Self::After(day()?),
            Operator::InLast => Self::InLast(days()?),
            Operator::MoreThanAgo => Self::MoreThanAgo(days()?),
            Operator::During => Self::During(Period::read(value.as_str()?)?),
            Operator::Empty if value.is_null() => Self::Empty,
            Operator::Filled if value.is_null() => Self::Filled,
            Operator::Empty | Operator::Filled => return None,
        };
        test.is_known(is).then_some(test)
    }

    /// An option has to be there. Whether a person or a record is, only the records can say.
    fn is_known(&self, is: &Type) -> bool {
        match (self, is) {
            (Self::Is(ids) | Self::IsNot(ids), Type::Choice { options, .. }) => {
                ids.iter().all(|id| options.iter().any(|one| one.id == *id))
            }
            _ => true,
        }
    }
}

/// A word that somebody looks for, in each way in which it can be written.
struct Word {
    ways: Vec<String>,
    /// PostgreSQL finds three letters or digits in a row by the index. For less it reads all.
    indexed: bool,
}

fn is_indexed(text: &str) -> bool {
    let mut parts = text.split(|letter: char| !letter.is_ascii_alphanumeric());
    parts.any(|part| part.len() >= 3)
}

/// The digits of a number that has no letters, as the key of a phone has them.
fn digits(word: &str) -> Option<String> {
    if word.chars().any(char::is_alphabetic) {
        return None;
    }
    let digits: String = word.chars().filter(char::is_ascii_digit).collect();
    let digits = digits.strip_prefix("00").unwrap_or(&digits);
    (!digits.is_empty()).then(|| digits.to_owned())
}

impl Word {
    fn new(word: &str) -> Self {
        let site = ["https://", "http://", "www."]
            .into_iter()
            .fold(word, |word, start| {
                word.strip_prefix(start)
                    .filter(|rest| !rest.is_empty())
                    .unwrap_or(word)
            });
        let site = site
            .strip_suffix('/')
            .filter(|rest| !rest.is_empty())
            .unwrap_or(site);
        let mut ways = vec![site.to_owned()];
        ways.extend(digits(word).filter(|digits| digits != site));
        Self {
            indexed: ways.iter().all(|way| is_indexed(way)),
            ways,
        }
    }
}

/// A pattern for `LIKE` that finds this text anywhere.
fn anywhere(text: &str) -> String {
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

/// Whether what a cell says of a day can have this in it, such as `today`, `friday`, `27 dec` or
/// `27 dec 2026`.
fn can_be_day(text: &str) -> bool {
    const MONTHS: &str = "jan feb mar apr may jun jul aug sep oct nov dec";
    const NAMED: &str =
        "yesterday today tomorrow monday tuesday wednesday thursday friday saturday sunday";
    let is_day = |part: &str| part.bytes().all(|one| one.is_ascii_digit()) || MONTHS.contains(part);
    NAMED.split(' ').any(|day| day.contains(text)) || text.split_whitespace().all(is_day)
}

/// Whether this can be in what a web address begins or ends with. No cell shows that.
fn is_in_start(text: &str) -> bool {
    text.contains('/')
        || "https://www.".contains(text)
        || "http://www.".contains(text)
        || text.trim_start_matches('w').starts_with('.')
}

/// A statement on its way.
struct Statement(QueryBuilder<Postgres>);

impl Statement {
    /// `workspace` is `$1` in every piece.
    fn new(workspace: Uuid) -> Self {
        #[expect(
            clippy::disallowed_methods,
            reason = "a list is a filter that people build"
        )]
        let mut this = Self(QueryBuilder::new("WITH here AS (SELECT "));
        this.bind(workspace).sql(" AS id) ");
        this
    }

    /// The number of a key, behind its letter.
    fn at(&mut self, place: usize) -> &mut Self {
        #[expect(clippy::disallowed_methods, reason = "a number is no text of anybody")]
        self.0.push(place);
        self
    }

    fn sql(&mut self, text: &'static str) -> &mut Self {
        #[expect(clippy::disallowed_methods, reason = "it is text from our own code")]
        self.0.push(text);
        self
    }

    fn bind<T>(&mut self, value: T) -> &mut Self
    where
        T: for<'q> Encode<'q, Postgres> + sqlx::Type<Postgres> + Send + 'static,
    {
        self.0.push_bind(value);
        self
    }

    /// Whether this text has one of these in it.
    fn like(&mut self, column: &'static str, ways: &[String]) -> &mut Self {
        self.sql("(");
        for (at, way) in ways.iter().enumerate() {
            self.sql(if at == 0 { "" } else { " OR " });
            self.sql(column).sql(" LIKE ").bind(anywhere(way));
        }
        self.sql(")")
    }

    /// The value of a field, or of several the one that counts first.
    fn value(&mut self, field: &Description) -> Result<&mut Self, Failure> {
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

    /// Whether the cell of a field has the text in it, as people read it there. `saysSo` in
    /// `look.ts` gives the same cells their colour.
    fn says(&mut self, cell: &Cell, seen: &Seen) -> Result<&mut Self, Failure> {
        let Cell { field, is, says } = cell;
        let text = &*seen.text;
        if let Some(says) = says {
            let is_word = text.bytes().all(|one| one.is_ascii_alphanumeric());
            let short = says.word.filter(|_| is_word);
            return Ok(self.finds(short.unwrap_or(says.sql), text));
        }
        let own = matches!(field.stored, Stored::Own);
        match is {
            Type::Phone => match digits(text) {
                Some(digits) => {
                    self.value(field)?.sql(" LIKE ").bind(anywhere(&digits));
                }
                None => {
                    self.sql("false");
                }
            },
            Type::Choice { .. } | Type::Person => match &seen.named(is)[..] {
                [] => {
                    self.sql("false");
                }
                ids => {
                    self.value(field)?.one_of(field, ids);
                }
            },
            Type::Count | Type::Number => {
                let number = text.replace(',', "");
                if number.is_empty() {
                    self.sql("false");
                } else {
                    self.sql("(");
                    self.value(field)?
                        .sql(")::text LIKE ")
                        .bind(anywhere(&number));
                }
            }
            Type::Date | Type::Moment => match &seen.now {
                Some(Now { zone, today }) => {
                    self.sql("(SELECT lower(CASE WHEN y.day - y.now BETWEEN 2 AND 6 THEN to_char(y.day, 'FMDay') WHEN y.day = y.now THEN 'today' WHEN y.day - y.now = 1 THEN 'tomorrow' WHEN y.now - y.day = 1 THEN 'yesterday' WHEN abs(y.day - y.now) > 270 THEN to_char(y.day, 'FMDD Mon YYYY') ELSE to_char(y.day, 'FMDD Mon') END) FROM (SELECT ((");
                    self.value(field)?;
                    if matches!(is, Type::Moment) {
                        self.sql(") AT TIME ZONE ").bind(zone.clone());
                    } else {
                        self.sql(")");
                    }
                    self.sql(")::date AS day, ").bind(today.clone());
                    self.sql("::text::date AS now) y) LIKE ")
                        .bind(anywhere(text));
                }
                None => {
                    self.sql("false");
                }
            },
            Type::Profile { .. } | Type::Website if is_in_start(text) => {
                self.sql("(r.search LIKE ").bind(anywhere(text));
                self.sql(" AND fold(regexp_replace(regexp_replace(");
                self.value(field)?;
                self.sql(", '^https?://(www\\.)?', '', 'i'), '/$', '')) LIKE ")
                    .bind(anywhere(text))
                    .sql(")");
            }
            // What a search looks in has it as well, and is folded already.
            Type::Profile { .. } | Type::Website => {
                self.within(field, text, !own)?;
            }
            _ => {
                self.within(field, text, field.searched)?;
            }
        }
        Ok(self)
    }

    /// This piece, with the pattern that finds the text for each `?`.
    fn finds(&mut self, piece: &'static str, text: &str) -> &mut Self {
        for (at, piece) in piece.split('?').enumerate() {
            if at > 0 {
                self.bind(anywhere(text));
            }
            self.sql(piece);
        }
        self
    }

    /// Whether the value of a field has the text in it.
    fn within(
        &mut self,
        field: &Description,
        text: &str,
        searched: bool,
    ) -> Result<&mut Self, Failure> {
        self.sql("(");
        if searched {
            self.sql("r.search LIKE ").bind(anywhere(text)).sql(" AND ");
        }
        if matches!(field.stored, Stored::Column) {
            // As `fold` does it. PostgreSQL calls that for each text with an accent, which takes
            // four times as long.
            self.sql("CASE WHEN octet_length(").value(field)?;
            self.sql(") = length(").value(field)?;
            self.sql(") THEN lower(").value(field)?;
            self.sql(" COLLATE \"C\") ELSE lower(unaccent('unaccent', ")
                .value(field)?;
            self.sql(") COLLATE neutral) COLLATE \"C\" END");
        } else {
            self.sql("fold(").value(field)?.sql(")");
        }
        self.sql(" LIKE ").bind(anywhere(text)).sql(")");
        Ok(self)
    }

    /// Being one of these, as this field has them.
    fn one_of(&mut self, field: &Description, ids: &[Uuid]) -> &mut Self {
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
    fn day(&mut self, is: &Type, day: &Day) -> &mut Self {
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

enum Day {
    Given(String),
    /// The one after it.
    After(String),
    /// So many days before today.
    Ago(i32),
    /// The first one of a period, so many after that of today.
    Begins((&'static str, &'static str), i32),
}

/// What a list sorts by has one of these types. It says how the key comes back from a cursor.
fn cast(field: &Description, is: &Type) -> &'static str {
    match is {
        Type::Text { .. }
        | Type::Profile { .. }
        | Type::Website
        | Type::Person
        | Type::Link { .. }
        | Type::MainOf(_) => "::text COLLATE neutral",
        Type::Email | Type::Phone | Type::Domain | Type::Date => "::text COLLATE \"C\"",
        Type::Count => "::bigint",
        Type::Number if matches!(field.stored, Stored::Own) => "::jsonb",
        Type::Number => "::numeric",
        Type::Choice { .. } => "::int",
        Type::Moment => "::timestamptz",
    }
}

/// What a search looks for in the fields that a table shows.
struct Seen<'a> {
    cells: Vec<Cell<'a>>,
    /// All that was typed, as `fold` made it.
    text: String,
    /// Only if a cell with a day can say it.
    now: Option<Now>,
    /// The people and the options that are called so.
    people: Vec<Uuid>,
    options: Vec<Uuid>,
}

impl<'a> Seen<'a> {
    async fn read(
        db: &mut PgConnection,
        workspace: Uuid,
        cells: Vec<Cell<'a>>,
        text: &str,
        time_zone: Option<&str>,
    ) -> Result<Option<Self>, Failure> {
        if cells.is_empty() || text.is_empty() {
            return Ok(None);
        }
        let is_day = |cell: &Cell| matches!(cell.is, Type::Date | Type::Moment);
        let now = if cells.iter().any(is_day) && can_be_day(text) {
            Some(Now::read(db, workspace, time_zone).await?)
        } else {
            None
        };
        let people = if cells.iter().any(|cell| matches!(cell.is, Type::Person)) {
            sqlx::query_scalar!(
                "SELECT a.id FROM accounts a WHERE fold(a.name) LIKE $1",
                anywhere(text)
            )
            .fetch_all(&mut *db)
            .await?
        } else {
            Vec::new()
        };
        let options = cells.iter().filter_map(|cell| match cell.is {
            Type::Choice { options, .. } => Some(options),
            _ => None,
        });
        let (ids, names): (Vec<_>, Vec<_>) = options
            .flat_map(|all| all.iter().map(|one| (one.id, one.name.clone())))
            .unzip();
        let options = if ids.is_empty() {
            Vec::new()
        } else {
            sqlx::query_scalar!(
                r#"SELECT o.id AS "id!" FROM unnest($1::uuid[], $2::text[]) o (id, name)
                WHERE fold(o.name) LIKE $3"#,
                &ids,
                &names,
                anywhere(text),
            )
            .fetch_all(db)
            .await?
        };
        Ok(Some(Self {
            cells,
            text: text.to_owned(),
            now,
            people,
            options,
        }))
    }

    /// Whom or what a cell of this type can name so.
    fn named(&self, is: &Type) -> Vec<Uuid> {
        match is {
            Type::Person => self.people.clone(),
            Type::Choice { options, .. } => {
                let ids = options.iter().map(|one| one.id);
                ids.filter(|id| self.options.contains(id)).collect()
            }
            _ => Vec::new(),
        }
    }

    /// How many numbers have a bit for each cell.
    fn words(&self) -> usize {
        self.cells.len().div_ceil(PLACES)
    }
}

/// What a table shows of a field.
struct Cell<'a> {
    field: &'a Description,
    is: &'a Type,
    says: Option<Says>,
}
impl Cell<'_> {
    /// What has to be there to look into it.
    fn joins(&self) -> &'static [&'static str] {
        match (self.says, self.field.stored) {
            (Some(says), _) => says.joins,
            (None, Stored::Elsewhere(at)) => at.joins,
            _ => &[],
        }
    }

    /// By what its records are found.
    fn by(&self, seen: &Seen) -> Finding {
        if let Some(says) = self.says {
            return says
                .ids
                .map_or_else(|| Finding::Search(seen.text.clone()), Finding::Index);
        }
        match self.is {
            Type::Phone => digits(&seen.text).map_or(Finding::Nothing, Finding::Search),
            Type::Choice { .. } | Type::Person if seen.named(self.is).is_empty() => {
                Finding::Nothing
            }
            Type::Date | Type::Moment if seen.now.is_none() => Finding::Nothing,
            Type::Choice { .. }
            | Type::Person
            | Type::Count
            | Type::Number
            | Type::Date
            | Type::Moment => Finding::Reading,
            Type::Profile { .. } | Type::Website
                if !matches!(self.field.stored, Stored::Own) || is_in_start(&seen.text) =>
            {
                Finding::Search(seen.text.clone())
            }
            _ if self.field.searched => Finding::Search(seen.text.clone()),
            _ => Finding::Reading,
        }
    }
}

/// How PostgreSQL finds the records whose cell can have the text.
enum Finding {
    /// None of them has it.
    Nothing,
    /// `search` has this, for which there is an index.
    Search(String),
    /// By a statement with an index of its own.
    Index(&'static str),
    /// By looking into each of them.
    Reading,
}

/// The day that it is for whoever looks, and where.
#[derive(FromRow)]
struct Now {
    zone: String,
    today: String,
}
impl Now {
    /// The time zone of the workspace counts if PostgreSQL does not know the one of the reader.
    async fn read(
        db: &mut PgConnection,
        workspace: Uuid,
        zone: Option<&str>,
    ) -> Result<Self, Failure> {
        Ok(sqlx::query_as!(
            Self,
            r#"SELECT z.name AS "zone!", (statement_timestamp() AT TIME ZONE z.name)::date::text AS "today!"
            FROM (SELECT coalesce(
                CASE WHEN $2 = w.time_zone THEN $2
                    WHEN $2 IS NOT NULL THEN (SELECT p.name FROM pg_timezone_names p WHERE p.name = $2)
                END, w.time_zone) AS name FROM workspaces w WHERE w.id = $1) z"#,
            workspace,
            zone,
        )
        .fetch_one(db)
        .await?)
    }
}

/// One field that a list sorts by.
struct By<'a> {
    field: &'a Description,
    is: &'a Type,
    descending: bool,
}

/// A list, read and ready to be asked for.
pub(super) struct Query<'a> {
    kind: &'static dyn Kind,
    /// The first one counts most. There is always one.
    order: Vec<By<'a>>,
    conditions: Vec<Fits<'a>>,
    words: Vec<Word>,
    seen: Option<Seen<'a>>,
    trash: bool,
}

/// A record with the places of the fields that say what somebody looks for.
pub(super) struct Hit {
    pub(super) id: Uuid,
    keys: Vec<Option<String>>,
    /// The bits of the places.
    fits: Vec<i64>,
}
impl Hit {
    pub(super) fn places(&self) -> Vec<i32> {
        let bits = self.fits.iter().flat_map(|word| {
            let word = *word;
            (0..PLACES).map(move |at| word >> at & 1 == 1)
        });
        (0..)
            .zip(bits)
            .filter_map(|(at, is)| is.then_some(at))
            .collect()
    }
}
/// How many places one number of `Hit` has.
const PLACES: usize = 60;

#[derive(FromRow)]
struct Counted {
    /// None if there is no row at all.
    id: Option<Uuid>,
    keys: Vec<Option<String>>,
    fits: Vec<i64>,
    count: i64,
}

/// A part of a list, with where it goes on.
pub(super) struct Listed<T> {
    pub(super) rows: Vec<T>,
    pub(super) next: Option<Cursor>,
}

#[derive(Deserialize)]
struct Keyed {
    row: Row,
    keys: Vec<Option<String>>,
}

/// What a request says about a list, beside whose it is.
pub(super) struct Asked<'a> {
    pub(super) search: Option<&'a str>,
    /// The search looks at what these fields say as well.
    pub(super) shown: &'a [String],
    pub(super) time_zone: Option<&'a str>,
    pub(super) sort: &'a [Sort],
    pub(super) conditions: &'a [Condition],
    pub(super) trash: bool,
}

impl<'a> Query<'a> {
    /// The fields are those of this kind.
    pub(super) async fn read(
        db: &mut PgConnection,
        workspace: Uuid,
        (kind, all): (&'static dyn Kind, &'a [Description]),
        asked: Asked<'_>,
    ) -> Result<Self, Failure> {
        let field = |key: &str| listed(all, key).ok_or(Failure::InvalidRequest);
        let by = |field, descending| By {
            field,
            is: kept(all, field),
            descending,
        };
        let order = match asked.sort {
            [] if asked.trash => vec![by(&TRASHED, true)],
            [] => vec![by(field("name")?, false)],
            several => {
                let several = several
                    .iter()
                    .map(|one| Ok(by(field(&one.field)?, one.descending)));
                several.collect::<Result<_, Failure>>()?
            }
        };
        if asked.conditions.len() > MOST_CONDITIONS
            || asked.shown.len() > MOST_SHOWN
            || order.len() > MOST_SORTS
        {
            return Err(Failure::InvalidRequest);
        }
        let shown = asked.shown.iter().map(|key| {
            let field = field(key)?;
            let called = kind.table().called.filter(|_| key == "name");
            Ok(Cell {
                field,
                is: kept(all, field),
                says: field.says.or(called),
            })
        });
        let shown = shown.collect::<Result<Vec<_>, Failure>>()?;
        let mut conditions = Vec::new();
        for Condition {
            field: key,
            is,
            value,
            or_empty,
        } in asked.conditions
        {
            let field = field(key)?;
            let kept = kept(all, field);
            let test = Some(()).filter(|()| operators(all, field).contains(is));
            let test = test.and_then(|()| Test::read(kept, *is, value));
            let test = test.ok_or(Failure::InvalidRequest)?;
            if *or_empty && matches!(test, Test::Empty | Test::Filled) {
                return Err(Failure::InvalidRequest);
            }
            conditions.push(Fits {
                field,
                is: kept,
                test,
                or_empty: *or_empty,
            });
        }
        let search = asked.search.unwrap_or_default();
        if search.chars().count() > LONGEST_NAME {
            return Err(Failure::InvalidRequest);
        }
        let search = search.replace(char::is_control, " ");
        let texts = conditions.iter_mut().filter_map(|one| match &mut one.test {
            Test::Contains(text) => Some(text),
            _ => None,
        });
        let texts: Vec<_> = texts.collect();
        let mut folded = Vec::new();
        if !texts.is_empty() || !search.trim().is_empty() {
            let mut plain: Vec<_> = texts.iter().map(|text| (**text).clone()).collect();
            plain.push(search);
            folded = sqlx::query_scalar!(
                r#"SELECT fold(g.text) AS "text!" FROM unnest($1::text[]) WITH ORDINALITY g (text, at)
                ORDER BY g.at"#,
                &plain,
            )
            .fetch_all(&mut *db)
            .await?;
        }
        let search = folded.pop().unwrap_or_default();
        for (text, folded) in texts.into_iter().zip(folded) {
            *text = folded;
        }
        let words: BTreeSet<_> = search.split_whitespace().collect();
        let seen = Seen::read(db, workspace, shown, search.trim(), asked.time_zone).await?;
        Ok(Self {
            kind,
            order,
            conditions,
            words: words.into_iter().map(Word::new).collect(),
            seen,
            trash: asked.trash,
        })
    }

    /// The cells that the search looks at because a table shows them.
    fn cells(&self) -> impl Iterator<Item = &Cell<'a>> {
        self.seen.iter().flat_map(|seen| &seen.cells)
    }

    /// The kinds whose records decide what is in the list and in which order.
    pub(super) fn depends_on(&self) -> Vec<&'static str> {
        let fields = self
            .conditions
            .iter()
            .map(|one| one.field)
            .chain(self.cells().map(|cell| cell.field))
            .chain(self.order.iter().map(|by| by.field));
        let mut kinds: Vec<_> = fields
            .filter_map(|field| match field.stored {
                Stored::Elsewhere(at) => at.reads,
                _ => None,
            })
            .chain([self.kind.name()])
            .collect();
        if !self.words.is_empty() {
            kinds.extend(self.kind.table().beside.iter().map(|one| one.kind));
        }
        kinds.sort_unstable();
        kinds.dedup();
        kinds
    }

    /// Which list a cursor belongs to, as far as its keys are of that order.
    fn name(&self) -> String {
        let all = self.order.iter().map(|by| {
            let direction = if by.descending { "-" } else { "" };
            format!("{direction}{}", by.field.key)
        });
        all.collect::<Vec<_>>().join(",")
    }

    /// What is in the list, as `found` with the key that orders it.
    fn found(&self, workspace: Uuid) -> Result<Statement, Failure> {
        self.found_with(workspace, false)
    }

    /// With `hits` it also says which of the shown fields say what somebody looks for, as the bits
    /// of `w0` and so on. Both have only the rows where one of them does.
    fn found_with(&self, workspace: Uuid, hits: bool) -> Result<Statement, Failure> {
        let table = self.kind.table();
        let mut all = Statement::new(workspace);
        // Without a condition the count and the first rows each take the shortest way, which is
        // often an index alone. With one it is worked out once for both.
        let is_whole = self.conditions.is_empty() && self.words.is_empty();
        all.sql(", found AS ")
            .sql(if is_whole { "NOT " } else { "" });
        all.sql("MATERIALIZED (");
        if hits {
            all.sql("SELECT * FROM (");
        }
        all.sql("SELECT r.id");
        for (at, by) in self.order.iter().enumerate() {
            all.sql(", ");
            by.key(&mut all, at)?;
            all.sql(" AS k").at(at);
        }
        if let Some(seen) = self.seen.as_ref().filter(|_| hits) {
            for (word, cells) in seen.cells.chunks(PLACES).enumerate() {
                all.sql(", 0");
                for (at, cell) in cells.iter().enumerate() {
                    all.sql(" + CASE WHEN ").says(cell, seen)?;
                    all.sql(" THEN ").bind(1_i64 << at).sql(" ELSE 0 END");
                }
                all.sql(" AS w").at(word);
            }
        }
        all.sql(" FROM ").sql(table.name).sql(" r");
        let mut joined: Vec<&str> = Vec::new();
        let fields = self.conditions.iter().map(|one| one.field);
        let fields = fields.chain(self.order.iter().map(|by| by.field));
        let joins = fields.flat_map(|field| match field.stored {
            Stored::Elsewhere(at) => at.joins,
            _ => &[],
        });
        for join in self.cells().flat_map(Cell::joins).chain(joins) {
            if !joined.contains(join) {
                joined.push(join);
                all.sql(" ").sql(join);
            }
        }
        for (at, by) in self.order.iter().enumerate() {
            if !matches!(by.is, Type::Person) {
                continue;
            }
            // Whoever left is still called something. A field of the team has the ID as a text, so
            // it is made one for each account once, and not for each row.
            all.sql(if matches!(by.field.stored, Stored::Own) {
                " LEFT JOIN (SELECT id::text AS id, name FROM accounts OFFSET 0) p"
            } else {
                " LEFT JOIN accounts p"
            });
            all.at(at).sql(" ON p").at(at).sql(".id = ");
            all.value(by.field)?;
        }
        all.sql(" WHERE r.workspace_id = $1");
        // Which rows count.
        all.sql(if self.trash {
            " AND r.trashed_at IS NOT NULL"
        } else {
            " AND r.trashed_at IS NULL"
        });
        for one in &self.conditions {
            all.sql(" AND ");
            one.write(&mut all)?;
        }
        self.narrow(&mut all)?;
        let Some(seen) = &self.seen else {
            for word in &self.words {
                word.write(&mut all, self.kind);
            }
            all.sql(") ");
            return Ok(all);
        };
        if hits {
            // Without the offset PostgreSQL would work each of them out twice.
            all.sql(" OFFSET 0) s WHERE ");
            for at in 0..seen.words() {
                all.sql(if at == 0 { "w" } else { " OR w" }).at(at);
                all.sql(" <> 0");
            }
            all.sql(") ");
            return Ok(all);
        }
        for (at, cell) in seen.cells.iter().enumerate() {
            all.sql(if at == 0 { " AND (" } else { " OR " });
            all.says(cell, seen)?;
        }
        all.sql(")) ");
        Ok(all)
    }

    /// Only the rows that the indexes find for what somebody looks for in the shown fields, so that
    /// PostgreSQL works out what the cells say for a few and not for each.
    fn narrow(&self, all: &mut Statement) -> Result<(), Failure> {
        let Some(seen) = &self.seen else {
            return Ok(());
        };
        let mut ways: Vec<_> = seen
            .cells
            .iter()
            .map(|cell| (cell, cell.by(seen)))
            .collect();
        ways.retain(|(_, by)| !matches!(by, Finding::Nothing));
        let is_long = |(_, by): &(&Cell, Finding)| match by {
            Finding::Search(text) => is_indexed(text),
            _ => is_indexed(&seen.text),
        };
        if !ways.iter().all(is_long) {
            return Ok(());
        }
        let table = self.kind.table().name;
        let read = ways.iter().filter(|(_, by)| matches!(by, Finding::Reading));
        let read: Vec<_> = read.map(|(cell, _)| *cell).collect();
        all.sql(" AND (");
        for cell in read {
            all.says(cell, seen)?.sql(" OR ");
        }
        all.sql("r.id IN (SELECT NULL::uuid");
        let mut known = BTreeSet::new();
        for (_, by) in &ways {
            match by {
                Finding::Search(text) if known.insert(text.as_str()) => {
                    all.sql(" UNION ALL SELECT x.id FROM ").sql(table);
                    all.sql(" x WHERE x.workspace_id = $1 AND x.search LIKE ");
                    all.bind(anywhere(text));
                }
                Finding::Index(ids) if known.insert(ids) => {
                    all.sql(" UNION ALL ").finds(ids, &seen.text);
                }
                _ => {}
            }
        }
        all.sql("))");
        Ok(())
    }

    /// Those of `found` that come after this row, up to a limit, in their order.
    fn after(&self, all: &mut Statement, from: Option<&Cursor>, limit: i64) -> Result<(), Failure> {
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
                all.bind(written(&keys[at])?).sql(cast(by.field, by.is));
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
                all.sql("= ").bind(written(key)?);
                all.sql(cast(by.field, by.is)).sql(" AND ");
            }
        }
        Ok(())
    }

    /// The order of the list, for the rows with this name.
    fn in_order(&self, all: &mut Statement, rows: &'static str) {
        all.sql(" ORDER BY ");
        for (at, by) in self.order.iter().enumerate() {
            all.sql(rows).sql(".k").at(at);
            all.sql(if by.descending { " DESC" } else { "" })
                .sql(" NULLS LAST, ");
        }
        all.sql(rows).sql(".id");
    }

    /// The keys of a row as texts, for the cursor.
    fn keys(&self, all: &mut Statement, rows: &'static str) {
        for at in 0..self.order.len() {
            all.sql(if at == 0 { "ARRAY[" } else { ", " });
            all.sql(rows).sql(".k").at(at).sql("::text");
        }
        all.sql("]");
    }

    /// The rows without the one that was only asked for to see whether there are more.
    fn page<T>(
        &self,
        mut rows: Vec<T>,
        limit: i64,
        last: impl Fn(&T) -> (Uuid, Vec<Option<String>>),
    ) -> Listed<T> {
        let limit = usize::try_from(limit).unwrap_or_default();
        let more = rows.len() > limit;
        rows.truncate(limit);
        let next = rows
            .last()
            .filter(|_| more)
            .map(last)
            .map(|(id, keys)| Cursor {
                values: [self.name().into()]
                    .into_iter()
                    .chain(keys.into_iter().map(Value::from))
                    .collect(),
                id,
            });
        Listed { rows, next }
    }

    fn first(
        &self,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<Statement, Failure> {
        let table = self.kind.table();
        let mut all = self.found(workspace)?;
        // Every save keeps how many there are, and only a part of them has to be counted.
        if self.conditions.is_empty() && self.words.is_empty() && !self.trash {
            all.sql("SELECT coalesce((SELECT c.count FROM record_counts c WHERE c.workspace_id = $1 AND c.kind = ");
            all.bind(self.kind.name()).sql("), 0)");
        } else {
            all.sql("SELECT (SELECT count(*) FROM found)");
        }
        all.sql(", ARRAY(SELECT jsonb_build_object('keys', ");
        self.keys(&mut all, "p");
        all.sql(", 'row', ");
        all.sql(table.row).sql("(z)) FROM (");
        self.after(&mut all, from, limit + 1)?;
        all.sql(") p JOIN ")
            .sql(table.name)
            .sql(" z ON z.workspace_id = $1 AND z.id = p.id");
        self.in_order(&mut all, "p");
        all.sql(")");
        Ok(all)
    }

    /// The rows after `from`, and how many the whole list has.
    pub(super) async fn rows(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<(Listed<Row>, i64), Failure> {
        let mut all = self.first(workspace, from, limit)?;
        let (count, rows): (i64, Vec<Json<Keyed>>) = all
            .0
            .build_query_as()
            .persistent(false)
            .fetch_one(db)
            .await?;
        let rows = rows.into_iter().map(|Json(row)| row).collect();
        let listed = self.page(rows, limit, |last: &Keyed| {
            (last.row.id(), last.keys.clone())
        });
        let rows = listed.rows.into_iter().map(|one| one.row).collect();
        Ok((
            Listed {
                rows,
                next: listed.next,
            },
            count,
        ))
    }

    /// Where the shown fields say what somebody looks for, in the order of the list, and in how
    /// many cells altogether.
    pub(super) async fn hits(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<(Listed<Hit>, i64), Failure> {
        let Some(seen) = &self.seen else {
            // `fold` left nothing of what somebody typed, such as an accent by itself.
            return Ok((
                Listed {
                    rows: Vec::new(),
                    next: None,
                },
                0,
            ));
        };
        let words = |all: &mut Statement, between, before, after| {
            for at in 0..seen.words() {
                all.sql(if at == 0 { "" } else { between });
                all.sql(before).at(at).sql(after);
            }
        };
        let mut all = self.found_with(workspace, true)?;
        all.sql("SELECT p.id, ");
        self.keys(&mut all, "p");
        all.sql(" AS keys, ARRAY[");
        words(&mut all, ", ", "coalesce(p.w", ", 0)::bigint");
        all.sql("] AS fits, c.count FROM (SELECT coalesce(sum(");
        words(&mut all, " + ", "bit_count(w", "::bigint::bit(64))");
        // It says how many there are also when none is behind the cursor.
        all.sql("), 0)::bigint AS count FROM found) c LEFT JOIN (");
        self.after(&mut all, from, limit + 1)?;
        all.sql(") p ON true");
        self.in_order(&mut all, "p");
        let rows: Vec<Counted> = all
            .0
            .build_query_as()
            .persistent(false)
            .fetch_all(db)
            .await?;
        let count = rows.first().map_or(0, |row| row.count);
        let rows = rows.into_iter().filter_map(|row| {
            let Counted { id, keys, fits, .. } = row;
            id.map(|id| Hit { id, keys, fits })
        });
        let rows = rows.collect();
        let last = |last: &Hit| (last.id, last.keys.clone());
        Ok((self.page(rows, limit, last), count))
    }

    /// The same list with nothing but the IDs.
    pub(super) async fn ids(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<Listed<Uuid>, Failure> {
        let mut all = self.found(workspace)?;
        all.sql("SELECT p.id, ");
        self.keys(&mut all, "p");
        all.sql(" FROM (");
        self.after(&mut all, from, limit + 1)?;
        all.sql(") p");
        self.in_order(&mut all, "p");
        // PostgreSQL plans it for these values and keeps nothing. The next one asks for something else.
        let rows: Vec<(Uuid, Vec<Option<String>>)> = all
            .0
            .build_query_as()
            .persistent(false)
            .fetch_all(db)
            .await?;
        let listed = self.page(rows, limit, |(id, keys)| (*id, keys.clone()));
        let rows = listed.rows.into_iter().map(|(id, _)| id).collect();
        Ok(Listed {
            rows,
            next: listed.next,
        })
    }
}

/// A key as the cursor has it.
fn written(key: &Value) -> Result<String, Failure> {
    let text = key.as_str().ok_or(Failure::InvalidRequest)?;
    Ok(text.to_owned())
}

impl By<'_> {
    /// What the list sorts by, as the key at this place.
    fn key(&self, all: &mut Statement, at: usize) -> Result<(), Failure> {
        match (self.is, self.field.stored) {
            (Type::Choice { options, .. }, stored) => {
                // By their place, which is the order of this list.
                let ids = options.iter().map(|Choice { id, .. }| *id);
                all.sql("array_position(");
                if matches!(stored, Stored::Own) {
                    all.bind(ids.map(|id| id.to_string()).collect::<Vec<_>>());
                } else {
                    all.bind(ids.collect::<Vec<_>>());
                }
                all.sql(", ").value(self.field)?.sql(")");
            }
            (Type::Person, _) => {
                all.sql("p").at(at).sql(".name");
            }
            (_, Stored::Elsewhere(at)) => {
                all.sql(at.order.unwrap_or(at.value));
            }
            _ => {
                all.value(self.field)?;
            }
        }
        // Only a text has an order to choose.
        if let Some((_, order)) = cast(self.field, self.is).split_once(' ') {
            all.sql(" ").sql(order);
        }
        Ok(())
    }
}

impl Fits<'_> {
    fn write(&self, all: &mut Statement) -> Result<(), Failure> {
        if self.or_empty {
            let fits = |test| Fits {
                test,
                or_empty: false,
                ..*self
            };
            all.sql("(");
            fits(self.test.clone()).write(all)?;
            all.sql(" OR ");
            fits(Test::Empty).write(all)?;
            all.sql(")");
            return Ok(());
        }
        let several = match self.field.stored {
            Stored::Elsewhere(at) => at.all,
            _ => None,
        };
        let Some(several) = several else {
            return self.test(all, |all| all.value(self.field).map(|_| ()));
        };
        // One of the values has to fit, and for these two none may.
        let (none, test) = match &self.test {
            Test::IsNot(ids) => (true, &Test::Is(ids.clone())),
            Test::Empty => (true, &Test::Filled),
            test => (false, test),
        };
        all.sql(if none {
            "NOT EXISTS (SELECT "
        } else {
            "EXISTS (SELECT "
        });
        all.sql(several.from).sql(" AND ");
        if let (Test::Contains(text), Type::Email | Type::Domain) = (test, self.is) {
            // The key has no capital letters. Only a few are written in another way than that.
            all.sql("(v.key LIKE ").bind(anywhere(text));
            all.sql(" OR v.written <> v.key AND fold(v.written) LIKE ")
                .bind(anywhere(text));
            all.sql(")");
        } else {
            let one = Fits {
                field: self.field,
                is: self.is,
                test: test.clone(),
                or_empty: false,
            };
            one.test(all, |all| {
                all.sql(several.one);
                Ok(())
            })?;
        }
        all.sql(")");
        Ok(())
    }

    /// Whether one value fits.
    fn test(
        &self,
        all: &mut Statement,
        value: impl Fn(&mut Statement) -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let Self {
            field, is, test, ..
        } = self;
        // Each of these is `value`, a sign and what to compare with.
        match test {
            Test::Contains(text) => match is {
                Type::Email | Type::Domain | Type::Phone => {
                    let text = match is {
                        Type::Phone => digits(text).unwrap_or_else(|| text.clone()),
                        _ => text.clone(),
                    };
                    value(all)?;
                    all.sql(" LIKE ").bind(anywhere(&text));
                }
                _ => {
                    if field.searched {
                        // The text is in there as well, and the index finds it.
                        all.sql("r.search LIKE ").bind(anywhere(text)).sql(" AND ");
                    }
                    all.sql("fold(");
                    value(all)?;
                    all.sql(") LIKE ").bind(anywhere(text));
                }
            },
            Test::Is(ids) => {
                value(all)?;
                all.one_of(field, ids);
            }
            Test::IsNot(ids) => {
                // Whoever says nothing is not one of them either.
                all.sql("(");
                value(all)?;
                all.one_of(field, ids).sql(") IS NOT TRUE");
            }
            Test::MoreThan(number) | Test::LessThan(number) => {
                value(all)?;
                all.sql(if matches!(test, Test::MoreThan(_)) {
                    " > "
                } else {
                    " < "
                });
                let own = matches!(field.stored, Stored::Own);
                all.bind(number.clone()).sql(if own {
                    "::text::jsonb"
                } else {
                    "::text::numeric"
                });
            }
            Test::Before(day) => {
                value(all)?;
                all.sql(" < ").day(is, &Day::Given(day.clone()));
            }
            Test::After(day) => {
                value(all)?;
                all.sql(" >= ").day(is, &Day::After(day.clone()));
            }
            Test::InLast(days) => {
                all.sql("(");
                value(all)?;
                all.sql(" >= ").day(is, &Day::Ago(*days)).sql(" AND ");
                value(all)?;
                // Not a day that is still to come.
                all.sql(" < ").day(is, &Day::Ago(-1)).sql(")");
            }
            Test::MoreThanAgo(days) => {
                value(all)?;
                all.sql(" < ").day(is, &Day::Ago(*days));
            }
            Test::During(Period { unit, by }) => {
                let (first, after) = match unit {
                    Some(unit) => (Day::Begins(*unit, *by), Day::Begins(*unit, by + 1)),
                    None => (Day::Ago(-by), Day::Ago(-by - 1)),
                };
                all.sql("(");
                value(all)?;
                all.sql(" >= ").day(is, &first).sql(" AND ");
                value(all)?;
                all.sql(" < ").day(is, &after).sql(")");
            }
            Test::Empty | Test::Filled => {
                value(all)?;
                all.sql(if matches!(test, Test::Empty) {
                    " IS NULL"
                } else {
                    " IS NOT NULL"
                });
            }
        }
        Ok(())
    }
}

impl Word {
    fn write(&self, all: &mut Statement, kind: &dyn Kind) {
        let table = kind.table();
        if self.indexed {
            all.sql(" AND r.id IN (SELECT x.id FROM ").sql(table.name);
            all.sql(" x WHERE x.workspace_id = $1 AND ")
                .like("x.search", &self.ways);
            for beside in table.beside {
                all.sql(" UNION ALL ")
                    .sql(beside.ids)
                    .like(beside.search, &self.ways);
            }
        } else {
            all.sql(" AND (").like("r.search", &self.ways);
            for beside in table.beside {
                all.sql(" OR r.id IN (")
                    .sql(beside.ids)
                    .like(beside.search, &self.ways)
                    .sql(")");
            }
        }
        all.sql(")");
    }
}
