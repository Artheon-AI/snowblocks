//! Reads a board: how many records each column has, what they are worth, and its cards in their
//! order. It asks for them like a list does, so what is in a column and what that is worth is the same
//! everywhere. `docs/adr/0019-lists-of-any-size.md` says how fast it has to be.
use std::collections::{BTreeSet, HashMap};
use std::mem;

use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

use super::answer::{Reading, Record, Somebody, values};
use super::cursor::Cursor;
use super::field::{Choice, Type, find as described};
use super::kind::{Board, Kind, Kinds, find};
use super::list::MOST_IDS;
use super::query::{
    Asked, Condition, Cut, Each, OnBoard, Operator, Placed, Query, Share, Sort, cards,
};
use super::runs::{RunsOfRecords, said};
use super::shape::Shape;
use crate::platform::{Database, Failure, WorkspaceContext};

/// Which cards. Without a sort they are in the order of the board.
#[derive(Clone, Copy, Default)]
pub(crate) struct Cards<'a> {
    pub(crate) search: Option<&'a str>,
    /// Those that a search found before, in place of the search.
    pub(crate) among: Option<&'a [Uuid]>,
    pub(crate) sort: &'a [Sort],
    /// What the person asks for, and what the board adds to it.
    pub(crate) conditions: &'a [Condition],
    /// Of these the person wants one at least.
    pub(crate) any: &'a [Condition],
    pub(crate) also: &'a [Condition],
}

impl<'a> Cards<'a> {
    const fn asked(self, board: &Board, cuts: &'a [Cut]) -> Asked<'a> {
        Asked {
            search: self.search,
            named: None,
            shown: &[],
            time_zone: None,
            sort: self.sort,
            conditions: self.conditions,
            any: self.any,
            trash: false,
            by: None,
            board: OnBoard {
                also: self.also,
                among: self.among,
                order: board.order,
                cuts,
            },
        }
    }
}

/// The first cards of a column.
pub(crate) struct Head {
    pub(crate) cards: Vec<Uuid>,
    /// Where it goes on. None after the last one.
    pub(crate) next: Option<String>,
}

/// The IDs of a column, all of one moment.
pub(crate) struct Rest {
    pub(crate) ids: Vec<Uuid>,
    pub(crate) next: Option<String>,
}

/// Cards as an answer has them.
pub(crate) struct Told {
    pub(crate) records: Vec<Record>,
    pub(crate) linked: Vec<Record>,
    pub(crate) people: Vec<Somebody>,
    pub(crate) worth: Each,
    pub(crate) runs: RunsOfRecords,
}

/// A board at one moment, for whoever may read it.
pub(crate) struct ReadBoard {
    kinds: Kinds,
    kind: &'static dyn Kind,
    board: Board,
    reading: Reading,
    shape: Shape,
    depends_on: BTreeSet<&'static str>,
    uses_today: bool,
}

impl ReadBoard {
    pub(crate) async fn open(
        db: &Database,
        kinds: Kinds,
        kind: &str,
        workspace: &WorkspaceContext,
        token: &str,
    ) -> Result<Self, Failure> {
        let mut reading = Reading::open(db, workspace, token).await?;
        let kind = find(kinds, kind).ok_or(Failure::InvalidRequest)?;
        Ok(Self {
            kinds,
            kind,
            board: kind.board().ok_or(Failure::InvalidRequest)?,
            shape: Shape::read(reading.write.db(), kinds, reading.workspace).await?,
            reading,
            depends_on: BTreeSet::new(),
            uses_today: false,
        })
    }

    /// The options of a field, in their order, also those that the team removed.
    pub(crate) fn options(&self, field: &str) -> Vec<Choice> {
        match described(self.shape.of(self.kind), field).map(|of| &of.is) {
            Some(Type::Choice { options, .. }) => options.clone(),
            _ => Vec::new(),
        }
    }

    /// Those that a search finds, in whatever column. To look for them takes longer than all the rest,
    /// so a board does it once for all of its parts. None without a word to look for.
    pub(crate) async fn found(
        &mut self,
        search: Option<&str>,
    ) -> Result<Option<Vec<Uuid>>, Failure> {
        let (db, workspace) = (self.reading.write.db(), self.reading.workspace);
        let asked = Cards {
            search,
            ..Cards::default()
        };
        let asked = asked.asked(&self.board, &[]);
        let fields = self.shape.of(self.kind);
        let query = Query::read(db, workspace, (self.kind, fields), asked).await?;
        if query.takes_all() {
            return Ok(None);
        }
        self.uses_today |= query.uses_today;
        self.depends_on.extend(query.depends_on());
        Ok(Some(query.every(db, workspace).await?))
    }

