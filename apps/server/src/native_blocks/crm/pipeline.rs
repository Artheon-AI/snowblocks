//! The board of deals in one answer: each stage with its number, its sums and its first cards. What
//! has ended has two columns of its own, which show the last three months.
use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use super::order::BOARD;
use crate::platform::{Database, Failure, WorkspaceContext};
use crate::records::{
    Cards, Choice, Condition, Cut, Each, Kinds, Operator, ReadBoard, Record, RunOnRecord, Share,
    Somebody, Sort, Sums,
};

/// The first cards of a column fill a tall screen.
const FIRST: usize = 20;
/// The days of the last three months, today and so many before.
const RECENT: i32 = 91;
/// The most fields that a list is sorted by, less the day on which a deal closed.
const MOST_SORTS: usize = 9;
const LOST_BECAUSE: &str = "lost_because";

/// What a person looks at on the board. It is said as for a list of deals.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadPipeline {
    pub(super) workspace: WorkspaceContext,
    #[serde(default)]
    #[schema(max_length = 200)]
    search: Option<String>,
    /// Without it an open stage has the order by hand, with new ones on top. Won and Lost always
    /// begin with what closed last.
    #[serde(default)]
    #[schema(max_items = 10)]
    sort: Vec<Sort>,
    /// Won and Lost keep their columns also where a condition says which stages somebody does not
    /// want to see.
    #[serde(default, rename = "where")]
    #[schema(max_items = 20)]
    conditions: Vec<Condition>,
    /// Of these one is enough, beside all of `where`. Both together are up to 20.
    #[serde(default)]
    #[schema(max_items = 20)]
    any: Vec<Condition>,
}

/// One stage of the same board, and from where.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListPipelineStage {
    pub(super) workspace: WorkspaceContext,
    /// The ID of the stage.
    stage: String,
    /// What `next` was in the answer before. None for the beginning.
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default)]
    #[schema(max_length = 200)]
    search: Option<String>,
    #[serde(default)]
    #[schema(max_items = 10)]
    sort: Vec<Sort>,
    #[serde(default, rename = "where")]
    #[schema(max_items = 20)]
    conditions: Vec<Condition>,
    /// Of these one is enough, beside all of `where`. Both together are up to 20.
    #[serde(default)]
    #[schema(max_items = 20)]
    any: Vec<Condition>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Pipeline {
    /// All of it is as it was at this revision.
    revision: i64,
    /// The workspace day, only when it decided what was shown or in which order.
    #[serde(skip_serializing_if = "Option::is_none")]
    for_day: Option<String>,
    /// Names this revision in this history.
    mark: String,
    /// In their order.
    stages: Vec<Column>,
    /// Why the deals were lost that are in the column of Lost.
    lost_because: Vec<Reason>,
    /// The first cards of all stages.
    records: Vec<Record>,
    /// The records that those link to.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
    /// What each of these records is worth in the currency of the workspace, by its ID. One is left
    /// out if it has no value, or if nobody knows the rate for its currency.
    worth: Each,
    /// What agents changed on these records, for the line on each. Only what one is still about.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[schema(required = false)]
    runs: BTreeMap<String, Vec<RunOnRecord>>,
    /// The kinds whose records decide what is on the board and in which order.
    depends_on: Vec<&'static str>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = PipelineStage)]
struct Column {
    /// The ID of its option.
    #[schema(value_type = String)]
    stage: Uuid,
    /// How many deals fit, also those of which only the number is here. Of Won and Lost it is those
    /// that closed in the last three months.
    count: i64,
    sums: Sums,
    /// Only of Won and Lost.
    #[serde(skip_serializing_if = "Option::is_none")]
    ended: Option<Ended>,
    /// The first cards, in their order.
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
    /// Where `listPipelineStage` goes on. None after the last one.
    next: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = PipelineEnded)]
struct Ended {
    /// All that fit, however long ago they closed.
    all: i64,
    /// Those that closed this month.
    month: Month,
}

#[derive(Serialize, ToSchema)]
#[schema(as = PipelineMonth)]
struct Month {
    count: i64,
    sums: Sums,
}

