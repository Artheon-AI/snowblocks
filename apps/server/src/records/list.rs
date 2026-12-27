//! Reads records: the first rows of a list, only its IDs, and some records by their ID.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::cursor::Cursor;
use super::kind::{Fields, Kind, Kinds, Loaded, Reader, find};
use super::save::Replaced;
use crate::platform::{Database, Failure, WorkspaceContext, Write, id};

const ROWS: i64 = 50;
const MOST_IDS: i64 = 10_000;
const MOST_READ: usize = 100;

/// Which list, and from where.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListRecords {
    pub(super) workspace: WorkspaceContext,
    /// Such as `contact`.
    kind: String,
    /// What `next` was in the answer before. None for the beginning.
    cursor: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordList)]
pub(crate) struct List {
    /// All of it is as it was at this revision.
    revision: i64,
    /// Names this revision in this history.
    mark: String,
    /// How many records the whole list has.
    count: i64,
    /// The next ones, in their order.
    records: Vec<Record>,
    /// Where to go on. None after the last one.
    next: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordIds)]
pub(crate) struct OnlyIds {
    revision: i64,
    mark: String,
    /// Up to 10,000, in the order of the list.
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
    /// Where to go on, also for the list of whole records. None after the last one.
    next: Option<String>,
}

/// A record as it is saved. Beside these it has the fields of its kind that say something. One that
/// it can have several of is a list.
#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Record {
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// How often it was saved. Of two answers about one record the higher one counts.
    version: i64,
    /// What to call it. Empty if it has no name.
    name: String,
    #[serde(flatten)]
    fields: Map<String, Value>,
}

impl Record {
    fn new(kind: &dyn Kind, record: &Loaded) -> Self {
        let mut fields = Map::new();
        for (field, value) in &record.fields {
            if field.repeats() {
                let all = fields
                    .entry(field.name)
                    .or_insert_with(|| Vec::<Value>::new().into());
                if let Value::Array(all) = all {
                    all.push(value.clone());
                }
            } else {
                fields.insert(field.name.to_owned(), value.clone());
            }
        }
        Self {
            kind: kind.name().to_owned(),
            id: record.id,
            version: record.version,
            name: kind.title(&record.fields),
            fields,
        }
    }
}

fn next(cursor: Option<&Cursor>) -> Result<Option<String>, Failure> {
    cursor.map(Cursor::text).transpose()
}

