//! Reads records: the first rows of a list, only its IDs, or where it says something.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::{Reading, Record, Somebody, values};
use super::cursor::Cursor;
use super::kind::{Kind, Kinds, find};
use super::lines::Lines;
use super::query::{Asked, Condition, Days, Each, OnBoard, Query, Sort, Sums, Valued, each};
use super::query::{Groups, Head, Overall, Within, Writer, overall};
use super::runs::{RunOnRecord, RunsOfRecords, said};
use super::shape::Shape;
use crate::platform::{Database, Failure, WorkspaceContext};

const ROWS: i64 = 50;
pub(super) const MOST_IDS: i64 = 10_000;
/// Whoever looks for something mostly sees the first cells. The others come once they go on.
const FIRST_HITS: i64 = 1000;

/// Which list, and from where.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is something else that somebody can ask for"
)]
pub(crate) struct ListRecords {
    pub(super) workspace: WorkspaceContext,
    /// Such as `contact`.
    kind: String,
    /// What `next` was in the answer before. None for the beginning.
    cursor: Option<String>,
    /// Words that all have to be in what a record is found by: its name, addresses, numbers and web
    /// addresses, or in those of a record that it belongs to. Accents and capital letters make no
    /// difference.
    #[serde(default)]
    #[schema(max_length = 200)]
    search: Option<String>,
    /// The beginnings of words that its name has, in any order: `ines cas` for Ines Castell. Those
    /// whose name begins with the first one come first, and then `sort` counts. Nothing else is
    /// looked into.
    #[serde(default)]
    #[schema(max_length = 200)]
    named: Option<String>,
    /// The fields that a table shows, `name` among them. The search then finds the records where
    /// one of these cells has all of it, as people read it there: the name of an owner, or
    /// `yesterday`.
    #[serde(default)]
    #[schema(max_items = 100)]
    shown: Vec<String>,
    /// Where whoever looks at the table is, such as `Europe/Prague`. It decides on which day
    /// something was. The one of the workspace if nothing is said.
    #[serde(default)]
    #[schema(max_length = 100)]
    time_zone: Option<String>,
    /// The first one counts most, and the next one says how those stand that are the same by it. By
    /// name if nothing is said, and in the trash the last one first.
    #[serde(default)]
    #[schema(max_items = 10)]
    sort: Vec<Sort>,
    /// Give a page of group headings instead of rows. The order applies inside each group.
    group: Option<String>,
    /// Columns to add up at each heading, in the workspace currency for amounts.
    #[serde(default)]
    #[schema(max_items = 100)]
    sum: Vec<String>,
    /// With group, give its rows instead, using the value in its heading.
    within: Option<Within>,
    /// All of these have to fit.
    #[serde(default, rename = "where")]
    #[schema(max_items = 20)]
    conditions: Vec<Condition>,
    /// Of these one is enough, beside all of `where`. Both together are up to 20.
    #[serde(default)]
    #[schema(max_items = 20)]
    any: Vec<Condition>,
    /// Whether to list the trash, and not what is outside of it.
    #[serde(default)]
    trash: bool,
    /// Whether to say what the records are worth, for a kind that has a value in money.
    #[serde(default)]
    worth: bool,
    /// Whether to say what agents changed on them, for the line on each.
    #[serde(default)]
    runs: bool,
    /// Whether to say how many are before today, today, later and without a day. Only for a list
    /// that a day orders first, the earliest one at the top, so that these stand one after the other.
    #[serde(default)]
    by_day: bool,
    /// Only what this one added, for a kind that says so of each of its records.
    #[serde(default)]
    by: Option<Writer>,
    /// Whether to say as well how many records the kind has outside of the trash and who added them,
    /// whatever else this asks for.
    #[serde(default)]
    overall: bool,
    /// Whether to say what the line about a long text is, where that is not its first words: these
    /// without a greeting, or the words around what `search` looks for.
    #[serde(default)]
    lines: bool,
    /// Only say how many there are, without any of them.
    #[serde(default)]
    count_only: bool,
    /// How many records to give at once, from 1 to 50. Without it, 50. The count is always that of
    /// the whole list.
    #[serde(default)]
    #[schema(minimum = 1, maximum = 50)]
    limit: Option<i64>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordList)]