#[derive(Serialize, ToSchema)]
#[schema(as = PipelineReason)]
struct Reason {
    /// The ID of its option. None for those of which nobody said why, such as some of an import.
    #[schema(value_type = Option<String>)]
    reason: Option<Uuid>,
    count: i64,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct PipelineIds {
    revision: i64,
    /// The workspace day, only when it decided what was shown or in which order.
    #[serde(skip_serializing_if = "Option::is_none")]
    for_day: Option<String>,
    mark: String,
    /// Up to 10,000, in the order of the board.
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
    /// Where to go on. None after the last one.
    next: Option<String>,
    /// As in the answer with the whole board.
    depends_on: Vec<&'static str>,
}

/// One part of the board: which deals are in it, and their order.
struct Of<'a> {
    conditions: Vec<Condition>,
    any: &'a [Condition],
    sort: Vec<Sort>,
    also: Vec<Condition>,
}

impl Of<'_> {
    fn cards<'a>(&'a self, search: Option<&'a str>, among: Option<&'a [Uuid]>) -> Cards<'a> {
        Cards {
            search,
            among,
            sort: &self.sort,
            conditions: &self.conditions,
            any: self.any,
            also: &self.also,
        }
    }
}

fn ids<'a>(all: impl IntoIterator<Item = &'a Choice>) -> Vec<Uuid> {
    all.into_iter().map(|one| one.id).collect()
}

fn is(field: &str, ids: &[Uuid]) -> Condition {
    let ids: Vec<_> = ids.iter().map(Uuid::to_string).collect();
    Condition::new(field, Operator::Is, ids)
}

/// What the person asks for: all of the first conditions, and one of the others.
type Wanted<'a> = (&'a [Condition], &'a [Condition]);

/// Those that are open in these stages.
fn open<'a>((conditions, any): Wanted<'a>, sort: &[Sort], stages: &[Uuid]) -> Of<'a> {
    Of {
        conditions: conditions.to_vec(),
        any,
        sort: sort.to_vec(),
        also: vec![is(BOARD.field, stages)],
    }
}

/// Those that ended in one of these ways in the last three months. A view of what is still open
/// leaves out Won and Lost, and these two columns are there to show them. So that condition does not
/// count here.
fn ended<'a>((conditions, any): Wanted<'a>, sort: &[Sort], stages: &[Uuid]) -> Of<'a> {
    let conditions = conditions.iter();
    let conditions = conditions.filter(|one| !one.leaves_out(BOARD.field));
    let mut by = vec![Sort::new("closed", true)];
    if sort.is_empty() {
        by.push(Sort::new("name", false));
    }
    by.extend(sort.iter().take(MOST_SORTS).cloned());
    let recent = Condition::new("closed", Operator::InLast, RECENT);
    Of {
        conditions: conditions.cloned().collect(),
        any,
        sort: by,
        also: vec![is(BOARD.field, stages), recent],
    }
}

const fn cut(field: &'static str, when: Option<Condition>) -> Cut {
    Cut { field, when }
}

