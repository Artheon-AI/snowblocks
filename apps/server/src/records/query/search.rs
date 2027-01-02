//! What somebody looks for: the words by which a record is found, and the text that the cells of a
//! table say.
use std::collections::BTreeSet;

use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use super::statement::{Statement, anywhere};
use super::{PLACES, Query};
use crate::platform::Failure;
use crate::records::field::{Description, Says, Stored, Type};
use crate::records::kind::Kind;

/// A word that somebody looks for, in each way in which it can be written.
pub(super) struct Word {
    ways: Vec<String>,
    /// PostgreSQL finds three letters or digits in a row by the index. For less it reads all.
    indexed: bool,
}

fn is_indexed(text: &str) -> bool {
    let mut parts = text.split(|letter: char| !letter.is_ascii_alphanumeric());
    parts.any(|part| part.len() >= 3)
}

/// The digits of a number that has no letters, as the key of a phone has them.
pub(super) fn digits(word: &str) -> Option<String> {
    if word.chars().any(char::is_alphabetic) {
        return None;
    }
    let digits: String = word.chars().filter(char::is_ascii_digit).collect();
    let digits = digits.strip_prefix("00").unwrap_or(&digits);
    (!digits.is_empty()).then(|| digits.to_owned())
}

impl Word {
    pub(super) fn new(word: &str) -> Self {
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

/// What a search looks for in the fields that a table shows.
pub(super) struct Seen<'a> {
    pub(super) cells: Vec<Cell<'a>>,
    /// All that was typed, as `fold` made it.
    text: String,
    /// Only if a cell with a day can say it.
    now: Option<Now>,
    /// The people and the options that are called so.
    people: Vec<Uuid>,
    options: Vec<Uuid>,
}

impl<'a> Seen<'a> {
    /// Only the name needs the records themselves, and its index supplies
    /// the candidates. Every other cell can read the typed copy directly.
    pub(super) fn in_copy(&self) -> bool {
        self.cells.iter().any(|cell| cell.field.slot().is_some())
            && self.cells.iter().all(|cell| {
                cell.field.slot().is_some()
                    || (cell.field.key == "name"
                        && is_indexed(&self.text)
                        && cell.hidden.is_empty()
                        && cell.joins().next().is_none()
                        && matches!(cell.by(self), Finding::Search(_)))
            })
    }

    pub(super) const fn uses_today(&self) -> bool {
        self.now.is_some()
    }

    pub(super) async fn read(
        db: &mut PgConnection,
        workspace: Uuid,
        cells: Vec<Cell<'a>>,
        text: &str,
        time_zone: Option<&str>,
    ) -> Result<Option<Self>, Failure> {
        if cells.is_empty() || text.is_empty() {
            return Ok(None);
        }
        let is_day = |cell: &Cell| matches!(cell.is, Type::Date { .. } | Type::Moment);
        let now = if cells.iter().any(is_day) && can_be_day(text) {
            Some(Now::read(db, workspace, time_zone).await?)
        } else {
            None
        };
        let people = if cells
            .iter()
            .any(|cell| matches!(cell.is, Type::Person { .. }))
        {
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
            Type::Person { .. } => self.people.clone(),
            Type::Choice { options, .. } => {
                let ids = options.iter().map(|one| one.id);
                ids.filter(|id| self.options.contains(id)).collect()
            }
            _ => Vec::new(),
        }
    }