    /// How many cards each of these parts has, and what they are worth together, for each way to
    /// split them. Of the first way it has the first cards of each part as well.
    pub(crate) async fn parts(
        &mut self,
        cards: Cards<'_>,
        by: Vec<(Cut, Vec<Uuid>)>,
        limit: usize,
    ) -> Result<(Vec<HashMap<Uuid, Share>>, HashMap<Uuid, Head>), Failure> {
        let (db, workspace) = (self.reading.write.db(), self.reading.workspace);
        let fields = self.shape.of(self.kind);
        let (cuts, of): (Vec<_>, Vec<_>) = by.into_iter().unzip();
        let asked = cards.asked(&self.board, &cuts);
        let query = Query::read(db, workspace, (self.kind, fields), asked).await?;
        self.uses_today |= query.uses_today;
        self.depends_on.extend(query.depends_on());
        let mut parts = query.parts(db, workspace, of, more_than(limit)).await?;
        let mut heads = HashMap::new();
        for (column, part) in parts.first_mut().into_iter().flatten() {
            let mut cards = mem::take(&mut part.cards);
            let next = Next::behind(&cards, limit, 0);
            let next = next.map(|next| next.text(&query)).transpose()?;
            cards.truncate(limit);
            let cards = cards.into_iter().map(|(id, _)| id).collect();
            heads.insert(*column, Head { cards, next });
        }
        Ok((parts, heads))
    }

    /// How many cards each of the requested columns has.
    pub(crate) async fn counts(
        &mut self,
        cards: Cards<'_>,
        ids: Vec<Uuid>,
    ) -> Result<HashMap<Uuid, i64>, Failure> {
        let (db, workspace) = (self.reading.write.db(), self.reading.workspace);
        let fields = self.shape.of(self.kind);
        let columns = [Cut {
            field: self.board.field,
            when: None,
        }];
        let asked = cards.asked(&self.board, &columns);
        let query = Query::read(db, workspace, (self.kind, fields), asked).await?;
        self.uses_today |= query.uses_today;
        self.depends_on.extend(query.depends_on());
        query.counts(db, workspace, ids).await
    }

    /// Up to 10,000 IDs of one column, for which `cards` has the condition.
    pub(crate) async fn rest(
        &mut self,
        cards: Cards<'_>,
        from: Option<&str>,
    ) -> Result<Rest, Failure> {
        let (db, workspace) = (self.reading.write.db(), self.reading.workspace);
        let fields = self.shape.of(self.kind);
        let asked = cards.asked(&self.board, &[]);
        let query = Query::read(db, workspace, (self.kind, fields), asked).await?;
        self.uses_today |= query.uses_today;
        self.depends_on.extend(query.depends_on());
        let limit = usize::try_from(MOST_IDS).unwrap_or_default();
        let most = more_than(limit);
        let (mut rows, mut before) = (Vec::new(), 0);
        let mut place = None;
        if let Some(text) = from {
            let next = Next::read(text, &query)?;
            before = next.before;
            let by_hand = query.key_of(self.board.by_hand);
            let (cursor, first) = next.now(db, workspace, &query, by_hand).await?;
            rows.extend(first);
            place = Some(cursor);
        }
        rows.extend(query.keyed(db, workspace, place.as_ref(), most).await?);
        let next = Next::behind(&rows, limit, before);
        rows.truncate(limit);
        Ok(Rest {
            next: next.map(|next| next.text(&query)).transpose()?,
            ids: rows.into_iter().map(|(id, _)| id).collect(),
        })
    }

    /// These cards, in this order, with everything that somebody needs to read them.
    pub(crate) async fn told(&mut self, ids: Vec<Uuid>) -> Result<Told, Failure> {
        let (db, workspace) = (self.reading.write.db(), self.reading.workspace);
        let (mut cards, worth) = cards(db, workspace, self.kind, ids.clone()).await?;
        let place: HashMap<_, _> = ids.iter().zip(0..).collect();
        cards.sort_by_key(|card| place.get(&card.id).copied().unwrap_or(ids.len()));
        let cards: Vec<_> = cards.into_iter().map(|one| (self.kind, one)).collect();
        let known = ids.iter().copied().collect();
        let reading = &mut self.reading;
        let runs = reading.runs(self.kinds, &ids).await?;
        let mut all = values(&cards);
        all.extend(said(&runs, |_| Some(self.kind)));
        Ok(Told {
            people: reading.people(&self.shape, &all).await?,
            linked: reading
                .linked(self.kinds, &self.shape, &all, &known)
                .await?,
            records: cards
                .iter()
                .map(|(kind, one)| worth.on(Record::new(&self.shape, *kind, one)))
                .collect(),
            worth: worth.each,
            runs,
        })
    }

    /// The kinds whose records decide what was read so far.
    pub(crate) fn depends_on(&self) -> Vec<&'static str> {
        self.depends_on.iter().copied().collect()
    }

    pub(crate) fn for_day(&self, order_uses_today: bool) -> Option<String> {
        (order_uses_today || self.uses_today).then(|| self.shape.today.clone())
    }

    /// The revision of all that was read, and its mark.
    pub(crate) fn moment(&self) -> (i64, String) {
        (self.reading.revision, self.reading.mark.clone())
    }
}