pub(crate) struct List {
    /// All of it is as it was at this revision.
    revision: i64,
    /// The workspace day, only when it decided what was shown or in which order.
    #[serde(skip_serializing_if = "Option::is_none")]
    for_day: Option<String>,
    /// Names this revision in this history.
    mark: String,
    /// How many records the whole list has.
    count: i64,
    /// How many there are of the kind, and who added them, if somebody asked for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    overall: Option<Overall>,
    /// How many of the whole list are on which side of today, if somebody asked for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    days: Option<Days>,
    /// What the whole list is worth, if somebody asked for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    sums: Option<Sums>,
    /// What each of these records is worth in the currency of the workspace, by its ID. One is left
    /// out if it has no value, or if nobody knows the rate for its currency.
    #[serde(skip_serializing_if = "Each::is_empty")]
    #[schema(required = false)]
    worth: Each,
    /// What agents changed on these records, if somebody asked for it. Only what a line is still about.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[schema(required = false)]
    runs: BTreeMap<String, Vec<RunOnRecord>>,
    /// The lines about these records, by their ID, if somebody asked for them. One is left out if
    /// its first words are the line.
    #[serde(skip_serializing_if = "Lines::is_empty")]
    #[schema(required = false, value_type = BTreeMap<String, String>)]
    lines: Lines,
    /// The next headings, when grouping. Counts and sums include every row that fits.
    #[serde(skip_serializing_if = "Option::is_none")]
    groups: Option<Vec<Head>>,
    /// The next ones, in their order.
    records: Vec<Record>,
    /// The records that those link to.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
    /// Where to go on. None after the last one.
    next: Option<String>,
    /// The kinds whose records decide what is in the list and in which order. It is another one
    /// only after one of these changed.
    depends_on: Vec<&'static str>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordIds)]
pub(crate) struct OnlyIds {
    revision: i64,
    /// The workspace day, only when it decided what was shown or in which order.
    #[serde(skip_serializing_if = "Option::is_none")]
    for_day: Option<String>,
    mark: String,
    /// Up to 10,000, in the order of the list.
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
    /// Where to go on, also for the list of whole records. None after the last one.
    next: Option<String>,
    /// As in the list of whole records.
    depends_on: Vec<&'static str>,
}

/// Where a table says what somebody looks for.
#[derive(Serialize, ToSchema)]
#[schema(as = RecordHits)]
pub(crate) struct Hits {
    revision: i64,
    /// The workspace day, only when it decided what was shown or in which order.
    #[serde(skip_serializing_if = "Option::is_none")]
    for_day: Option<String>,
    mark: String,
    /// How many cells say it in the whole list.
    count: i64,
    /// The first 1,000 records with such a cell, in the order of the list, and up to 10,000 behind
    /// a cursor.
    #[serde(rename = "hits")]
    records: Vec<OneHit>,
    /// Where to go on. None after the last one.
    next: Option<String>,
    /// As in the list of whole records.
    depends_on: Vec<&'static str>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordHit)]
pub(crate) struct OneHit {
    #[schema(value_type = String)]
    id: Uuid,
    /// The places in `shown` of the fields that say it, from 0.
    fields: Vec<i32>,
}

fn next(cursor: Option<&Cursor>) -> Result<Option<String>, Failure> {
    cursor.map(Cursor::text).transpose()
}

/// Everything that a request asks of a list. Whoever may not read hears that first.
struct Wanted {
    kind: &'static dyn Kind,
    reading: Reading,
    shape: Shape,
    from: Option<Cursor>,
}

impl Wanted {
    async fn open(
        db: &Database,
        kinds: Kinds,
        input: &ListRecords,
        token: &str,
    ) -> Result<Self, Failure> {
        let mut reading = Reading::open(db, &input.workspace, token).await?;
        Ok(Self {
            kind: find(kinds, &input.kind).ok_or(Failure::InvalidRequest)?,
            from: input.cursor.as_deref().map(Cursor::read).transpose()?,
            shape: Shape::read(reading.write.db(), kinds, reading.workspace).await?,
            reading,
        })
    }
}

impl ListRecords {
    fn grouping<'a>(
        &self,
        kind: &'static dyn Kind,
        shape: &'a Shape,
        query: &mut Query<'a>,
    ) -> Result<Option<Groups<'a>>, Failure> {
        let Some(key) = &self.group else {
            return if self.within.is_none() && self.sum.is_empty() {
                Ok(None)
            } else {
                Err(Failure::InvalidRequest)
            };
        };
        let groups = Groups::read(kind, shape, key, &self.sum)?;
        if let Some(within) = &self.within {
            groups.restrict(query, within)?;
            return Ok(None);
        }
        Ok(Some(groups))
    }

