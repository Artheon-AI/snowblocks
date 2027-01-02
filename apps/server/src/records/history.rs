//! What happened to one record, in one change, in one run or to all of them, who did it and what was taken back.
mod place;
mod timeline;

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::{Reading, Record, Somebody};
use super::cursor::Cursor;
use super::gone::{Gone, gone};
use super::kind::{Kinds, find};
use super::options::ChangedOption;
use super::own::ShapeChange;
use super::save::Replaced;
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, id};

const ENTRIES: i64 = 25;
/// So many records of a change say what it was about.
const FEW: i64 = 3;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadHistory {
    pub(super) workspace: WorkspaceContext,
    /// Which record, which change or which run. None for everything that happened in this workspace,
    /// where a run stands once, at its newest change. A change lists each of its records. A record
    /// also has what happened to those that belong to it now: a company to its contacts and deals,
    /// and a contact to the deals that they are in.
    id: Option<String>,
    /// Only my changes, for finding my latest change in this workspace.
    #[serde(default)]
    mine: bool,
    /// Only what changed one of these fields of that record itself.
    fields: Option<Vec<String>>,
    /// Only this kind of timeline entry, such as `change`, `note`, `task` or `file`.
    show: Option<String>,
    /// Entries on one record page, from 1 to 25. Without it, 25.
    limit: Option<i64>,
    /// What `next` was in the answer before. None for the newest.
    cursor: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordHistory)]
pub(crate) struct History {
    /// What kind of record it is. None if it is about no record, or there is no entry.
    kind: Option<String>,
    /// The newest first. Empty for a record or a run that was never here.
    entries: Vec<Entry>,
    /// The records that the entries name, as they are now. One that was erased is missing.
    linked: Vec<Record>,
    /// Everybody whom those values name.
    people: Vec<Somebody>,
    /// Where to go on. None after the first change.
    next: Option<String>,
    /// How many entries of a record come after these. None for the history of anything else.
    older: Option<i64>,
    /// The kinds present on the whole timeline, even when asking for one kind or an older page.
    #[serde(skip_serializing_if = "Option::is_none")]
    available: Option<Vec<String>>,
    /// What `linked` says is from after this change, however old the entries are.
    revision: i64,
    mark: String,
}

/// One thing that happened. A client leaves out those that it does not know.
#[derive(Serialize, ToSchema)]
#[serde(tag = "entry", rename_all = "snake_case")]
#[schema(as = HistoryEntry)]
enum Entry {
    /// What a change did to the record.
    Change(Change),
    /// An entry that stands once, with its current summary in `linked`.
    Pointer(timeline::Pointer),
    /// A change of several records, or of none, in the history of a run or of everything.
    Save(Save),
    /// A change of options of the team that changed no record.
    Options(Made),
}

/// Who changed something, and when.
#[derive(Clone, Serialize, ToSchema)]
#[schema(as = ChangeMade)]
struct Made {
    /// Names the change, such as for taking it back.
    #[schema(value_type = String)]
    id: Uuid,
    revision: i64,
    at: String,
    #[serde(skip)]
    exact: String,
    /// None for the server, which erases what was in the trash for 30 days.
    person: Option<Named>,
    /// What the agent called itself that did it for this person. Nobody checked that.
    agent: Option<String>,
    /// Where it was done: `browser`, `desktop`, `terminal`, `agent` or `server`.
    source: String,
    /// What an agent did in one go has the same run, and so has all that one undo took back.
    #[schema(value_type = Option<String>)]
    run: Option<Uuid>,
    /// Whether it still counts. One that was taken back does not.
    in_force: bool,
    /// The change that this one took back.
    #[schema(value_type = Option<String>)]
    undoes: Option<Uuid>,
    /// How many records it changed. None for an undo that put nothing back.
    count: i64,
    /// How many of those an undo cannot take back any more, because they were erased since.
    #[serde(skip_serializing_if = "is_none")]
    erased: i64,
    /// The options of the team that it changed.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    options: Vec<ChangedOption>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shape: Option<ShapeChange>,
    /// What stayed as it was when this change was taken back. None if nothing did.
    stayed: Option<Left>,
    /// How much its run did. None without a run.
    of_run: Option<OfRun>,
}

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = StayedOfChange)]
enum Left {
    All,
    Some,
}

