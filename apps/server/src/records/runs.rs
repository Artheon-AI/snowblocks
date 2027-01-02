//! What an agent changed in one go, for the line over the pages of its person, the line on a record
//! and the window behind them.
//!
//! When a line goes is decided in one place, for both of them: `live_runs` in the migration says
//! which runs a line can be about, and `run_values` what of a run is left. A run is over once its
//! person kept it, or once a newer one of theirs began. What was taken back is not left. On a record
//! it takes seven days as well, and something there has to say still what the agent made of it.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::{Reading, Record, Said, Somebody};
use super::cursor::Cursor;
use super::field::{Made, Type};
use super::kind::{Kind, Kinds, find};
use super::save::Replaced;
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, digest, id};

/// So many records are in one answer about a run.
const PAGE: i64 = 50;

/// What agents did that a page has not heard yet.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub(crate) struct RunNews {
    /// Another one means that something else is so about these runs. Send it with the next request.
    pub(crate) mark: String,
    /// The runs that a line on a record can be about. One that is missing is over for everybody,
    /// also where an older answer still has it.
    live: Vec<LiveRun>,
    /// The newest run of whoever asks, for the line over their pages. None if that is over.
    own: Option<OwnRun>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
struct LiveRun {
    #[schema(value_type = String)]
    run: Uuid,
    /// For how many milliseconds it changed nothing. Shortly after a change the agent is still at
    /// work.
    quiet: i64,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
struct OwnRun {
    #[schema(value_type = String)]
    run: Uuid,
    agent: String,
    /// When it last changed something.
    at: String,
    quiet: i64,
    /// None if nothing changed that since the last answer.
    did: Option<Vec<RunCount>>,
}

/// How much of a run is left in the records of one kind.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
struct RunCount {
    kind: String,
    /// The values that it changed, and on how many records.
    values: i64,
    records: i64,
    added: i64,
    /// Those that it moved to the trash.
    deleted: i64,
    restored: i64,
}

/// What agents changed on the records of an answer, by the ID of the record. The newest run comes
/// first, and a line is about that one.
pub(crate) type RunsOfRecords = BTreeMap<String, Vec<RunOnRecord>>;

#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct RunOnRecord {
    #[schema(value_type = String)]
    run: Uuid,
    /// The revision at which it began. A page that heard of the runs before that does not know it.
    began: i64,
    /// Whether the line on the record can be about it. The marks on the values stay for its person as
    /// long as the line over their pages does.
    recent: bool,
    /// For how many milliseconds it changed nothing, as with the news.
    quiet: i64,
    /// Whose agent it was.
    person: Named,
    agent: String,
    values: Vec<RunValue>,
}

