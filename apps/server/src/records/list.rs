//! Reads records: the first rows of a list, only its IDs, and some records by their ID.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::cursor::Cursor;
use super::field::{Type, find as described, id_in};
use super::kind::{Field, Fields, Kind, Kinds, Listed, Loaded, find};
use super::save::Replaced;
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, Write, digest, id};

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
    /// Whether to list the trash, with the last one first, and not what is outside of it.
    #[serde(default)]
    trash: bool,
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
    /// The records that those link to.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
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
    /// When it went to the trash. Without it the record is not there. A record that links to one in
    /// the trash keeps the link, and nobody shows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    trashed_at: Option<String>,
    /// What to call it. Empty if it has no name.
    name: String,
    #[serde(flatten)]
    fields: Map<String, Value>,
}

impl Record {
    pub(super) fn new(kind: &dyn Kind, record: &Loaded) -> Self {
        let mut fields = Map::new();
        // Every record says its name, whether that is one of its fields or not.
        for (field, value) in record
            .fields
            .iter()
            .filter(|(field, _)| field.name != "name")
        {
            if field.repeats() {
                let all = fields
                    .entry(field.name.to_string())
                    .or_insert_with(|| Vec::<Value>::new().into());
                if let Value::Array(all) = all {
                    all.push(value.clone());
                }
            } else {
                fields.insert(field.name.to_string(), value.clone());
            }
        }
        Self {
            kind: kind.name().to_owned(),
            id: record.id,
            version: record.version,
            trashed_at: record.trashed_at.clone(),
            name: kind.title(&record.fields),
            fields,
        }
    }
}

/// Somebody whom a record names by the ID of their account.
#[derive(Debug, Serialize, ToSchema)]
#[schema(as = RecordPerson)]
pub(crate) struct Somebody {
    #[schema(value_type = String)]
    account_id: Uuid,
    #[serde(flatten)]
    person: Named,
    /// Whether they are no member any more.
    left: bool,
}

/// Everything that one answer needs, of one moment. Drop it at the end.
pub(super) struct Reading {
    pub(super) write: Write,
    pub(super) workspace: Uuid,
    pub(super) revision: i64,
    pub(super) mark: String,
}