pub(super) async fn read(
    db: &Database,
    kinds: Kinds,
    input: &ReadPipeline,
    token: &str,
) -> Result<Pipeline, Failure> {
    let mut board = ReadBoard::open(db, kinds, "deal", &input.workspace, token).await?;
    let sort = &input.sort[..];
    let found = board.found(input.search.as_deref()).await?;
    let found = found.as_deref();
    let wanted = (&input.conditions[..], &input.any[..]);
    let stages = offered(board.options(BOARD.field));
    let (over, going): (Vec<_>, Vec<_>) = stages.iter().partition(|one| one.means.is_some());
    let (over, going) = (ids(over), ids(going));

    let lost = stages
        .iter()
        .find(|one| one.means.as_deref() == Some("lost"));
    let lost = lost.ok_or(Failure::Unavailable)?.id;
    let reasons = board.options(LOST_BECAUSE);

    let of = open(wanted, sort, &going);
    let by = vec![(cut(BOARD.field, None), going)];
    let (by, mut heads) = board.parts(of.cards(None, found), by, FIRST).await?;
    let mut parts: HashMap<_, _> = by.into_iter().flatten().collect();
    let of = ended(wanted, sort, &over);
    // This month always lies within the last 91 days.
    let month = Condition::new("closed", Operator::During, "this month");
    let is_lost = is(BOARD.field, &[lost]);
    let by = vec![
        (cut(BOARD.field, None), over.clone()),
        (cut(BOARD.field, Some(month)), over.clone()),
        (cut(LOST_BECAUSE, Some(is_lost)), ids(&reasons)),
    ];
    let (by, ends) = board.parts(of.cards(None, found), by, FIRST).await?;
    heads.extend(ends);
    let ever = Cards {
        also: &[is(BOARD.field, &over)],
        ..of.cards(None, found)
    };
    let ever = board.counts(ever, over).await?;
    let [closed, mut months, why] = by.try_into().map_err(|_| Failure::Unavailable)?;
    parts.extend(closed);
    let lost = parts.get(&lost).map_or(0, |part| part.count);

    let mut cards = Vec::new();
    let mut shown = Vec::new();
    for stage in &stages {
        let Share { count, sums, .. } = parts.remove(&stage.id).ok_or(Failure::Unavailable)?;
        let ended = months.remove(&stage.id).map(|month| Ended {
            all: ever.get(&stage.id).copied().unwrap_or(0),
            month: Month {
                count: month.count,
                sums: month.sums,
            },
        });
        let (first, next) = heads
            .remove(&stage.id)
            .map_or_default(|head| (head.cards, head.next));
        shown.push(Column {
            stage: stage.id,
            count,
            sums,
            ended,
            ids: first.clone(),
            next,
        });
        cards.extend(first);
    }
    let told = board.told(cards).await?;
    let (revision, mark) = board.moment();
    Ok(Pipeline {
        revision,
        for_day: board.for_day(sort.is_empty()),
        mark,
        stages: shown,
        lost_because: said(&reasons, &why, lost),
        records: told.records,
        linked: told.linked,
        people: told.people,
        worth: told.worth,
        runs: told.runs,
        depends_on: board.depends_on(),
    })
}

/// Nothing is in one that the team removed.
fn offered(mut all: Vec<Choice>) -> Vec<Choice> {
    all.retain(|one| !one.removed);
    all
}

/// The reasons with their numbers. One that the team removed is there only if deals say it still, and
/// so are those of which nobody said why.
fn said(reasons: &[Choice], why: &HashMap<Uuid, Share>, lost: i64) -> Vec<Reason> {
    let count = |one: &Choice| why.get(&one.id).map_or(0, |part| part.count);
    let without = lost - reasons.iter().map(count).sum::<i64>();
    let shown = reasons.iter().filter(|one| !one.removed || count(one) > 0);
    let all = shown.map(|one| Reason {
        reason: Some(one.id),
        count: count(one),
    });
    let nobody = Reason {
        reason: None,
        count: without,
    };
    all.chain((without > 0).then_some(nobody)).collect()
}

pub(super) async fn stage(
    db: &Database,
    kinds: Kinds,
    input: &ListPipelineStage,
    token: &str,
) -> Result<PipelineIds, Failure> {
    let mut board = ReadBoard::open(db, kinds, "deal", &input.workspace, token).await?;
    let stages = board.options(BOARD.field);
    let mut all = stages.iter();
    let stage = all.find(|one| one.id.to_string() == input.stage);
    let stage = stage.ok_or(Failure::InvalidRequest)?;
    let (wanted, sort) = ((&input.conditions[..], &input.any[..]), &input.sort[..]);
    let of = if stage.means.is_some() {
        ended(wanted, sort, &[stage.id])
    } else {
        open(wanted, sort, &[stage.id])
    };
    let rest = board
        .rest(
            of.cards(input.search.as_deref(), None),
            input.cursor.as_deref(),
        )
        .await?;
    let (revision, mark) = board.moment();
    Ok(PipelineIds {
        revision,
        for_day: board.for_day(sort.is_empty()),
        mark,
        ids: rest.ids,
        next: rest.next,
        depends_on: board.depends_on(),
    })
}