    fn asked(&self) -> Asked<'_> {
        Asked {
            search: self.search.as_deref(),
            named: self.named.as_deref(),
            shown: &self.shown,
            time_zone: self.time_zone.as_deref(),
            sort: &self.sort,
            conditions: &self.conditions,
            any: &self.any,
            trash: self.trash,
            by: self.by.as_ref(),
            board: OnBoard::default(),
        }
    }
}

fn grouped(
    reading: &mut Reading,
    page: super::query::GroupPage,
    for_day: Option<String>,
    overall: Option<Overall>,
    days: Option<Days>,
) -> List {
    List {
        revision: reading.revision,
        mark: std::mem::take(&mut reading.mark),
        for_day,
        count: page.count,
        groups: Some(page.groups),
        next: page.next,
        depends_on: page.depends_on,
        overall,
        days,
        sums: None,
        worth: Each::new(),
        runs: RunsOfRecords::new(),
        lines: Lines::new(),
        records: vec![],
        people: vec![],
        linked: vec![],
    }
}

pub(super) async fn list(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<List, Failure> {
    let mut wanted = Wanted::open(db, kinds, input, token).await?;
    let Wanted {
        kind,
        reading,
        shape,
        from,
    } = &mut wanted;
    let (kind, workspace, fields) = (*kind, reading.workspace, shape.of(*kind));
    let mut query =
        Query::read(reading.write.db(), workspace, (kind, shape), input.asked()).await?;
    let groups = input.grouping(kind, shape, &mut query)?;
    let days = if input.by_day {
        Some(query.days(reading.write.db(), workspace).await?)
    } else {
        None
    };
    let overall = if input.overall {
        Some(overall(reading.write.db(), workspace, kind).await?)
    } else {
        None
    };
    let limit = input.limit.unwrap_or(ROWS);
    if !(1..=ROWS).contains(&limit) {
        return Err(Failure::InvalidRequest);
    }
    if let Some(groups) = groups {
        let page = query
            .heads(reading.write.db(), workspace, &groups, from.as_ref(), limit)
            .await?;
        let day = (query.uses_today || groups.uses_today()).then(|| shape.today.clone());
        return Ok(grouped(reading, page, day, overall, days));
    }
    let limit = if input.count_only { 0 } else { limit };
    let (listed, count) = query
        .rows(
            reading.write.db(),
            workspace,
            from.as_ref(),
            limit,
            days.as_ref(),
        )
        .await?;
    let records = listed
        .rows
        .into_iter()
        .map(|one| (kind, one.loaded(fields)));
    let records: Vec<_> = records.collect();
    let known = records.iter().map(|(_, record)| record.id).collect();
    let (mut sums, mut worth) = (None, Valued::default());
    let mut depends_on = query.depends_on();
    if input.worth {
        let ids = records.iter().map(|(_, record)| record.id).collect();
        sums = query.sums(reading.write.db(), workspace).await?;
        let reads = kind.adds().and_then(|adds| adds.reads());
        depends_on.extend(reads.filter(|kind| !depends_on.contains(kind)));
        worth = each(reading.write.db(), workspace, kind, ids).await?;
    }
    let mut runs = RunsOfRecords::new();
    if input.runs {
        let ids: Vec<_> = records.iter().map(|(_, record)| record.id).collect();
        runs = reading.runs(kinds, &ids).await?;
    }
    let mut lines = Lines::new();
    if input.lines {
        let search = input.search.as_deref().unwrap_or_default();
        let ids: Vec<_> = records.iter().map(|(_, record)| record.id).collect();
        lines = reading.lines(kind, &ids, search).await?;
    }
    let mut all = values(&records);
    all.extend(said(&runs, |_| Some(kind)));
    let writers = overall.iter().flat_map(|all| &all.writers);
    let writers: Vec<Value> = writers.map(|one| one.person.to_string().into()).collect();
    if let Some(says) = kind.on_timeline() {
        all.extend(writers.iter().map(|one| (kind, says.by, one)));
    }
    Ok(List {
        groups: None,
        count,
        overall,
        sums,
        for_day: (query.uses_today || days.is_some()).then(|| shape.today.clone()),
        days,
        people: reading.people(shape, &all).await?,
        linked: reading.linked(kinds, shape, &all, &known).await?,
        runs,
        lines,
        records: records
            .iter()
            .map(|(kind, one)| worth.on(Record::new(shape, *kind, one)))
            .collect(),
        worth: worth.each,
        next: next(listed.next.as_ref())?,
        depends_on,
        revision: reading.revision,
        mark: std::mem::take(&mut reading.mark),
    })
}

pub(super) async fn ids(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<OnlyIds, Failure> {
    let mut wanted = Wanted::open(db, kinds, input, token).await?;
    let Wanted {
        kind,
        reading,
        shape,
        from,
    } = &mut wanted;
    let workspace = reading.workspace;
    let mut query =
        Query::read(reading.write.db(), workspace, (*kind, shape), input.asked()).await?;
    if input.grouping(*kind, shape, &mut query)?.is_some() {
        return Err(Failure::InvalidRequest);
    }
    let listed = query
        .ids(reading.write.db(), workspace, from.as_ref(), MOST_IDS)
        .await?;
    Ok(OnlyIds {
        ids: listed.rows,
        next: next(listed.next.as_ref())?,
        depends_on: query.depends_on(),
        for_day: query.uses_today.then(|| shape.today.clone()),
        revision: reading.revision,
        mark: std::mem::take(&mut reading.mark),
    })
}

/// The list is the one without the search, which only says what to look for in it.
pub(super) async fn hits(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<Hits, Failure> {
    let mut wanted = Wanted::open(db, kinds, input, token).await?;
    let Wanted {
        kind,
        reading,
        shape,
        from,
    } = &mut wanted;
    if input.shown.is_empty()
        || input
            .search
            .as_deref()
            .unwrap_or_default()
            .trim()
            .is_empty()
    {
        return Err(Failure::InvalidRequest);
    }
    let workspace = reading.workspace;
    let mut query =
        Query::read(reading.write.db(), workspace, (*kind, shape), input.asked()).await?;
    if input.grouping(*kind, shape, &mut query)?.is_some() {
        return Err(Failure::InvalidRequest);
    }
    let limit = if from.is_some() { MOST_IDS } else { FIRST_HITS };
    let (listed, count) = query
        .hits(reading.write.db(), workspace, from.as_ref(), limit)
        .await?;
    let hits = listed.rows.into_iter().map(|hit| OneHit {
        id: hit.id,
        fields: hit.places(),
    });
    Ok(Hits {
        count,
        records: hits.collect(),
        next: next(listed.next.as_ref())?,
        depends_on: query.depends_on(),
        for_day: query.uses_today.then(|| shape.today.clone()),
        revision: reading.revision,
        mark: std::mem::take(&mut reading.mark),
    })
}