#[derive(Clone, Serialize, ToSchema)]
#[schema(as = ChangesOfRun)]
struct OfRun {
    changes: i64,
    /// Those that still count.
    in_force: i64,
    /// Those that were taken back, and of which something stayed as it was.
    stayed: i64,
    /// Those that still count, and of which nothing is left to take back, because it was erased.
    #[serde(skip_serializing_if = "is_none")]
    erased: i64,
    /// Those of which only a part is left.
    #[serde(skip_serializing_if = "is_none")]
    partly_erased: i64,
    /// The large change that it is, whose `changes` are only its parts.
    #[serde(skip_serializing_if = "Option::is_none")]
    job: Option<super::news::Progress>,
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "Serde wants it so")]
pub(super) const fn is_none(count: &i64) -> bool {
    *count == 0
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordChange)]
struct Change {
    #[serde(flatten)]
    made: Made,
    /// Which record it changed. In the timeline of a company it can be a contact or a deal.
    kind: String,
    #[schema(value_type = String)]
    record_id: Uuid,
    /// `added`, `edited`, `deleted`, `restored` or `erased`.
    what: String,
    /// The version that the record has since.
    version: i64,
    /// Empty for a new record, which has its values itself, and for one that went to the trash with
    /// all of them. For one that came back it is what it came back without.
    fields: Vec<Replaced>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordsChange)]
struct Save {
    #[serde(flatten)]
    made: Made,
    /// The first of its records.
    records: Vec<Touched>,
    /// What happened to each of them, also to those that are not in `records`. None if that differs.
    what: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = TouchedRecord)]
struct Touched {
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// As in the history of a record.
    what: String,
}

pub(super) async fn history(
    db: &Database,
    kinds: Kinds,
    input: &ReadHistory,
    token: &str,
) -> Result<History, Failure> {
    let ReadHistory {
        workspace, cursor, ..
    } = input;
    let mut reading = Reading::open(db, workspace, token).await?;
    if input.mine && input.id.is_some() {
        return Err(Failure::InvalidRequest);
    }
    let about = match &input.id {
        None => About::All,
        Some(text) => about(&mut reading, text).await?,
    };
    if let About::Record(id) = about {
        return timeline::page(&mut reading, kinds, id, input).await;
    }
    if input.show.is_some() || input.limit.is_some() {
        return Err(Failure::InvalidRequest);
    }
    let from = match cursor.as_deref().map(Cursor::read) {
        None => Some((i64::MAX, None)),
        Some(cursor) => cursor.ok().and_then(|cursor| {
            let [before, more @ ..] = &*cursor.values else {
                return None;
            };
            let more = more.first().map(|one| one.as_i64().ok_or(())).transpose();
            Some((before.as_i64()?, more.ok()?))
        }),
    };
    let (before, more) = from.ok_or(Failure::InvalidRequest)?;
    match about {
        About::Record(_) => Err(Failure::InvalidRequest),
        About::Change(revision) => {
            let place = more.unwrap_or(-1);
            one_change(&mut reading, kinds, revision, place).await
        }
        About::Run(run) => {
            let revisions = sqlx::query_scalar!(
                "SELECT revision FROM record_changes WHERE workspace_id = $1 AND run = $2
                    AND revision < $3 ORDER BY revision DESC LIMIT $4",
                reading.workspace,
                run,
                before,
                ENTRIES + 1,
            )
            .fetch_all(reading.write.db())
            .await?;
            let revisions = revisions.into_iter().map(|one| (one, one)).collect();
            changes(&mut reading, kinds, revisions, None).await
        }
        About::All => {
            // Where somebody began to read. A run that goes on since stays where it was then, or
            // whoever reads on would miss it.
            let until = more.unwrap_or(reading.revision);
            // So does writing that goes on, which says what it says by now.
            let revisions = sqlx::query!(
                r#"SELECT revision AS at, last_save($1, revision) AS "last!" FROM record_changes c
                WHERE workspace_id = $1 AND revision < $2
                    AND ($5::uuid IS NULL OR c.account_id=$5) AND revision <= $3 AND NOT c.only_arranged AND NOT EXISTS (SELECT FROM changed_records r
                        WHERE r.workspace_id=$1 AND r.revision=c.revision AND r.joined_into <= $3)
                    AND NOT EXISTS (SELECT FROM record_changes later
                        WHERE later.workspace_id = $1 AND later.run = c.run
                            AND later.revision > c.revision AND later.revision <= $3)
                ORDER BY revision DESC LIMIT $4"#,
                reading.workspace,
                before,
                until,
                ENTRIES + 1,
                reading.account.filter(|_|input.mine),
            )
            .fetch_all(reading.write.db())
            .await?;
            let revisions = revisions
                .into_iter()
                .map(|one| (one.at, one.last))
                .collect();
            changes(&mut reading, kinds, revisions, Some(until)).await
        }
    }
}

