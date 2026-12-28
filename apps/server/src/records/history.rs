//! What happened to one record, in one run or to all of them, who did it and what was taken back.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::cursor::Cursor;
use super::kind::{Kinds, find};
use super::list::{Reading, Record, Somebody};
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
    /// Which record or which run. None for everything that happened in this workspace. A company has
    /// what happened to the contacts that are linked to it now as well.
    id: Option<String>,
    /// Only what changed one of these fields of that record itself.
    fields: Option<Vec<String>>,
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
}

/// One thing that happened. A client leaves out those that it does not know.
#[derive(Serialize, ToSchema)]
#[serde(tag = "entry", rename_all = "snake_case")]
#[schema(as = HistoryEntry)]
enum Entry {
    /// What a change did to the record.
    Change(Change),
    /// A change with all of its records, in the history of a run or of everything.
    Save(Save),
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
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordChange)]
struct Change {
    #[serde(flatten)]
    made: Made,
    /// Which record it changed. In the timeline of a company it can be a contact.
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
    /// How many records it changed. None for an undo that found nothing to put back.
    count: i64,
    /// The first of them.
    records: Vec<Touched>,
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
    let from = match cursor.as_deref().map(Cursor::read) {
        None => Some((i64::MAX, -1)),
        Some(cursor) => cursor.ok().and_then(|cursor| {
            let place = cursor.values.get(1).map_or(Some(-1), Value::as_i64)?;
            Some((cursor.values.first()?.as_i64()?, i32::try_from(place).ok()?))
        }),
    };
    let Some((before, place)) = from else {
        workspace.allows(db, token, |_| true).await?;
        return Err(Failure::InvalidRequest);
    };
    let mut reading = Reading::open(db, workspace, token).await?;
    let about = match &input.id {
        None => About::All,
        Some(text) => about(&mut reading, text).await?,
    };
    // The plan of a query that has to do for all three would read the whole history for one record.
    let mut revisions = match about {
        About::Record(id) => {
            let fields = input.fields.as_deref();
            return timeline(&mut reading, kinds, id, fields, (before, place)).await;
        }
        About::Run(run) => {
            sqlx::query_scalar!(
                "SELECT revision FROM record_changes WHERE workspace_id = $1 AND run = $2
                    AND revision < $3 ORDER BY revision DESC LIMIT $4",
                reading.workspace,
                run,
                before,
                ENTRIES + 1,
            )
            .fetch_all(reading.write.db())
            .await?
        }
        About::All => {
            sqlx::query_scalar!(
                "SELECT revision FROM record_changes WHERE workspace_id = $1
                    AND revision < $2 ORDER BY revision DESC LIMIT $3",
                reading.workspace,
                before,
                ENTRIES + 1,
            )
            .fetch_all(reading.write.db())
            .await?
        }
    };
    let more = shorten(&mut revisions);
    let next = revisions.last().filter(|_| more).map(|last| Cursor {
        values: vec![(*last).into()],
        id: Uuid::nil(),
    });
    let made = made(&mut reading, &revisions).await?;
    let (entries, linked) = saves(&mut reading, kinds, made).await?;
    Ok(History {
        kind: None,
        entries,
        linked,
        people: Vec::new(),
        next: next.as_ref().map(Cursor::text).transpose()?,
    })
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
    Run(Uuid),
    All,
}

async fn about(reading: &mut Reading, text: &str) -> Result<About, Failure> {
    let wanted = id(text).unwrap_or_default();
    let is_run = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM record_changes
            WHERE workspace_id = $1 AND run = $2) AS "is_run!""#,
        reading.workspace,
        wanted,
    )
    .fetch_one(reading.write.db())
    .await?;
    Ok(if is_run {
        About::Run(wanted)
    } else {
        About::Record(wanted)
    })
}

/// These changes from the newest, without what they did.
async fn made(reading: &mut Reading, revisions: &[i64]) -> Result<Vec<Made>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT c.revision AS "revision!", c.mark AS "mark!", moment(c.at) AS "at!", a.username AS "username?",
            a.name AS "name?", c.agent, c.source AS "source!", c.run, u.mark AS "undoes?",
            in_force($1, c.revision) AS "in_force!"
        FROM record_changes c
        LEFT JOIN accounts a ON a.id = c.account_id
        LEFT JOIN record_changes u ON u.workspace_id = $1 AND u.revision = c.undoes
        WHERE c.workspace_id = $1 AND c.revision = ANY($2) ORDER BY c.revision DESC"#,
        reading.workspace,
        revisions,
    )
    .fetch_all(reading.write.db())
    .await?;
    let all = rows.into_iter().map(|row| Made {
        id: row.mark,
        revision: row.revision,
        at: row.at,
        person: row
            .username
            .zip(row.name)
            .map(|(username, name)| Named { username, name }),
        agent: row.agent,
        source: row.source,
        run: row.run,
        in_force: row.in_force,
        undoes: row.undoes,
    });
    Ok(all.collect())
}