impl Reading {
    /// Check who reads. It is the first statement, so the access is of the same moment as well.
    pub(super) async fn open(
        db: &Database,
        workspace: &WorkspaceContext,
        token: &str,
    ) -> Result<Self, Failure> {
        let mut write = Write::reading(db).await?;
        let reader = sqlx::query!(
            r#"SELECT r.workspace_id AS "id?", r.revision AS "revision!", r.mark AS "mark?"
            FROM record_reader($1,$2,$3,$4,$5) r"#,
            digest(token),
            workspace.actor.instance_id,
            workspace.actor.account_id,
            workspace.workspace_id,
            workspace.membership_id,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        Ok(Self {
            workspace: reader.id.ok_or(Failure::Forbidden)?,
            revision: reader.revision,
            mark: reader.mark.ok_or(Failure::Unavailable)?,
            write,
        })
    }

    /// Those of these records that are there, whatever kind they are.
    pub(super) async fn records(
        &mut self,
        kinds: Kinds,
        ids: &[Uuid],
    ) -> Result<HashMap<Uuid, (&'static dyn Kind, Loaded)>, Failure> {
        let names = sqlx::query_scalar!(
            "SELECT DISTINCT kind FROM changed_records
            WHERE workspace_id = $1 AND record_id = ANY($2) AND what = 'added'",
            self.workspace,
            ids,
        )
        .fetch_all(self.write.db())
        .await?;
        let mut records = HashMap::new();
        for kind in names.iter().filter_map(|name| find(kinds, name)) {
            for record in kind.load(self.write.db(), self.workspace, ids).await? {
                records.insert(record.id, (kind, record));
            }
        }
        Ok(records)
    }

    /// The records that these values lead to, each once and none that the answer has already.
    pub(super) async fn linked(
        &mut self,
        kinds: Kinds,
        values: &[Said<'_>],
        known: &HashSet<Uuid>,
    ) -> Result<Vec<Record>, Failure> {
        let mut wanted: HashMap<&'static str, HashSet<Uuid>> = HashMap::new();
        for &(kind, field, value) in values {
            let of = described(kind.fields(), field).map(|of| &of.is);
            if let (Some(Type::Link { kind }), Some(id)) = (of, id_in(value))
                && !known.contains(&id)
            {
                wanted.entry(kind).or_default().insert(id);
            }
        }
        let mut linked = Vec::new();
        for (kind, ids) in wanted {
            let kind = find(kinds, kind).ok_or(Failure::Unavailable)?;
            let mut ids: Vec<_> = ids.into_iter().collect();
            ids.sort();
            let loaded = kind.load(self.write.db(), self.workspace, &ids).await?;
            linked.extend(loaded.iter().map(|record| Record::new(kind, record)));
        }
        Ok(linked)
    }

    /// Everybody whom these values name, each once.
    pub(super) async fn people(
        &mut self,
        kinds: Kinds,
        values: &[Said<'_>],
    ) -> Result<Vec<Somebody>, Failure> {
        let shape = Shape::read(self.write.db(), kinds, self.workspace).await?;
        let person = |&&(kind, field, _): &&Said<'_>| {
            let of = described(shape.of(kind), field);
            of.is_some_and(|of| matches!(of.is, Type::Person))
        };
        let named = values.iter().filter(person);
        let named: HashSet<_> = named.filter_map(|(.., value)| id_in(value)).collect();
        if named.is_empty() {
            return Ok(Vec::new());
        }
        let people = sqlx::query!(
            r#"SELECT a.id, a.username, a.name, NOT EXISTS (SELECT FROM memberships m
                WHERE m.workspace_id = $1 AND m.account_id = a.id) AS "left!"
            FROM accounts a WHERE a.id = ANY($2) ORDER BY a.username"#,
            self.workspace,
            &named.into_iter().collect::<Vec<_>>(),
        )
        .fetch_all(self.write.db())
        .await?;
        let people = people.into_iter().map(|row| Somebody {
            account_id: row.id,
            person: Named {
                username: row.username,
                name: row.name,
            },
            left: row.left,
        });
        Ok(people.collect())
    }
}

/// A value in an answer, with the kind and the field that it is of.
pub(super) type Said<'a> = (&'static dyn Kind, &'a str, &'a Value);

