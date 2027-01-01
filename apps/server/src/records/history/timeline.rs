//! Two independent orders. Only the head of each stream competes for the next place.
use std::collections::HashMap;

use serde::Serialize;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::place::{Boundary, Token};
use super::{
    ENTRIES, Entry, Failure, History, Kinds, Made, Named, ReadHistory, Reading, Row, Somebody,
    answer, find, made,
};
use crate::records::query::timeline::{Key, Pointers, Selection};
use crate::records::{Field, Kind, Loaded, said};

#[derive(Serialize, ToSchema)]
#[schema(as = TimelinePointer)]
pub(super) struct Pointer {
    /// The entry itself, also its ID in `linked`.
    #[schema(value_type = String)]
    pub(super) id: Uuid,
    kind: String,
    at: String,
    person: Option<Named>,
    agent: Option<String>,
}

impl Pointer {
    pub(super) fn identify(
        &mut self,
        kind: &dyn Kind,
        record: &Loaded,
        people: &[Somebody],
        agents: &Agents,
    ) -> Result<(), Failure> {
        let rule = kind.on_timeline().ok_or(Failure::Unavailable)?;
        let by = said(&record.fields, &Field::once(rule.by));
        if !by.is_empty() {
            let id = crate::platform::id(by).ok_or(Failure::Unavailable)?;
            let who = people
                .iter()
                .find(|one| one.account_id == id)
                .ok_or(Failure::Unavailable)?;
            self.person = Some(who.person.clone());
        }
        self.agent = match rule.agent {
            Some(key) => named(record, key),
            None => agents.get(&self.id).cloned(),
        };
        Ok(())
    }
}

fn named(record: &Loaded, key: &'static str) -> Option<String> {
    let value = record.fields.get(&Field::once(key))?;
    value.as_str().map(str::to_owned)
}

/// By the entry, for those whose own fields do not say it.
type Agents = HashMap<Uuid, String>;