/// Take away the one that was only read to see whether there are more.
fn shorten<T>(rows: &mut Vec<T>) -> bool {
    let limit = usize::try_from(ENTRIES).unwrap_or_default();
    let more = rows.len() > limit;
    rows.truncate(limit);
    more
}

/// What a history is about.
#[derive(Clone, Copy)]
enum About {
    Record(Uuid),
    /// Its revision.
    Change(i64),
    Run(Uuid),
    All,
}

async fn about(reading: &mut Reading, text: &str) -> Result<About, Failure> {
    let wanted = id(text).unwrap_or_default();
    let found = sqlx::query!(
        r#"SELECT EXISTS (SELECT FROM record_changes
                WHERE workspace_id = $1 AND run = $2) AS "is_run!",
            (SELECT last_save($1,revision) FROM record_changes WHERE workspace_id = $1 AND mark = $2
                AND NOT only_arranged) AS change"#,
        reading.workspace,
        wanted,
    )
    .fetch_one(reading.write.db())
    .await?;
    Ok(match found.change {
        _ if found.is_run => About::Run(wanted),
        Some(revision) => About::Change(revision),
        None => About::Record(wanted),
    })
}

/// These changes from the newest, without what they did.
async fn made(reading: &mut Reading, revisions: &[i64]) -> Result<Vec<Made>, Failure> {
    if revisions.is_empty() {
        return Ok(Vec::new());
    }
    let rows = sqlx::query!(
        r#"SELECT c.revision AS "revision!", c.mark AS "mark!", moment(c.at) AS "at!",
            to_char(c.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "exact!", a.username AS "username?",
            a.name AS "name?", c.agent, c.source AS "source!", c.run, u.mark AS "undoes?",
            in_force($1, c.revision) AS "in_force!", stayed_of($1, c.revision) AS stayed,
            c.shape AS "shape: Json<ShapeChange>",
            c.options AS "options: Json<Vec<ChangedOption>>",
            (SELECT count(*) FROM changed_records r
                WHERE r.workspace_id = $1 AND r.revision = c.revision) AS "count!"
        FROM record_changes c
        LEFT JOIN accounts a ON a.id = c.account_id
        LEFT JOIN record_changes u ON u.workspace_id = $1 AND u.revision = c.undoes
        WHERE c.workspace_id = $1 AND c.revision = ANY($2) ORDER BY c.revision DESC"#,
        reading.workspace,
        revisions,
    )
    .fetch_all(reading.write.db())
    .await?;
    let mut runs: Vec<_> = rows.iter().filter_map(|row| row.run).collect();
    runs.sort_unstable();
    runs.dedup();
    let runs = of_runs(reading, &runs).await?;
    let all_gone = gone(reading.write.db(), reading.workspace, revisions).await?;
    let mut all = Vec::new();
    for row in rows {
        let stayed = row
            .stayed
            .map(|stayed| serde_json::from_value(stayed.into()));
        all.push(Made {
            id: row.mark,
            revision: row.revision,
            at: row.at,
            exact: row.exact,
            person: row
                .username
                .zip(row.name)
                .map(|(username, name)| Named { username, name }),
            agent: row.agent,
            source: row.source,
            run: row.run,
            in_force: row.in_force,
            undoes: row.undoes,
            count: row.count,
            erased: all_gone.get(&row.revision).map_or(0, |gone| gone.records),
            shape: row.shape.map(|Json(shape)| shape),
            options: row.options.map_or_default(|Json(all)| all),
            stayed: stayed.transpose().map_err(|_| Failure::Unavailable)?,
            of_run: row.run.and_then(|run| runs.get(&run).cloned()),
        });
    }
    Ok(all)
}

/// What there is of these runs.
async fn of_runs(reading: &mut Reading, runs: &[Uuid]) -> Result<HashMap<Uuid, OfRun>, Failure> {
    if runs.is_empty() {
        return Ok(HashMap::new());
    }
    // Only what was taken back is looked at one by one.
    let rows = sqlx::query!(
        r#"SELECT c.run AS "run!", count(*) AS "changes!",
            coalesce(array_agg(c.revision)
                FILTER (WHERE u.undoes IS NULL OR in_force($1, c.revision)), '{}') AS "in_force!",
            count(*) FILTER (WHERE u.undoes IS NOT NULL
                AND stayed_of($1, c.revision) IS NOT NULL) AS "stayed!",
            (SELECT progress_of(j,$3) FROM jobs j
                WHERE j.workspace_id = $1 AND j.run = c.run) AS "job: Json<super::news::Progress>"
        FROM record_changes c
        LEFT JOIN (SELECT DISTINCT undoes FROM record_changes
            WHERE workspace_id = $1 AND undoes IS NOT NULL) u ON u.undoes = c.revision
        WHERE c.workspace_id = $1 AND c.run = ANY($2)
            AND NOT EXISTS (SELECT FROM jobs j WHERE j.workspace_id=$1 AND j.run=c.run
                AND NOT can_read_job(j,$3))
        GROUP BY c.run"#,
        reading.workspace,
        runs,
        reading.account,
    )
    .fetch_all(reading.write.db())
    .await?;
    let counting: Vec<_> = rows.iter().flat_map(|row| &row.in_force).copied().collect();
    let erased = gone(reading.write.db(), reading.workspace, &counting).await?;
    let all = rows.into_iter().map(|row| {
        let gone = row.in_force.iter().filter_map(|one| erased.get(one));
        let (all, partly): (Vec<Gone>, Vec<Gone>) = gone.copied().partition(|gone| gone.all);
        let count = |all: usize| i64::try_from(all).unwrap_or(i64::MAX);
        let of_run = OfRun {
            changes: row.changes,
            in_force: count(row.in_force.len()),
            stayed: row.stayed,
            erased: count(all.len()),
            partly_erased: count(partly.len()),
            job: row.job.map(|Json(job)| job),
        };
        (row.run, of_run)
    });
    Ok(all.collect())
}

/// What a change did to one record.
struct Row {
    revision: i64,
    place: i32,
    kind: String,
    record_id: Uuid,
    what: String,
    version: i64,
    fields: Option<Value>,
}

impl Row {
    fn with(self, made: Made) -> Result<Entry, Failure> {
        let fields = self.fields.unwrap_or_else(|| Value::Array(Vec::new()));
        Ok(Entry::Change(Change {
            made,
            kind: self.kind,
            record_id: self.record_id,
            what: self.what,
            version: self.version,
            fields: serde_json::from_value(fields).map_err(|_| Failure::Unavailable)?,
        }))
    }
}

/// Every record of one change, in the order of the change.
async fn one_change(
    reading: &mut Reading,
    kinds: Kinds,
    revision: i64,
    place: i64,
) -> Result<History, Failure> {
    let rows = sqlx::query_as!(
        Row,
        r#"SELECT revision AS "revision!", place AS "place!", kind AS "kind!", record_id AS "record_id!", what AS "what!", version AS "version!", fields FROM record_versions
        WHERE workspace_id = $1 AND revision = $2 AND place > $3::bigint ORDER BY place LIMIT $4"#,
        reading.workspace,
        revision,
        place,
        ENTRIES + 1,
    )
    .fetch_all(reading.write.db())
    .await?;
    if rows.is_empty() && place < 0 {
        let mut made = made(reading, &[revision]).await?;
        made.retain(|one| !one.options.is_empty() || one.shape.is_some());
        let entries = made
            .into_iter()
            .map(|made| {
                if made.options.is_empty() {
                    Entry::Save(Save {
                        made,
                        records: Vec::new(),
                        what: None,
                    })
                } else {
                    Entry::Options(made)
                }
            })
            .collect();
        return answer(reading, kinds, None, entries, None).await;
    }
    one_by_one(reading, kinds, None, rows).await
}

/// Each record is an entry.
async fn one_by_one(
    reading: &mut Reading,
    kinds: Kinds,
    kind: Option<String>,
    mut rows: Vec<Row>,
) -> Result<History, Failure> {
    let more = shorten(&mut rows);
    let next = rows.last().filter(|_| more).map(|last| Cursor {
        values: vec![last.revision.into(), last.place.into()],
        id: Uuid::nil(),
    });
    let mut revisions: Vec<_> = rows.iter().map(|row| row.revision).collect();
    revisions.dedup();
    let made = made(reading, &revisions).await?.into_iter();
    let made: HashMap<_, _> = made.map(|one| (one.revision, one)).collect();
    let entries = rows.into_iter().map(|row| {
        let made = made.get(&row.revision).cloned();
        row.with(made.ok_or(Failure::Unavailable)?)
    });
    let entries = entries.collect::<Result<_, _>>()?;
    answer(reading, kinds, kind, entries, next).await
}

/// Each change is an entry. It comes with the revision at which it stands and the one that says what
/// it did, which is another one for writing that went on. Of a change of several records there are
/// only the first ones.
async fn changes(
    reading: &mut Reading,
    kinds: Kinds,
    mut revisions: Vec<(i64, i64)>,
    until: Option<i64>,
) -> Result<History, Failure> {
    let more = shorten(&mut revisions);
    let next = revisions.last().filter(|_| more).map(|last| Cursor {
        values: [Some(last.0), until]
            .into_iter()
            .flatten()
            .map(Value::from)
            .collect(),
        id: Uuid::nil(),
    });
    let revisions: Vec<_> = revisions.into_iter().map(|(_, last)| last).collect();
    let mut made = made(reading, &revisions).await?;
    made.sort_by_key(|one| revisions.iter().position(|last| *last == one.revision));
    let rows = sqlx::query_as!(
        Row,
        r#"SELECT g.revision AS "revision!", first.place AS "place!", first.kind AS "kind!",
            first.record_id AS "record_id!", first.what AS "what!", first.version AS "version!",
            first.fields
        FROM unnest($2::bigint[]) AS g (revision)
        CROSS JOIN LATERAL (SELECT * FROM record_versions r
            WHERE r.workspace_id = $1 AND r.revision = g.revision ORDER BY r.place LIMIT $3) first"#,
        reading.workspace,
        &revisions,
        FEW,
    )
    .fetch_all(reading.write.db())
    .await?;
    let many = made.iter().filter(|one| one.count > 1);
    let many: Vec<_> = many.map(|one| one.revision).collect();
    let same = sqlx::query!(
        r#"SELECT g.revision AS "revision!", min(r.what) AS "what!"
        FROM unnest($2::bigint[]) AS g (revision)
        JOIN changed_records r ON r.workspace_id = $1 AND r.revision = g.revision
        GROUP BY g.revision HAVING min(r.what) = max(r.what)"#,
        reading.workspace,
        &many,
    )
    .fetch_all(reading.write.db())
    .await?;
    let mut same: HashMap<_, _> = same
        .into_iter()
        .map(|one| (one.revision, one.what))
        .collect();
    let mut first: HashMap<i64, Vec<Row>> = HashMap::new();
    for row in rows {
        first.entry(row.revision).or_default().push(row);
    }
    let mut entries = Vec::new();
    for made in made {
        let mut rows = first.remove(&made.revision).unwrap_or_default();
        entries.push(match rows.pop() {
            Some(row) if made.count == 1 => row.with(made)?,
            None if !made.options.is_empty() => Entry::Options(made),
            last => {
                rows.extend(last);
                let touched = rows.into_iter().map(|row| Touched {
                    kind: row.kind,
                    id: row.record_id,
                    what: row.what,
                });
                let records = touched.collect();
                let what = same.remove(&made.revision);
                Entry::Save(Save {
                    made,
                    records,
                    what,
                })
            }
        });
    }
    answer(reading, kinds, None, entries, next).await
}

/// These entries, with everything that they name.
async fn answer(
    reading: &mut Reading,
    kinds: Kinds,
    kind: Option<String>,
    mut entries: Vec<Entry>,
    next: Option<Cursor>,
) -> Result<History, Failure> {
    let (mut values, mut own) = (Vec::new(), Vec::new());
    let changes = entries.iter_mut().filter_map(|entry| match entry {
        Entry::Change(one) => Some((one.kind.as_str(), one.fields.as_mut_slice())),
        _ => None,
    });
    reading.shorten(kinds, changes).await?;
    for entry in &entries {
        let one = match entry {
            Entry::Save(save) => {
                own.extend(save.records.iter().map(|one| one.id));
                continue;
            }
            Entry::Change(change) => change,
            Entry::Pointer(pointer) => {
                own.push(pointer.id);
                continue;
            }
            Entry::Options(_) => continue,
        };
        own.push(one.record_id);
        let kind = find(kinds, &one.kind);
        for field in &one.fields {
            let both = field.before.iter().chain(&field.after);
            values.extend(both.filter_map(|value| Some((kind?, &*field.field, value))));
        }
    }
    own.sort_unstable();
    own.dedup();
    let own = reading.records(kinds, &own).await?;
    let known = own.keys().copied().collect();
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let mut linked = reading.linked(kinds, &shape, &values, &known).await?;
    linked.extend(
        own.values()
            .map(|(kind, one)| Record::new(&shape, *kind, one)),
    );
    for entry in &entries {
        if let Entry::Pointer(pointer) = entry {
            let (kind, record) = own.get(&pointer.id).ok_or(Failure::Unavailable)?;
            let rule = kind.on_timeline().ok_or(Failure::Unavailable)?;
            if let Some(person) = record.fields.get(&super::kind::Field::once(rule.by)) {
                values.push((*kind, rule.by, person));
            }
        }
    }
    let people = reading.people(&shape, &values).await?;
    let agents = timeline::agents(reading, &entries, &own).await?;
    for entry in &mut entries {
        if let Entry::Pointer(pointer) = entry {
            let (kind, record) = own.get(&pointer.id).ok_or(Failure::Unavailable)?;
            pointer.identify(*kind, record, &people, &agents)?;
        }
    }
    Ok(History {
        kind,
        entries,
        linked,
        people,
        next: next.as_ref().map(Cursor::text).transpose()?,
        older: None,
        available: None,
        revision: reading.revision,
        mark: reading.mark.clone(),
    })
}