    /// How many numbers have a bit for each cell.
    pub(super) fn words(&self) -> usize {
        self.cells.len().div_ceil(PLACES)
    }
}

/// What a table shows of a field.
pub(super) struct Cell<'a> {
    pub(super) field: &'a Description,
    pub(super) is: &'a Type,
    pub(super) says: Option<Says>,
    /// Fields that the table does not show, and for which this cell stands.
    pub(super) hidden: Vec<Says>,
}
impl Cell<'_> {
    /// What has to be there to look into it.
    pub(super) fn joins(&self) -> impl Iterator<Item = &'static &'static str> {
        let own = match (self.says, self.field.stored) {
            (Some(says), _) => says.joins,
            (None, Stored::Elsewhere(at)) => at.joins,
            _ => &[],
        };
        let hidden = self.hidden.iter().flat_map(|says| says.joins);
        own.iter().chain(hidden)
    }

    /// By what the records are found for which it says something that is not shown.
    fn by_hidden(&self) -> impl Iterator<Item = Finding> {
        self.hidden
            .iter()
            .map(|says| says.ids.map_or(Finding::Reading, Finding::Index))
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
            Type::YesNo => Finding::Nothing,
            Type::Choice { .. } | Type::Person { .. } if seen.named(self.is).is_empty() => {
                Finding::Nothing
            }
            Type::Date { .. } | Type::Moment if seen.now.is_none() => Finding::Nothing,
            Type::Choice { .. }
            | Type::Person { .. }
            | Type::Count
            | Type::Number
            | Type::Days
            | Type::Money { .. }
            | Type::Date { .. }
            | Type::Moment => Finding::Reading,
            Type::Profile { .. } | Type::Website
                if !matches!(self.field.stored, Stored::Own(_)) || is_in_start(&seen.text) =>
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

/// Which day it is. A moment is on a day of whoever looks, and a date is one of the workspace.
#[derive(FromRow)]
struct Now {
    zone: String,
    today: String,
    at_work: String,
}
impl Now {
    /// The time zone of the workspace counts for both if PostgreSQL does not know the one of the reader.
    async fn read(
        db: &mut PgConnection,
        workspace: Uuid,
        zone: Option<&str>,
    ) -> Result<Self, Failure> {
        Ok(sqlx::query_as!(
            Self,
            r#"SELECT z.name AS "zone!", (now() AT TIME ZONE z.name)::date::text AS "today!",
                (now() AT TIME ZONE z.own)::date::text AS "at_work!"
            FROM (SELECT w.time_zone AS own, coalesce(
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

impl Statement {
    /// Whether the cell of a field has the text in it, as people read it there. `saysSo` in
    /// `look.ts` gives the same cells their colour.
    pub(super) fn says(
        &mut self,
        cell: &Cell,
        seen: &Seen,
        names: Option<&'static str>,
    ) -> Result<&mut Self, Failure> {
        if let Some(table) = names
            && cell.field.key == "name"
        {
            self.sql("r.id IN (SELECT r.id FROM ")
                .sql(table)
                .sql(" r WHERE r.workspace_id=$1 AND r.search LIKE ")
                .bind(anywhere(&seen.text))
                .sql(" AND (");
            self.says_itself(cell, seen)?;
            return Ok(self.sql("))"));
        }
        self.sql("(").says_itself(cell, seen)?;
        for says in &cell.hidden {
            self.sql(" OR ").finds(says.sql, &seen.text);
        }
        Ok(self.sql(")"))
    }

    fn says_itself(&mut self, cell: &Cell, seen: &Seen) -> Result<&mut Self, Failure> {
        let Cell {
            field, is, says, ..
        } = cell;
        let text = &*seen.text;
        if let Some(says) = says {
            let is_word = text.bytes().all(|one| one.is_ascii_alphanumeric());
            let short = says.word.filter(|_| is_word);
            return Ok(self.finds(short.unwrap_or(says.sql), text));
        }
        let own = matches!(field.stored, Stored::Own(_));
        match is {
            Type::Phone => match digits(text) {
                Some(digits) => {
                    self.value(field)?.sql(" LIKE ").bind(anywhere(&digits));
                }
                None => {
                    self.sql("false");
                }
            },
            Type::Choice { .. } | Type::Person { .. } => match &seen.named(is)[..] {
                [] => {
                    self.sql("false");
                }
                ids => {
                    self.value(field)?.one_of(field, ids);
                }
            },
            Type::Count | Type::Number | Type::Days => {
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
            Type::Money { .. } => {
                // A cell shows all of it, with its sign and with commas.
                let amount = text.replace([',', ' ', '€', '$', '£'], "");
                if amount.is_empty() {
                    self.sql("false");
                } else {
                    self.sql("amount(").value(field)?;
                    self.sql(") LIKE ").bind(anywhere(&amount));
                }
            }
            Type::Date { .. } | Type::Moment => match &seen.now {
                Some(Now {
                    zone,
                    today,
                    at_work,
                }) => {
                    self.sql("(SELECT lower(CASE WHEN y.day - y.now BETWEEN 2 AND 6 THEN to_char(y.day, 'FMDay') WHEN y.day = y.now THEN 'today' WHEN y.day - y.now = 1 THEN 'tomorrow' WHEN y.now - y.day = 1 THEN 'yesterday' WHEN abs(y.day - y.now) > 270 THEN to_char(y.day, 'FMDD Mon YYYY') ELSE to_char(y.day, 'FMDD Mon') END) FROM (SELECT ((");
                    self.value(field)?;
                    let now = if matches!(is, Type::Moment) {
                        self.sql(") AT TIME ZONE ").bind(zone.clone());
                        today
                    } else {
                        self.sql(")");
                        at_work
                    };
                    self.sql(")::date AS day, ").bind(now.clone());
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

    /// An absent value would take the slow path through unaccent in fold.
    /// After folding, compare bytes just as we do for the search index.
    pub(super) fn contains_text(
        &mut self,
        field: &Description,
        text: &str,
    ) -> Result<&mut Self, Failure> {
        self.sql("(")
            .value(field)?
            .sql(" IS NOT NULL AND fold(")
            .value(field)?
            .sql(") COLLATE \"C\" LIKE ")
            .bind(anywhere(text));
        Ok(self.sql(")"))
    }

    /// Whether the value of a field has the text in it.
    fn within(
        &mut self,
        field: &Description,
        text: &str,
        searched: bool,
    ) -> Result<&mut Self, Failure> {
        if field.slot().is_some() {
            return self.contains_text(field, text);
        }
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
}

impl Query<'_> {
    /// Only the rows that the indexes find for what somebody looks for in the shown fields, so that
    /// PostgreSQL works out what the cells say for a few and not for each.
    pub(super) fn narrow(&self, all: &mut Statement) -> Result<(), Failure> {
        let Some(seen) = &self.seen else {
            return Ok(());
        };
        let mut ways: Vec<_> = seen
            .cells
            .iter()
            .flat_map(|cell| {
                let hidden = cell.by_hidden().map(move |by| (cell, by));
                [(cell, cell.by(seen))].into_iter().chain(hidden)
            })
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
            all.says(cell, seen, None)?.sql(" OR ");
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
}

impl Word {
    /// Whoever looks for one word leaves it to PostgreSQL how. Of several, each finds its records once,
    /// or PostgreSQL looks for the second word again for each record that has the first.
    pub(super) fn write(&self, all: &mut Statement, kind: &dyn Kind, is_only: bool) {
        let table = kind.table();
        if self.indexed {
            all.sql(" AND r.id IN (");
            all.sql(if is_only {
                ""
            } else {
                "WITH has AS MATERIALIZED ("
            });
            all.sql("SELECT x.id FROM ").sql(table.name);
            all.sql(" x WHERE x.workspace_id = $1 AND ")
                .like("x.search", &self.ways);
            for beside in table.beside {
                all.sql(" UNION ALL ")
                    .sql(beside.ids)
                    .like(beside.search, &self.ways);
            }
            all.sql(if is_only { "" } else { ") SELECT id FROM has" });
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