/// Find the agents in the history. A value that an undo brought back is from whoever gave it first.
pub(super) async fn agents(
    reading: &mut Reading,
    entries: &[Entry],
    own: &HashMap<Uuid, (&'static dyn Kind, Loaded)>,
) -> Result<Agents, Failure> {
    let (mut ids, mut fields, mut values) = (Vec::new(), Vec::new(), Vec::new());
    for entry in entries {
        if let Entry::Pointer(pointer) = entry
            && let Some((kind, record)) = own.get(&pointer.id)
            && let Some(field) = kind.on_timeline().and_then(|rule| rule.since)
            && let Some(value) = named(record, field)
        {
            ids.push(pointer.id);
            fields.push(field.to_owned());
            values.push(value);
        }
    }
    if ids.is_empty() {
        return Ok(Agents::new());
    }
    let rows = sqlx::query!(
        r#"SELECT one.id AS "id!", first.agent AS "agent!"
        FROM unnest($2::uuid[], $3::text[], $4::text[]) one(id, field, value)
        CROSS JOIN LATERAL (SELECT c.agent FROM changed_records r JOIN record_changes c
                ON c.workspace_id = $1 AND c.revision = r.revision
            WHERE r.workspace_id = $1 AND r.record_id = one.id AND r.fields @>
                jsonb_build_array(jsonb_build_object('field', one.field, 'after', one.value))
            ORDER BY r.revision LIMIT 1) first
        WHERE first.agent IS NOT NULL"#,
        reading.workspace,
        &ids,
        &fields,
        &values
    )
    .fetch_all(reading.write.db())
    .await?;
    Ok(rows.into_iter().map(|row| (row.id, row.agent)).collect())
}

pub(super) async fn page(
    reading: &mut Reading,
    kinds: Kinds,
    record: Uuid,
    input: &ReadHistory,
) -> Result<History, Failure> {
    let limit = input.limit.unwrap_or(ENTRIES);
    let show = input.show.as_deref();
    if !(1..=ENTRIES).contains(&limit)
        || show.is_some_and(|name| {
            name != "change"
                && (input.fields.is_some()
                    || find(kinds, name).and_then(Kind::on_timeline).is_none())
        })
    {
        return Err(Failure::InvalidRequest);
    }
    let (token, mut place) = Token::open(reading, input).await?;
    let name = sqlx::query_scalar!(
        "SELECT kind FROM changed_records
        WHERE workspace_id = $1 AND record_id = $2 AND what = 'added'",
        reading.workspace,
        record
    )
    .fetch_optional(reading.write.db())
    .await?;
    let kind = name.as_deref().and_then(|name| find(kinds, name));
    let mut records = vec![record];
    if let Some(kind) = kind
        && input.fields.is_none()
    {
        records.extend(
            kind.joined(reading.write.db(), reading.workspace, record)
                .await?,
        );
    }
    let (rows, changes) = if show.is_none_or(|name| name == "change") {
        changes(reading, &records, input.fields.as_deref(), &place, limit).await?
    } else {
        (Vec::new(), 0)
    };
    let Pointers {
        mut available,
        count,
        keys: Json(keys),
    } = if input.fields.is_none() && kind.is_some() {
        let selection = Selection {
            records: if kind.is_some_and(Kind::gathers_entries) {
                &records
            } else {
                &records[..1]
            },
            before: place.before.as_deref(),
            after: place.entry.as_ref(),
            show,
            limit,
        };
        selection
            .pointers(
                reading.write.db(),
                kinds,
                reading.workspace,
                reading.account,
            )
            .await?
    } else {
        Pointers {
            available: Vec::new(),
            count: 0,
            keys: Json(Vec::new()),
        }
    };
    // A record always has its creation, also when a filter or a cursor leaves it out.
    if name.is_some() && input.fields.is_none() {
        available.insert(0, "change".to_owned());
    }
    let older = (changes + count - limit).max(0);
    let revisions = rows.iter().flat_map(|one| [one.at.0, one.row.revision]);
    let revisions: Vec<_> = revisions.collect();
    let made = made(reading, &revisions).await?;
    let entries = merge(rows, &made, keys, &mut place, limit)?;
    let mut result = answer(reading, kinds, name, entries, None).await?;
    result.older = Some(older);
    result.available = input.fields.is_none().then_some(available);
    if older > 0 {
        result.next = Some(token.next(&place)?);
    }
    Ok(result)
}

/// Changes keep their revision order, even if a server's clock went back.
/// Pointers win a tie, then the kind and ID settle it between pointers.
fn merge(
    rows: Vec<Placed>,
    made: &[Made],
    keys: Vec<Key>,
    place: &mut Boundary,
    limit: i64,
) -> Result<Vec<Entry>, Failure> {
    let mut rows = rows.into_iter().peekable();
    let mut keys = keys.into_iter().peekable();
    let mut entries = Vec::new();
    for _ in 0..limit {
        let find = |revision| {
            let mut made = made.iter();
            made.find(|one| one.revision == revision)
                .ok_or(Failure::Unavailable)
        };
        let change = rows.peek().map(|one| find(one.at.0)).transpose()?;
        if let Some(one) = change
            && keys.peek().is_none_or(|key| one.exact > key.exact)
        {
            let Placed { at, row } = rows.next().ok_or(Failure::Unavailable)?;
            (place.revision, place.place) = at;
            // A new entry above this page belongs on a reload, even if this whole page was changes.
            if place.before.as_ref().is_none_or(|time| time > &one.exact) {
                place.before = Some(one.exact.clone());
                place.entry = None;
            }
            let made = find(row.revision)?.clone();
            entries.push(row.with(made)?);
        } else if let Some(key) = keys.next() {
            place.before = Some(key.exact);
            place.entry = Some((key.kind.clone(), key.id));
            entries.push(Entry::Pointer(Pointer {
                id: key.id,
                kind: key.kind,
                at: key.at,
                person: None,
                agent: None,
            }));
        } else {
            break;
        }
    }
    Ok(entries)
}

/// What a change says, and the revision and place at which it stands. That is another one for
/// writing that went on since somebody began to read.
struct Placed {
    at: (i64, i32),
    row: Row,
}

/// Count and order narrow keys. The saved fields can be long, so fetch them only for this page.
async fn changes(
    reading: &mut Reading,
    records: &[Uuid],
    fields: Option<&[String]>,
    place: &Boundary,
    limit: i64,
) -> Result<(Vec<Placed>, i64), Failure> {
    struct Position {
        revision: i64,
        place: i32,
        total: i64,
    }
    // A field filter needs the saved values of one record. Keep it out of the index-only
    // path even when PostgreSQL reuses a plan for many different companies.
    let keys = if let Some(fields) = fields {
        sqlx::query_as!(
            Position,
            r#"SELECT revision, place, count(*) OVER () AS "total!"
            FROM changed_records c
            WHERE workspace_id=$1 AND record_id=$2 AND (joined_into IS NULL OR joined_into > $7)
                AND revision <= $3 AND (revision < $3 OR place > $4)
                AND EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN joined_into IS NULL THEN c.fields
                    ELSE (SELECT l.fields FROM record_versions l WHERE l.workspace_id=$1
                        AND l.revision=last_save($1,c.revision) AND l.record_id=$2) END) f
                    WHERE f->>'field'=ANY($5))
            ORDER BY revision DESC, place LIMIT $6"#,
            reading.workspace,
            records[0],
            place.revision,
            place.place,
            fields,
            limit,
            place.start
        )
        .fetch_all(reading.write.db())
        .await?
    } else {
        // Count every change. If a page of other records has a newer change, this record
        // cannot appear. Keep ties at the cutoff because place decides within a save.
        sqlx::query_as!(
            Position,
            r#"WITH wanted AS NOT MATERIALIZED (
                SELECT record_id,revision,place FROM changed_records
                WHERE workspace_id=$1 AND (joined_into IS NULL OR joined_into > $6)
                    AND revision <= $3 AND (revision < $3 OR place > $4)
            )
            SELECT k.revision AS "revision!", k.place AS "place!", one.total AS "total!"
            FROM (
                SELECT target.id, sum(n) OVER ()::bigint AS total
                FROM unnest($2::uuid[]) target(id) CROSS JOIN LATERAL (
                    SELECT count(*) AS n, max(revision) AS latest FROM wanted WHERE record_id=target.id
                ) counts WHERE n>0
                ORDER BY latest DESC FETCH FIRST $5 ROWS WITH TIES
            ) one CROSS JOIN LATERAL (
                SELECT revision,place FROM wanted WHERE record_id=one.id
                ORDER BY revision DESC,place LIMIT $5
            ) k ORDER BY k.revision DESC,k.place LIMIT $5"#,
            reading.workspace,
            records,
            place.revision,
            place.place,
            limit,
            place.start
        )
        .fetch_all(reading.write.db())
        .await?
    };
    let Some(first) = keys.first() else {
        return Ok((Vec::new(), 0));
    };
    let (revisions, places): (Vec<_>, Vec<_>) =
        keys.iter().map(|key| (key.revision, key.place)).unzip();
    // A stretch of writing changes one record alone.
    let rows = sqlx::query!(
        r#"SELECT k.revision AS "at!",k.place AS "at_place!",r.revision AS "revision!",r.place AS "place!",r.kind AS "kind!",r.record_id AS "record_id!",r.what AS "what!",r.version AS "version!",r.fields
            FROM unnest($2::bigint[],$3::int[]) k(revision,place)
            CROSS JOIN LATERAL (SELECT last_save($1,k.revision) AS revision) l JOIN record_versions r
                ON r.workspace_id=$1 AND r.revision=l.revision AND r.place=k.place
            ORDER BY k.revision DESC,k.place"#,
        reading.workspace,
        &revisions,
        &places
    )
    .fetch_all(reading.write.db())
    .await?;
    let placed = rows.into_iter().map(|one| Placed {
        at: (one.at, one.at_place),
        row: Row {
            revision: one.revision,
            place: one.place,
            kind: one.kind,
            record_id: one.record_id,
            what: one.what,
            version: one.version,
            fields: one.fields,
        },
    });
    Ok((placed.collect(), first.total))
}
