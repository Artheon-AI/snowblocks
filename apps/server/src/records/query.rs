//! Which records a list has, and in which order. One request becomes one statement here, made of
//! the pieces that the kinds and the types of the fields give. `docs/adr/0019-lists-of-any-size.md`
//! says why it works this way.
//!
//! `found_with` below puts it together. What it consists of is in `query/`: the conditions, what
//! somebody looks for, and the order, which all write into the one `Statement`.
mod asked;
mod condition;
mod named;
mod order;
mod search;
mod sparse;
mod statement;
mod sums;
pub(super) mod timeline;
mod writers;

use std::collections::BTreeSet;

use serde::Deserialize;
use sqlx::types::Json;
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

pub(crate) use self::asked::Cut;
use self::asked::fold;
pub(super) use self::asked::{Asked, OnBoard};
use self::condition::{Fits, Test};
use self::named::{BEGINS, Named};
use self::order::{By, Listed};
use self::search::{Cell, Seen, Word};
use self::statement::Statement;
use super::cursor::Cursor;
use super::field::{Description, LONGEST_NAME, Stored, Type, find as described};
use super::kind::{Kind, Row};
use crate::platform::Failure;

pub(super) use self::condition::operators;
pub(crate) use self::condition::{Condition, Operator};
pub(crate) use self::order::{Days, Sort};
pub(crate) use self::sums::{Adds, Each, Share, Sums, Worth};
pub(super) use self::sums::{Placed, Valued, cards, each, together};
pub(super) use self::writers::overall;
pub(crate) use self::writers::{Overall, Writer};

const MOST_CONDITIONS: usize = 20;
/// The most fields that one list is sorted by.
const MOST_SORTS: usize = 10;
const MOST_SHOWN: usize = 100;

/// Every table has it, whether it is one field of the kind or made of several.
static NAME: Description = Description::new("name", "Name", Type::line(LONGEST_NAME)).searched();
/// The order of the trash.
static TRASHED: Description = Description::new("trashed_at", "Deleted", Type::Moment);

/// Read each target once, using the same short rows as a list. A card's
/// next step is already a link, so it needs no further lookup by deal.
pub(super) async fn linked(
    db: &mut PgConnection,
    workspace: Uuid,
    mut groups: Vec<(&'static dyn Kind, Vec<Uuid>)>,
) -> Result<Vec<super::answer::Record>, Failure> {
    use super::answer::Record;

    if groups.is_empty() {
        return Ok(Vec::new());
    }
    let mut statement = Statement::new(workspace);
    for (at, (kind, ids)) in groups.iter_mut().enumerate() {
        let table = kind.table();
        if at != 0 {
            statement.sql(" UNION ALL ");
        }
        statement
            .sql("SELECT ")
            .at(at)
            .sql(", row FROM ")
            .sql(table.name)
            .sql(" r CROSS JOIN LATERAL ")
            .sql(table.row)
            .sql("(r) row WHERE r.workspace_id = $1 AND r.id = ANY(")
            .bind(std::mem::take(ids))
            .sql(")");
    }
    let rows: Vec<(i32, Json<Row>)> = statement.build_query_as().fetch_all(db).await?;
    let mut linked = Vec::with_capacity(rows.len());
    for (at, Json(row)) in rows {
        let at = usize::try_from(at).map_err(|_| Failure::Unavailable)?;
        let (kind, _) = groups.get(at).ok_or(Failure::Unavailable)?;
        linked.push(Record::new(*kind, &row.loaded(kind.fields())));
    }
    Ok(linked)
}

/// What a value of this field is. A main one is what its field has.
fn kept<'a>(all: &'a [Description], field: &'a Description) -> &'a Type {
    match field.is {
        Type::MainOf(of) => described(all, of).map_or(&field.is, |of| &of.is),
        _ => &field.is,
    }
}

/// The field that a list can sort or filter by.
fn listed<'a>(all: &'a [Description], key: &str) -> Option<&'a Description> {
    let parts = all.iter().flat_map(Description::parts);
    let mut every = all
        .iter()
        .chain(parts.map(|part| &part.is))
        .chain((key == "name").then_some(&NAME));
    every.find(|one| one.key == key)
}