/// The IDs of a whole column in the order of the board, as this write sees it.
pub(crate) async fn column(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &'static dyn Kind,
    of: Uuid,
) -> Result<Vec<Uuid>, Failure> {
    let board = kind.board().ok_or(Failure::Unavailable)?;
    // The options of the workspace are not in here, and only this one is asked for.
    let mut fields = kind.fields().to_vec();
    let columns = fields.iter_mut().find(|one| one.key == board.field);
    if let Some(Type::Choice { options, .. }) = columns.map(|one| &mut one.is) {
        options.push(Choice::only(of));
    }
    let cards = Cards {
        also: &[Condition::new(board.field, Operator::Is, of.to_string())],
        ..Cards::default()
    };
    let asked = cards.asked(&board, &[]);
    let query = Query::read(db, workspace, (kind, &fields), asked).await?;
    let cards = query.keyed(db, workspace, None, i64::MAX).await?;
    Ok(cards.into_iter().map(|(id, _)| id).collect())
}

/// One more says whether there are more.
fn more_than(limit: usize) -> i64 {
    i64::try_from(limit + 1).unwrap_or(i64::MAX)
}

/// Where a column goes on: behind its last card that somebody has, which is before another one. A
/// place by hand is counted from the top, so it is another number once somebody puts a card in above
/// it. That is why this knows both cards and asks again where they stand. If one of them was moved
/// itself, the other one still says where to go on, and no card is left out.
struct Next {
    last: Placed,
    then: Placed,
    /// How many cards come before it.
    before: usize,
}

impl Next {
    /// Behind the first `limit` of these, or nothing if there are no more. `before` came earlier.
    fn behind(rows: &[Placed], limit: usize, before: usize) -> Option<Self> {
        let then = rows.get(limit)?.clone();
        let last = rows.get(limit.checked_sub(1)?)?.clone();
        Some(Self {
            last,
            then,
            before: before + limit,
        })
    }

    fn text(self, query: &Query<'_>) -> Result<String, Failure> {
        let (id, keys) = self.last;
        let mut cursor = query.behind(id, keys);
        cursor.values.push(self.then.0.to_string().into());
        cursor.values.push(self.then.1.into());
        cursor.values.push(self.before.into());
        cursor.text()
    }

    fn read(text: &str, query: &Query<'_>) -> Result<Self, Failure> {
        let mut cursor = Cursor::read(text)?;
        let mut last = || cursor.values.pop().ok_or(Failure::InvalidRequest);
        let before = serde_json::from_value(last()?);
        let keys = serde_json::from_value(last()?);
        let id = serde_json::from_value(last()?);
        let invalid = |_| Failure::InvalidRequest;
        let then = (id.map_err(invalid)?, keys.map_err(invalid)?);
        let keys = cursor.values.split_off(cursor.values.len().min(1));
        let keys = serde_json::from_value(Value::Array(keys)).map_err(invalid)?;
        let this = Self {
            last: (cursor.id, keys),
            then,
            before: before.map_err(invalid)?,
        };
        // It belongs to a list in the same order.
        let same = query.behind(cursor.id, Vec::new()).values == cursor.values;
        let whole = [&this.last, &this.then].map(|(_, keys)| query.is_whole(keys));
        (same && whole == [true, true])
            .then_some(this)
            .ok_or(Failure::InvalidRequest)
    }

    /// Where to go on now, and the first card if it is the one that is known already.
    async fn now(
        self,
        db: &mut PgConnection,
        workspace: Uuid,
        query: &Query<'_>,
        by_hand: Option<usize>,
    ) -> Result<(Cursor, Option<Placed>), Failure> {
        let (last, then) = (self.last, self.then);
        let Some(at) = by_hand else {
            return Ok((query.behind(last.0, last.1), None));
        };
        let now = query.now(db, workspace, vec![last.0, then.0]).await?;
        let place = |keys: &[Option<String>]| {
            let key = keys.get(at).and_then(Option::as_deref);
            key.and_then(|key| key.parse::<u64>().ok()).unwrap_or(0)
        };
        let before = u64::try_from(self.before).unwrap_or_default();
        // How far it is from where it was. The first drop in a column gives each card a place, and
        // the one that nobody moved gets the number of cards before it.
        let moved = |(id, was): &Placed| {
            let (_, keys) = now.iter().find(|(known, _)| known == id)?;
            let (was, now) = (place(was), place(keys));
            let expected = match (was, now) {
                (0, 0) => 0,
                (0, _) => before,
                _ => was,
            };
            Some((now.abs_diff(expected), now))
        };
        let goes_on = |(id, mut keys): Placed, now: u64| {
            if let Some(key) = keys.get_mut(at) {
                *key = Some(now.to_string());
            }
            (id, keys)
        };
        Ok(match (moved(&last), moved(&then)) {
            (Some((far, now)), other) if other.is_none_or(|(other, _)| far <= other) => {
                let (id, keys) = goes_on(last, now);
                (query.behind(id, keys), None)
            }
            (_, Some((_, now))) => {
                let (id, keys) = goes_on(then, now);
                (query.behind(id, keys.clone()), Some((id, keys)))
            }
            _ => (query.behind(last.0, last.1), None),
        })
    }
}
