//! Reads records: the first rows of a list, only its IDs, and some records by their ID.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::cursor::Cursor;
use super::field::{Type, find as described, id_in};
use super::kind::{Field, Fields, Kind, Kinds, Loaded, find};
use super::query::{Asked, Condition, Query, Sort};
use super::save::Replaced;
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, Write, digest, id};

const ROWS: i64 = 50;
const MOST_IDS: i64 = 10_000;
/// Whoever looks for something mostly sees the first cells. The others come once they go on.
const FIRST_HITS: i64 = 1000;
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
    /// Words that all have to be in what a record is found by: its name, addresses, numbers and web
    /// addresses, or in those of a record that it belongs to. Accents and capital letters make no
    /// difference.
    #[serde(default)]
    #[schema(max_length = 200)]
    search: Option<String>,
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
    /// All of these have to fit.
    #[serde(default, rename = "where")]
    #[schema(max_items = 20)]
    conditions: Vec<Condition>,
    /// Whether to list the trash, and not what is outside of it.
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
    /// The kinds whose records decide what is in the list and in which order. It is another one
    /// only after one of these changed.
    depends_on: Vec<&'static str>,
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
    /// As in the list of whole records.
    depends_on: Vec<&'static str>,
}

/// Where a table says what somebody looks for.
#[derive(Serialize, ToSchema)]
#[schema(as = RecordHits)]
pub(crate) struct Hits {
    revision: i64,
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
        shape: &Shape,
        values: &[Said<'_>],
    ) -> Result<Vec<Somebody>, Failure> {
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
    fn asked(&self) -> Asked<'_> {
        Asked {
            search: self.search.as_deref(),
            shown: &self.shown,
            time_zone: self.time_zone.as_deref(),
            sort: &self.sort,
            conditions: &self.conditions,
            trash: self.trash,
        }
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
    let query = Query::read(reading.write.db(), workspace, (kind, fields), input.asked()).await?;
    let (listed, count) = query
        .rows(reading.write.db(), workspace, from.as_ref(), ROWS)
        .await?;
    let records = listed
        .rows
        .into_iter()
        .map(|one| (kind, one.loaded(fields)));
    let records: Vec<_> = records.collect();
    let known = records.iter().map(|(_, record)| record.id).collect();
    Ok(List {
        count,
        people: reading.people(shape, &values(&records)).await?,
        linked: reading.linked(kinds, &values(&records), &known).await?,
        records: records
            .iter()
            .map(|(kind, one)| Record::new(*kind, one))
            .collect(),
        next: next(listed.next.as_ref())?,
        depends_on: query.depends_on(),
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
    let (workspace, fields) = (reading.workspace, shape.of(*kind));
    let query = Query::read(
        reading.write.db(),
        workspace,
        (*kind, fields),
        input.asked(),
    )
    .await?;
    let listed = query
        .ids(reading.write.db(), workspace, from.as_ref(), MOST_IDS)
        .await?;
    Ok(OnlyIds {
        ids: listed.rows,
        next: next(listed.next.as_ref())?,
        depends_on: query.depends_on(),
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
    let (workspace, fields) = (reading.workspace, shape.of(*kind));
    let query = Query::read(
        reading.write.db(),
        workspace,
        (*kind, fields),
        input.asked(),
    )
    .await?;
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
        revision: reading.revision,
        mark: std::mem::take(&mut reading.mark),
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
    let shape = Shape::read(reading.write.db(), kinds, at).await?;
    Ok(Found {
        people: reading.people(&shape, &values(&records)).await?,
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