/// What a table shows that has these fields.
fn cells<'a>(
    kind: &dyn Kind,
    all: &'a [Description],
    shown: &[String],
) -> Result<Vec<Cell<'a>>, Failure> {
    let table = kind.table();
    let cell = |key: &String| {
        let field = listed(all, key).ok_or(Failure::InvalidRequest)?;
        let is_name = key == "name";
        let hidden = table.at_name.iter();
        let hidden = hidden.filter(|field| is_name && !shown.iter().any(|one| one == *field));
        Ok(Cell {
            field,
            is: kept(all, field),
            says: field.says.or(table.called.filter(|_| is_name)),
            hidden: hidden.filter_map(|key| listed(all, key)?.says).collect(),
        })
    };
    shown.iter().map(cell).collect()
}

fn fits<'a>(all: &'a [Description], one: &Condition) -> Result<Fits<'a>, Failure> {
    let Condition {
        field,
        is,
        value,
        or_empty,
    } = one;
    let field = listed(all, field).ok_or(Failure::InvalidRequest)?;
    let kept = kept(all, field);
    let test = Some(()).filter(|()| operators(all, field).contains(is));
    let test = test.and_then(|()| Test::read(kept, *is, value));
    let test = test.ok_or(Failure::InvalidRequest)?;
    if *or_empty && matches!(test, Test::Empty | Test::Filled) {
        return Err(Failure::InvalidRequest);
    }
    Ok(Fits {
        field,
        is: kept,
        test,
        or_empty: *or_empty,
    })
}

/// A list, read and ready to be asked for.
pub(super) struct Query<'a> {
    pub(super) uses_today: bool,
    kind: &'static dyn Kind,
    /// The first one counts most. There is always one.
    order: Vec<By<'a>>,
    conditions: Vec<Fits<'a>>,
    /// One of these is enough. Without any they say nothing.
    any: Vec<Fits<'a>>,
    words: Vec<Word>,
    named: Option<Named>,
    /// Only these, which somebody else looked for.
    among: Option<Vec<Uuid>>,
    seen: Option<Seen<'a>>,
    trash: bool,
    /// Whether its person asks for nothing but an order.
    plain: bool,
    /// The ways in which a board splits the list, each by a field and only where that fits.
    cuts: Vec<(&'a Description, Option<Fits<'a>>)>,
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

#[derive(Deserialize)]
struct Keyed {
    row: Row,
    keys: Vec<Option<String>>,
}