/// The kind and the place that a request names. Whoever may not read hears that first, so this
/// asks before it says that there is no such list.
async fn wanted(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<(&'static dyn Kind, Option<Cursor>), Failure> {
    let cursor = input.cursor.as_deref().map(Cursor::read).transpose();
    if let (Some(kind), Ok(cursor)) = (find(kinds, &input.kind), cursor) {
        return Ok((kind, cursor));
    }
    input.workspace.allows(db, token, |_| true).await?;
    Err(Failure::InvalidRequest)
}

pub(super) async fn list(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<List, Failure> {
    let (kind, from) = wanted(db, kinds, input, token).await?;
    let reader = Reader::new(&input.workspace, token);
    let (listed, count) = kind.list(db, &reader, from.as_ref(), ROWS).await?;
    let records = listed.rows.into_iter();
    Ok(List {
        revision: listed.revision,
        mark: listed.mark,
        count,
        records: records.map(|record| Record::new(kind, &record)).collect(),
        next: next(listed.next.as_ref())?,
    })
}

pub(super) async fn ids(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<OnlyIds, Failure> {
    let (kind, from) = wanted(db, kinds, input, token).await?;
    let reader = Reader::new(&input.workspace, token);
    let listed = kind.ids(db, &reader, from.as_ref(), MOST_IDS).await?;
    Ok(OnlyIds {
        revision: listed.revision,
        mark: listed.mark,
        ids: listed.rows,
        next: next(listed.next.as_ref())?,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadRecords {
    pub(super) workspace: WorkspaceContext,
    /// Of any kinds.
    #[schema(min_items = 1, max_items = 100)]
    ids: Vec<String>,
    /// How each of them was at this version. None for how it is now.
    #[schema(minimum = 1)]
    version: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
#[schema(as = Records)]
pub(crate) struct Found {
    revision: i64,
    mark: String,
    /// Those that are there, in the order of the request. One that is missing was never here.
    pub(crate) records: Vec<Record>,
}

pub(crate) async fn read(
    db: &Database,
    kinds: Kinds,
    input: &ReadRecords,
    token: &str,
) -> Result<Found, Failure> {
    let ReadRecords { workspace, ids, .. } = input;
    if ids.is_empty() || ids.len() > MOST_READ || input.version.is_some_and(|version| version < 1) {
        workspace.allows(db, token, |_| true).await?;
        return Err(Failure::InvalidRequest);
    }
    let ids: Vec<_> = ids.iter().filter_map(|one| id(one)).collect();
    // The access, the kinds and the records are of one moment.
    let mut reading = Write::reading(db).await?;
    let reader = Reader::new(workspace, token);
    let place = sqlx::query!(
        r#"SELECT r.workspace_id AS "id?", r.revision AS "revision!", r.mark AS "mark?",
            ARRAY(SELECT DISTINCT c.kind FROM changed_records c WHERE c.workspace_id = r.workspace_id
                AND c.record_id = ANY($6) AND c.what = 'added') AS "kinds!"
        FROM record_reader($1,$2,$3,$4,$5) r"#,
        reader.token,
        workspace.actor.instance_id,
        workspace.actor.account_id,
        workspace.workspace_id,
        workspace.membership_id,
        &ids,
    )
    .fetch_optional(reading.db())
    .await?
    .ok_or(Failure::Unauthorized)?;
    let at = place.id.ok_or(Failure::Forbidden)?;
    let mut records = HashMap::new();
    for kind in place.kinds.iter().filter_map(|name| find(kinds, name)) {
        for record in kind.load(reading.db(), at, &ids).await? {
            records.insert(record.id, (kind, record));
        }
    }
    if let Some(version) = input.version {
        roll_back(&mut reading, at, version, &mut records).await?;
    }
    let records = ids.iter().filter_map(|id| records.remove(id));
    Ok(Found {
        revision: place.revision,
        mark: place.mark.ok_or(Failure::Unavailable)?,
        records: records
            .map(|(kind, record)| Record::new(kind, &record))
            .collect(),
    })
}

/// Take back what changed since a version, from the newest. The history has what was there before.
async fn roll_back(
    reading: &mut Write,
    workspace: Uuid,
    version: i64,
    records: &mut HashMap<Uuid, (&'static dyn Kind, Loaded)>,
) -> Result<(), Failure> {
    let ids: Vec<_> = records.keys().copied().collect();
    let changes = sqlx::query!(
        r#"SELECT record_id, version, fields AS "fields!" FROM changed_records
        WHERE workspace_id = $1 AND record_id = ANY($2) AND version > $3 AND what = 'edited'
        ORDER BY revision DESC"#,
        workspace,
        &ids,
        version,
    )
    .fetch_all(reading.db())
    .await?;
    for change in changes {
        let Some((kind, record)) = records.get_mut(&change.record_id) else {
            continue;
        };
        let replaced: Vec<Replaced> =
            serde_json::from_value(change.fields).map_err(|_| Failure::Unavailable)?;
        for one in replaced {
            put_back(*kind, &mut record.fields, &one);
        }
        record.version = change.version - 1;
    }
    Ok(())
}

fn put_back(kind: &dyn Kind, fields: &mut Fields, replaced: &Replaced) {
    let read = |value: &Option<Value>| kind.read(&replaced.field, value.as_ref()?).ok();
    if let Some((field, _)) = read(&replaced.after) {
        fields.remove(&field);
    }
    if let Some((field, Some(value))) = read(&replaced.before) {
        fields.insert(field, value);
    }
}