/// What happened to one record and to those that are joined to it, field by field. One save can have
/// changed several of them, so the place in it says as well where to go on.
async fn timeline(
    reading: &mut Reading,
    kinds: Kinds,
    record: Uuid,
    fields: Option<&[String]>,
    (before, place): (i64, i32),
) -> Result<History, Failure> {
    let kind = sqlx::query_scalar!(
        "SELECT kind FROM changed_records
        WHERE workspace_id = $1 AND record_id = $2 AND what = 'added'",
        reading.workspace,
        record,
    )
    .fetch_optional(reading.write.db())
    .await?;
    let kind = kind.and_then(|kind| find(kinds, &kind));
    let mut records = match kind {
        Some(kind) if fields.is_none() => {
            let joined = kind.joined(reading.write.db(), reading.workspace, record);
            joined.await?
        }
        _ => Vec::new(),
    };
    records.push(record);
    let mut rows = sqlx::query!(
        r#"SELECT r.revision AS "revision!", r.place AS "place!", r.kind AS "kind!",
            one.id AS "record_id!", r.what AS "what!", r.version AS "version!", r.fields
        FROM unnest($2::uuid[]) AS one (id)
        CROSS JOIN LATERAL (SELECT * FROM changed_records c
            WHERE c.workspace_id = $1 AND c.record_id = one.id
                AND (c.revision < $3 OR c.revision = $3 AND c.place > $4)
                AND ($5::text[] IS NULL OR EXISTS (SELECT FROM jsonb_array_elements(c.fields) f
                    WHERE f->>'field' = ANY($5)))
            ORDER BY c.revision DESC LIMIT $6) r
        ORDER BY r.revision DESC, r.place LIMIT $6"#,
        reading.workspace,
        &records,
        before,
        place,
        fields as Option<&[String]>,
        ENTRIES + 1,
    )
    .fetch_all(reading.write.db())
    .await?;
    let more = shorten(&mut rows);
    let next = rows.last().filter(|_| more).map(|last| Cursor {
        values: vec![last.revision.into(), last.place.into()],
        id: record,
    });
    let mut revisions: Vec<_> = rows.iter().map(|row| row.revision).collect();
    revisions.dedup();
    let made = made(reading, &revisions).await?.into_iter();
    let made: HashMap<_, _> = made.map(|one| (one.revision, one)).collect();
    let mut all = Vec::new();
    for row in rows {
        let fields = row.fields.unwrap_or_else(|| Value::Array(Vec::new()));
        all.push(Change {
            made: made
                .get(&row.revision)
                .cloned()
                .ok_or(Failure::Unavailable)?,
            kind: row.kind,
            record_id: row.record_id,
            what: row.what,
            version: row.version,
            fields: serde_json::from_value(fields).map_err(|_| Failure::Unavailable)?,
        });
    }
    let mut values = Vec::new();
    for one in &all {
        let kind = find(kinds, &one.kind);
        for field in &one.fields {
            let both = field.before.iter().chain(&field.after);
            values.extend(both.filter_map(|value| Some((kind?, &*field.field, value))));
        }
    }
    let mut own: Vec<_> = all.iter().map(|one| one.record_id).collect();
    own.sort_unstable();
    own.dedup();
    let own = reading.records(kinds, &own).await?;
    let known = own.keys().copied().collect();
    let mut linked = reading.linked(kinds, &values, &known).await?;
    linked.extend(own.values().map(|(kind, one)| Record::new(*kind, one)));
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let people = reading.people(&shape, &values).await?;
    Ok(History {
        kind: kind.map(|kind| kind.name().to_owned()),
        entries: all.into_iter().map(Entry::Change).collect(),
        linked,
        people,
        next: next.as_ref().map(Cursor::text).transpose()?,
    })
}

/// These changes, each with its first records.
async fn saves(
    reading: &mut Reading,
    kinds: Kinds,
    made: Vec<Made>,
) -> Result<(Vec<Entry>, Vec<Record>), Failure> {
    let revisions: Vec<_> = made.iter().map(|one| one.revision).collect();
    let rows = sqlx::query!(
        r#"SELECT g.revision AS "revision!", first.kind AS "kind!", first.record_id AS "id!",
            first.what AS "what!", first.count AS "count!"
        FROM unnest($2::bigint[]) AS g (revision)
        CROSS JOIN LATERAL (SELECT r.kind, r.record_id, r.what, count(*) OVER () AS count
            FROM changed_records r WHERE r.workspace_id = $1 AND r.revision = g.revision
            ORDER BY r.place LIMIT $3) first"#,
        reading.workspace,
        &revisions,
        FEW,
    )
    .fetch_all(reading.write.db())
    .await?;
    let ids: HashSet<_> = rows.iter().map(|row| row.id).collect();
    let mut touched: HashMap<i64, (i64, Vec<Touched>)> = HashMap::new();
    for row in rows {
        let (count, all) = touched.entry(row.revision).or_default();
        *count = row.count;
        all.push(Touched {
            kind: row.kind,
            id: row.id,
            what: row.what,
        });
    }
    let entries = made.into_iter().map(|made| {
        let (count, records) = touched.remove(&made.revision).unwrap_or_default();
        Entry::Save(Save {
            made,
            count,
            records,
        })
    });
    let entries = entries.collect();
    let ids: Vec<_> = ids.into_iter().collect();
    let linked = reading.records(kinds, &ids).await?;
    let linked = linked.values().map(|(kind, one)| Record::new(*kind, one));
    Ok((entries, linked.collect()))
}