/// What `found` has of each row beside its ID and its part.
#[derive(Clone, Copy)]
enum With<'a> {
    /// Nothing, for whoever only counts.
    Parts,
    /// What it is worth, as `one`, `chance` and `valued`, for whoever adds up. That needs no order,
    /// which can take longer than all the rest.
    Worth(&'a Worth),
    /// The amount of a field, which is what a list of this kind adds up.
    Adds(&'a Adds),
    /// What it is worth and the keys, for a board with its first cards.
    Board(&'a Worth),
    /// The keys that order the list.
    Keys,
    /// The keys, and which of the shown fields say what somebody looks for, as the bits of `w0` and
    /// so on.
    Hits,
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
        let mut order = match asked.sort {
            [] if asked.trash => vec![by(&TRASHED, true)],
            [] if !asked.board.order.is_empty() => {
                let rule = asked.board.order.iter();
                rule.map(|field| by(field, false)).collect()
            }
            [] => vec![by(field("name")?, false)],
            several => {
                let several = several
                    .iter()
                    .map(|one| Ok(by(field(&one.field)?, one.descending)));
                several.collect::<Result<_, Failure>>()?
            }
        };
        if asked.conditions.len() + asked.any.len() > MOST_CONDITIONS
            || asked.shown.len() > MOST_SHOWN
            || order.len() > MOST_SORTS
        {
            return Err(Failure::InvalidRequest);
        }
        let shown = cells(kind, all, asked.shown)?;
        let fits = |one: &Condition| fits(all, one);
        let conditions = asked.conditions.iter().chain(asked.board.also).map(fits);
        let mut conditions = conditions.collect::<Result<Vec<_>, Failure>>()?;
        if let Some(by) = asked.by {
            conditions.extend(by.fits(kind, all)?);
        }
        let any = asked.any.iter().map(fits);
        let mut any = any.collect::<Result<Vec<_>, Failure>>()?;
        let cuts = asked.board.cuts.iter().map(|cut| {
            let when = cut.when.as_ref().map(fits).transpose()?;
            Ok((field(cut.field)?, when))
        });
        let cuts = cuts.collect::<Result<Vec<_>, Failure>>()?;
        let every = conditions.iter_mut().chain(&mut any);
        let texts = every.filter_map(|one| match &mut one.test {
            Test::Contains(text) => Some(text),
            _ => None,
        });
        let [named, search] = fold(db, [asked.named, asked.search], texts.collect()).await?;
        let named = Named::read(kind, &named);
        if named.is_some() {
            order.insert(0, by(&BEGINS, false));
        }
        let words: BTreeSet<_> = search.split_whitespace().collect();
        let is_elsewhere = |by: &By<'_>| matches!(by.field.stored, Stored::Elsewhere(_));
        let plain = words.is_empty()
            && named.is_none()
            && asked.conditions.is_empty()
            && asked.any.is_empty()
            && asked.board.among.is_none()
            && asked.by.is_none()
            && (asked.sort.is_empty() || !order.iter().any(is_elsewhere));
        let uses_today = shown.iter().any(|cell| matches!(cell.is, Type::Days))
            || order.iter().any(|by| matches!(by.is, Type::Days))
            || conditions
                .iter()
                .chain(&any)
                .chain(cuts.iter().filter_map(|(_, when)| when.as_ref()))
                .any(Fits::uses_today);
        let seen = Seen::read(db, workspace, shown, search.trim(), asked.time_zone).await?;
        Ok(Self {
            kind,
            uses_today: uses_today || seen.as_ref().is_some_and(Seen::uses_today),
            order,
            conditions,
            any,
            words: words.into_iter().map(Word::new).collect(),
            named,
            among: asked.board.among.map(<[_]>::to_vec),
            seen,
            trash: asked.trash,
            plain,
            cuts,
        })
    }

    /// The fields that a record is asked for, whether all of it has to fit or a part.
    fn asked(&self) -> impl Iterator<Item = &'a Description> {
        self.conditions.iter().chain(&self.any).map(|one| one.field)
    }

    /// Whether it has every record of the kind that is not in the trash, or all that are.
    pub(super) fn takes_all(&self) -> bool {
        self.conditions.is_empty()
            && self.any.is_empty()
            && self.words.is_empty()
            && self.named.is_none()
            && self.among.is_none()
    }

    /// The cells that the search looks at because a table shows them.
    fn cells(&self) -> impl Iterator<Item = &Cell<'a>> {
        self.seen.iter().flat_map(|seen| &seen.cells)
    }

    /// The kinds whose records decide what is in the list and in which order.
    pub(super) fn depends_on(&self) -> Vec<&'static str> {
        let fields = self
            .asked()
            .chain(self.cells().map(|cell| cell.field))
            .chain(self.order.iter().map(|by| by.field));
        let mut kinds = vec![self.kind.name()];
        for field in fields {
            if let Stored::Elsewhere(at) = field.stored {
                kinds.extend(at.reads);
            }
            // A link and its parts lose the value from view when the other end goes to the trash.
            let name = field
                .key
                .split_once('.')
                .map_or(&*field.key, |(name, _)| name);
            if let Some(link) = described(self.kind.fields(), name).and_then(Description::link) {
                kinds.extend(link.kinds());
            }
        }
        // The first words of a document can also show the names of linked records.
        if !self.words.is_empty() || self.kind.fields().iter().any(|field| field.document) {
            kinds.extend(self.kind.table().beside.iter().map(|one| one.kind));
        }
        kinds.sort_unstable();
        kinds.dedup();
        kinds
    }

    /// What is in the list, as `found` with the key that orders it.
    fn found(&self, workspace: Uuid) -> Result<Statement, Failure> {
        self.found_with(workspace, With::Keys)
    }

    /// All of them have only the rows in which a shown field says what somebody looks for.
    fn found_with(&self, workspace: Uuid, with: With<'_>) -> Result<Statement, Failure> {
        let mut all = Statement::new(workspace);
        // Without a condition the count and the first rows each take the shortest way, which is
        // often an index alone. With one it is worked out once for both. Whoever only counts reads
        // it once anyway.
        let is_whole = self.takes_all() || matches!(with, With::Parts);
        // With a single use (IDs or groups by day), let PostgreSQL read in index
        // order and stop at the limit. Two uses still share the work by default.
        all.sql(", found AS ");
        if is_whole {
            all.sql("NOT MATERIALIZED ");
        }
        all.sql("(");
        self.rows_with(&mut all, with)?;
        all.sql(") ");
        Ok(all)
    }

    /// Each row of the list with what `found` has of it.
    fn rows_with(&self, all: &mut Statement, with: With<'_>) -> Result<(), Failure> {
        let table = self.kind.table();
        let hits = matches!(with, With::Hits);
        let order = match with {
            With::Parts | With::Worth(_) | With::Adds(_) => &[],
            With::Board(_) | With::Keys | With::Hits => &self.order[..],
        };
        if hits {
            all.sql("SELECT * FROM (");
        }
        all.sql("SELECT r.id");
        self.sort_keys(all, order)?;
        for (at, (field, when)) in self.cuts.iter().enumerate() {
            all.sql(", CASE WHEN ");
            match when {
                Some(when) => when.write(all)?,
                None => drop(all.sql("true")),
            }
            all.sql(" THEN ").value(field)?.sql(" END AS part").at(at);
        }
        if let With::Worth(worth) | With::Board(worth) = with {
            all.sql(", ").sql(worth.one).sql(" AS one, ");
            all.sql(worth.chance).sql(" AS chance, ");
            all.sql(worth.valued).sql(" AS valued");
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
        let added = if let With::Adds(Adds {
            field,
            without_rate,
        }) = with
        {
            all.sql(", ").value(field)?;
            all.sql(" AS one, ").sql(without_rate);
            all.sql(" AS without_rate");
            Some(*field)
        } else {
            None
        };
        all.sql(" FROM ").sql(table.name).sql(" r");
        self.join(all, order, added)?;
        if let With::Worth(worth) | With::Board(worth) = with {
            all.sql(worth.joins);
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
            one.write(all)?;
        }
        for (at, one) in self.any.iter().enumerate() {
            all.sql(if at == 0 { " AND (" } else { " OR " });
            one.write(all)?;
        }
        all.sql(if self.any.is_empty() { "" } else { ")" });
        if let Some(among) = &self.among {
            // To plan a list of thousands of IDs would take as long as to read them.
            all.sql(" AND r.id IN (SELECT unnest(")
                .bind(among.clone())
                .sql("))");
        }
        if let Some(named) = &self.named {
            named.write(all);
        }
        self.narrow(all)?;
        let Some(seen) = &self.seen else {
            for word in &self.words {
                word.write(all, self.kind, self.words.len() == 1);
            }
            return Ok(());
        };
        if hits {
            // Without the offset PostgreSQL would work each of them out twice.
            all.sql(" OFFSET 0) s WHERE ");
            for at in 0..seen.words() {
                all.sql(if at == 0 { "w" } else { " OR w" }).at(at);
                all.sql(" <> 0");
            }
            return Ok(());
        }
        for (at, cell) in seen.cells.iter().enumerate() {
            all.sql(if at == 0 { " AND (" } else { " OR " });
            all.says(cell, seen)?;
        }
        all.sql(")");
        Ok(())
    }

    /// What the fields of `found` need beside its table, and the one that is added up.
    fn join(
        &self,
        all: &mut Statement,
        order: &[By<'_>],
        added: Option<&Description>,
    ) -> Result<(), Failure> {
        let mut joined: Vec<&str> = Vec::new();
        let cuts = self.cuts.iter();
        let cuts =
            cuts.flat_map(|(field, when)| [Some(*field), when.as_ref().map(|one| one.field)]);
        // A condition on several values already has its own EXISTS. Only
        // an order or a shown cell needs the join for the first value.
        let conditions = self
            .asked()
            .filter(|field| !matches!(field.stored, Stored::Elsewhere(at) if at.all.is_some()));
        let fields = conditions.chain(cuts.flatten());
        let ordered = order.iter().filter(|by| self.local_key(by).is_none());
        let fields = fields.chain(ordered.map(|by| by.field)).chain(added);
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
        for (at, by) in order.iter().enumerate() {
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
        Ok(())
    }

    fn first(
        &self,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
        days: Option<&Days>,
    ) -> Result<Statement, Failure> {
        let table = self.kind.table();
        let count_only = limit == 0 && from.is_none();
        let mut all = if !count_only
            && from.is_none()
            && let Some(sparse) = self.sparse(workspace, limit + 1)?
        {
            sparse
        } else {
            let mut all = if count_only {
                self.found_with(workspace, With::Parts)?
            } else {
                self.found(workspace)?
            };
            if let Some(days) = days {
                all.sql("SELECT ").bind(days.total());
            } else if self.takes_all() && !self.trash {
                all.sql("SELECT ");
                self.total(&mut all);
            } else {
                all.sql("SELECT (SELECT count(*) FROM found)");
            }
            all
        };
        if count_only {
            all.sql(", ARRAY[]::json[]");
            return Ok(all);
        }
        all.sql(", ARRAY(SELECT json_build_object('keys', ");
        self.keys(&mut all, "p");
        all.sql(", 'row', row) FROM (");
        self.after(&mut all, from, limit + 1)?;
        all.sql(") p JOIN ")
            .sql(table.name)
            .sql(" z ON z.workspace_id = $1 AND z.id = p.id");
        all.sql(" CROSS JOIN LATERAL ")
            .sql(table.row)
            .sql("(z) row");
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
        days: Option<&Days>,
    ) -> Result<(Listed<Row>, i64), Failure> {
        let mut all = self.first(workspace, from, limit, days)?;
        let (count, rows): (i64, Vec<Json<Keyed>>) =
            all.build_query_as().persistent(false).fetch_one(db).await?;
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
        let mut all = self.found_with(workspace, With::Hits)?;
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
        let rows: Vec<Counted> = all.build_query_as().persistent(false).fetch_all(db).await?;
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
        let rows = self.keyed(db, workspace, from, limit + 1).await?;
        let listed = self.page(rows, limit, |(id, keys)| (*id, keys.clone()));
        let rows = listed.rows.into_iter().map(|(id, _)| id).collect();
        Ok(Listed {
            rows,
            next: listed.next,
        })
    }

    /// Up to `limit` IDs after `from`, each with its keys.
    pub(super) async fn keyed(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
    ) -> Result<Vec<(Uuid, Vec<Option<String>>)>, Failure> {
        let mut all = self.found(workspace)?;
        all.sql("SELECT p.id, ");
        self.keys(&mut all, "p");
        all.sql(" FROM (");
        self.after(&mut all, from, limit)?;
        all.sql(") p");
        self.in_order(&mut all, "p");
        // PostgreSQL plans it for these values and keeps nothing. The next one asks for something else.
        Ok(all.build_query_as().persistent(false).fetch_all(db).await?)
    }

    /// The keys that these records have now, of those that are in the list.
    pub(super) async fn now(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        ids: Vec<Uuid>,
    ) -> Result<Vec<(Uuid, Vec<Option<String>>)>, Failure> {
        let mut all = self.found(workspace)?;
        all.sql("SELECT p.id, ");
        self.keys(&mut all, "p");
        all.sql(" FROM found p WHERE p.id = ANY(")
            .bind(ids)
            .sql(")");
        Ok(all.build_query_as().persistent(false).fetch_all(db).await?)
    }
}