/// Everything that these records say.
fn values<'a>(records: &'a [(&'static dyn Kind, Loaded)]) -> Vec<Said<'a>> {
    let mut all = Vec::new();
    for (kind, record) in records {
        let fields = record.fields.iter();
        all.extend(fields.map(|(field, value)| (*kind, &*field.name, value)));
    }
    all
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

/// The next ones in the trash, and how many there are in all.
async fn trash(
    reading: &mut Reading,
    kind: &dyn Kind,
    from: Option<Cursor>,
    limit: i64,
) -> Result<(Listed<Uuid>, i64), Failure> {
    let from = from.map(|from| match &from.values[..] {
        [Value::Number(at)] => at.as_i64().map(|at| (at, from.id)),
        _ => None,
    });
    let from = from.map(|from| from.ok_or(Failure::InvalidRequest));
    let (db, workspace) = (reading.write.db(), reading.workspace);
    let found = kind.trash(db, workspace, from.transpose()?, limit + 1);
    let (mut rows, count) = found.await?;
    let most = usize::try_from(limit).unwrap_or_default();
    let more = rows.len() > most;
    rows.truncate(most);
    let next = rows.last().filter(|_| more).map(|&(at, id)| Cursor {
        values: vec![at.into()],
        id,
    });
    let rows = rows.into_iter().map(|(_, id)| id).collect();
    Ok((Listed { rows, next }, count))
}

pub(super) async fn list(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<List, Failure> {
    let (kind, from) = wanted(db, kinds, input, token).await?;
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let workspace = reading.workspace;
    let (listed, count) = if input.trash {
        let (ids, count) = trash(&mut reading, kind, from, ROWS).await?;
        let mut rows = kind.load(reading.write.db(), workspace, &ids.rows).await?;
        rows.sort_by_key(|one| ids.rows.iter().position(|id| *id == one.id));
        let next = ids.next;
        (Listed { rows, next }, count)
    } else {
        let listed = kind.list(reading.write.db(), workspace, from.as_ref(), ROWS);
        listed.await?
    };
    let records: Vec<_> = listed.rows.into_iter().map(|one| (kind, one)).collect();
    let known = records.iter().map(|(_, record)| record.id).collect();
    Ok(List {
        count,
        people: reading.people(kinds, &values(&records)).await?,
        linked: reading.linked(kinds, &values(&records), &known).await?,
        records: records
            .iter()
            .map(|(kind, one)| Record::new(*kind, one))
            .collect(),
        next: next(listed.next.as_ref())?,
        revision: reading.revision,
        mark: reading.mark,
    })
}

pub(super) async fn ids(
    db: &Database,
    kinds: Kinds,
    input: &ListRecords,
    token: &str,
) -> Result<OnlyIds, Failure> {
    let (kind, from) = wanted(db, kinds, input, token).await?;
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let workspace = reading.workspace;
    let listed = if input.trash {
        trash(&mut reading, kind, from, MOST_IDS).await?.0
    } else {
        let listed = kind.ids(reading.write.db(), workspace, from.as_ref(), MOST_IDS);
        listed.await?
    };
    Ok(OnlyIds {
        ids: listed.rows,
        next: next(listed.next.as_ref())?,
        revision: reading.revision,
        mark: reading.mark,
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
    /// Those that are there or in the trash, in the order of the request. One that is missing was
    /// never here.
    pub(crate) records: Vec<Record>,
    /// The records that those link to, as they are now.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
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
    let mut reading = Reading::open(db, workspace, token).await?;
    let at = reading.workspace;
    let mut records = reading.records(kinds, &ids).await?;
    if let Some(version) = input.version {
        roll_back(&mut reading.write, at, version, &mut records).await?;
    }
    let records: Vec<_> = ids.iter().filter_map(|id| records.remove(id)).collect();
    let known = records.iter().map(|(_, record)| record.id).collect();
    Ok(Found {
        people: reading.people(kinds, &values(&records)).await?,
        linked: reading.linked(kinds, &values(&records), &known).await?,
        records: records
            .iter()
            .map(|(kind, one)| Record::new(*kind, one))
            .collect(),
        revision: reading.revision,
        mark: reading.mark,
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
        r#"SELECT r.record_id, r.version, r.what, r.fields, CASE r.what WHEN 'restored' THEN
            (SELECT moment(c.at) FROM changed_records d JOIN record_changes c
                ON c.workspace_id = $1 AND c.revision = d.revision
                WHERE d.workspace_id = $1 AND d.record_id = r.record_id
                    AND d.revision < r.revision AND d.what = 'deleted'
                ORDER BY d.revision DESC LIMIT 1) END AS trashed_at
        FROM changed_records r
        WHERE r.workspace_id = $1 AND r.record_id = ANY($2) AND r.version > $3
            AND r.what <> 'added'
        ORDER BY r.revision DESC"#,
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
        match &*change.what {
            "deleted" => record.trashed_at = None,
            "restored" => record.trashed_at = change.trashed_at,
            _ => {}
        }
        let replaced: Option<Vec<Replaced>> = change
            .fields
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| Failure::Unavailable)?;
        for one in replaced.unwrap_or_default() {
            put_back(*kind, &mut record.fields, &one);
        }
        record.version = change.version - 1;
    }
    Ok(())
}

fn put_back(kind: &dyn Kind, fields: &mut Fields, replaced: &Replaced) {
    let of = described(kind.fields(), &replaced.field).filter(|of| of.most.is_some());
    let place = |value: &Value| match of {
        Some(of) => Some(of.read(kind.fields(), value).ok()?.0),
        // It has only one, whatever that says. Its option may be gone by now.
        None => Some(Field {
            name: replaced.field.clone().into(),
            key: String::new(),
        }),
    };
    if let Some(field) = replaced.after.as_ref().and_then(place) {
        fields.remove(&field);
    }
    if let Some((field, value)) = replaced.before.as_ref().and_then(|v| Some((place(v)?, v))) {
        fields.insert(field, value.clone());
    }
}