/// A field that a run changed.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
struct RunValue {
    field: String,
    at: String,
    /// Whether it still says what the run made of it. If not, somebody changed it since.
    stands: bool,
    /// What was there before the run and after it. A field that a record can have several of has each
    /// that came, went or changed.
    parts: Vec<Replaced>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadRun {
    pub(super) workspace: WorkspaceContext,
    run: String,
    /// What `next` was in the answer before.
    cursor: Option<String>,
}

/// What is left of a run, record by record, in the order in which it changed them.
#[derive(Serialize, ToSchema)]
#[schema(as = RunChanges)]
pub(crate) struct Run {
    revision: i64,
    /// Names this revision in this history.
    mark: String,
    did: Vec<RunCount>,
    records: Vec<RunRecord>,
    /// The records that these are about and that their values name, as they are now.
    linked: Vec<Record>,
    people: Vec<Somebody>,
    next: Option<String>,
}

#[derive(Serialize, ToSchema)]
struct RunRecord {
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// `added`, `deleted` or `restored`, if it did that.
    what: Option<String>,
    values: Vec<RunValue>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct KeepRun {
    workspace: WorkspaceContext,
    run: String,
}

/// The fields that `run_values` cannot treat like any other one.
pub(crate) fn rules(kinds: Kinds) -> Value {
    let mut rules = Vec::new();
    for kind in kinds {
        for of in kind.fields() {
            let beside = match &of.is {
                Type::MainOf(all) => Some(*all),
                _ => leading(*kind, &of.key),
            };
            // What a save says by itself is nothing that the agent did. It can have given a reason,
            // and only an empty one goes without a word.
            let always = of.made == Some(Made::Saved)
                || matches!(of.is, Type::MainOf(_) | Type::Date { .. });
            if of.most.is_some() || beside.is_some() {
                rules.push(json!({
                    "kind": kind.name(), "field": of.key, "many": of.most.is_some(),
                    "beside": beside, "always": always,
                }));
            }
        }
    }
    Value::Array(rules)
}

/// The field with which this one goes.
fn leading(kind: &dyn Kind, field: &str) -> Option<&'static str> {
    let mut all = kind.fields().iter();
    let leads = all.find(|of| kind.goes_with(&of.key).contains(&field))?;
    match &leads.key {
        std::borrow::Cow::Borrowed(key) => Some(key),
        std::borrow::Cow::Owned(_) => None,
    }
}

/// A field with which another one goes back, as somebody takes back only that.
pub(super) fn goes_back_with(kind: &dyn Kind, field: &str, wanted: &str) -> bool {
    let mut all = kind.fields().iter();
    let of = all.find(|of| of.key == field).map(|of| &of.is);
    field == wanted
        || matches!(of, Some(Type::MainOf(all)) if *all == wanted)
        || kind.goes_with(wanted).contains(&field)
}

impl Reading {
    /// What agents changed on these records, for the lines about them.
    pub(super) async fn runs(
        &mut self,
        kinds: Kinds,
        records: &[Uuid],
    ) -> Result<RunsOfRecords, Failure> {
        // Most of the time there is none, and then nothing else is read.
        let live = sqlx::query!(
            r#"SELECT l.run AS "run!", l.began AS "began!", l.agent AS "agent!", a.username AS "username!",
                a.name AS "name!", l.recent AS "recent!", quiet_for(l.at) AS "quiet!"
            FROM live_runs($1) l JOIN accounts a ON a.id = l.account_id
            WHERE l.recent OR l.account_id = $2 ORDER BY l.began DESC"#,
            self.workspace,
            self.account,
        )
        .fetch_all(self.write.db())
        .await?;
        let mut all = RunsOfRecords::new();
        let Some(since) = live.iter().map(|run| run.began).min() else {
            return Ok(all);
        };
        let runs: Vec<_> = live.iter().map(|run| run.run).collect();
        let mut rows = sqlx::query!(
            r#"SELECT v.run AS "run!", v.kind AS "kind!", v.record_id AS "record!", v.field AS "field!",
                v.parts AS "parts!: Json<Vec<Replaced>>", moment(v.at) AS "at!", v.stands AS "stands!"
            FROM run_values($1, $2, $3, $4, $5) v
            WHERE v.what = 'edited' AND NOT v.hidden ORDER BY v.came"#,
            self.workspace,
            &runs,
            records,
            since,
            rules(kinds),
        )
        .fetch_all(self.write.db())
        .await?;
        let mut found: BTreeMap<_, Vec<RunValue>> = BTreeMap::new();
        self.shorten(
            kinds,
            rows.iter_mut()
                .map(|row| (row.kind.as_str(), row.parts.0.as_mut_slice())),
        )
        .await?;
        for row in rows {
            let values = found.entry((row.run, row.record)).or_default();
            values.push(RunValue {
                field: row.field,
                at: row.at,
                stands: row.stands,
                parts: row.parts.0,
            });
        }
        found.retain(|_, values| values.iter().any(|one| one.stands));
        for run in live {
            for record in records {
                let Some(values) = found.remove(&(run.run, *record)) else {
                    continue;
                };
                let of = all.entry(record.to_string()).or_default();
                of.push(RunOnRecord {
                    run: run.run,
                    began: run.began,
                    recent: run.recent,
                    quiet: run.quiet,
                    person: Named {
                        username: run.username.clone(),
                        name: run.name.clone(),
                    },
                    agent: run.agent.clone(),
                    values,
                });
            }
        }
        Ok(all)
    }
}

/// What these runs say in the fields of these records, for the names in it.
pub(super) fn said(
    runs: &RunsOfRecords,
    kind_of: impl Fn(&str) -> Option<&'static dyn Kind>,
) -> Vec<Said<'_>> {
    let mut all = Vec::new();
    for (record, runs) in runs {
        let Some(kind) = kind_of(record) else {
            continue;
        };
        for run in runs {
            all.extend(values(kind, &run.values));
        }
    }
    all
}

fn values<'a>(kind: &'static dyn Kind, of: &'a [RunValue]) -> impl Iterator<Item = Said<'a>> {
    let parts = of.iter().flat_map(|one| {
        let parts = one.parts.iter();
        parts.map(move |part| (&*one.field, part))
    });
    parts.flat_map(move |(field, part)| {
        let both = part.before.iter().chain(&part.after);
        both.map(move |value| (kind, field, value))
    })
}

/// Every change of a run is in the history of the workspace, so every member may read this.
pub(super) async fn read(
    db: &Database,
    kinds: Kinds,
    input: &ReadRun,
    token: &str,
) -> Result<Run, Failure> {
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let run = id(&input.run).unwrap_or_default();
    let from = input.cursor.as_deref().map(Cursor::read).transpose()?;
    let after: Option<Vec<_>> = from.map_or(Some(Vec::new()), |cursor| {
        cursor.values.iter().map(Value::as_i64).collect()
    });
    let after = after.ok_or(Failure::InvalidRequest)?;
    let mut rows = sqlx::query!(
        r#"SELECT did AS "did: Json<Vec<RunCount>>", kind, record_id, what,
            said AS "said: Json<Vec<RunValue>>", came FROM run_page($1, $2, $3, $4, $5)"#,
        reading.workspace,
        run,
        rules(kinds),
        &after,
        i32::try_from(PAGE + 1).unwrap_or(i32::MAX),
    )
    .fetch_all(reading.write.db())
    .await?;
    let did = rows.first_mut().and_then(|first| first.did.take());
    let page = usize::try_from(PAGE).unwrap_or_default();
    let mut rows: Vec<_> = rows
        .into_iter()
        .filter_map(|row| {
            Some((
                row.came?,
                RunRecord {
                    kind: row.kind?,
                    id: row.record_id?,
                    what: row.what,
                    values: row.said?.0,
                },
            ))
        })
        .collect();
    let next = (rows.len() > page).then(|| rows.get(page - 1)).flatten();
    let next = next.map(|(came, last)| Cursor {
        values: came.iter().map(|part| (*part).into()).collect(),
        id: last.id,
    });
    let next = next.as_ref().map(Cursor::text).transpose()?;
    rows.truncate(page);
    let mut records: Vec<_> = rows.into_iter().map(|(_, one)| one).collect();
    let mut changes = Vec::new();
    for record in &mut records {
        for value in &mut record.values {
            changes.push((record.kind.as_str(), value.parts.as_mut_slice()));
        }
    }
    reading.shorten(kinds, changes.into_iter()).await?;
    let own: Vec<_> = records.iter().map(|one| one.id).collect();
    let own = reading.records(kinds, &own).await?;
    let known = own.keys().copied().collect();
    let said = records
        .iter()
        .filter_map(|one| Some(values(find(kinds, &one.kind)?, &one.values)));
    let said: Vec<_> = said.flatten().collect();
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let mut linked = reading.linked(kinds, &shape, &said, &known).await?;
    linked.extend(
        own.values()
            .map(|(kind, one)| Record::new(&shape, *kind, one)),
    );
    let people = reading.people(&shape, &said).await?;
    Ok(Run {
        revision: reading.revision,
        mark: reading.mark,
        did: did.map_or_default(|Json(did)| did),
        records,
        linked,
        people,
        next,
    })
}

/// Be done with what an agent changed. Only its person decides that, whatever their role is now. One
/// that another run took the place of is over already.
pub(super) async fn keep(
    db: &Database,
    input: KeepRun,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    let run = id(&input.run);
    let row = sqlx::query!(
        r#"WITH actor AS MATERIALIZED (SELECT a.workspace_id, m.account_id
                FROM active_membership($1,$2,$3,$4,$5) a LEFT JOIN memberships m ON m.id = a.membership_id),
            kept AS (UPDATE newest_runs n SET kept = true FROM actor a
                WHERE n.workspace_id = a.workspace_id AND n.account_id = a.account_id AND n.run = $6)
        SELECT a.workspace_id IS NOT NULL AS "member!", EXISTS (SELECT FROM record_changes c
            WHERE c.workspace_id = a.workspace_id AND c.account_id = a.account_id AND c.run = $6
                AND c.undoes IS NULL) AS "own!"
        FROM actor a"#,
        digest(token),
        workspace.actor.instance_id,
        workspace.actor.account_id,
        workspace.workspace_id,
        workspace.membership_id,
        run,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    if !row.member {
        return Err(Failure::Forbidden);
    }
    row.own.then_some(()).ok_or(Failure::ChangeUnknown)
}
