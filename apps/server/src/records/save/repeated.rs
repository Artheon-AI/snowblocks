//! A save that was sent before gets its answer again, from the history. Only who has an address that a
//! record came back without is asked anew.
use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{Value, json};
use snowblocks_actions::document;
use sqlx::types::Json;

use super::arrange::{Remembered, stood};
use super::documents::Conflicts;
use super::request::{Replaced, SaveRecord, Saved, SavedRecord};
use super::whose::{lost, whose};
use super::{Actor, Asked, Happens};
use crate::platform::{Failure, Write, digest};
use crate::records::kind::{Kinds, find};

/// The digest of what was asked for. Of a record that stayed as it is only the ID counts. Nothing
/// in the history belongs to it then, so what this says of it would outlast it.
pub(super) fn requested(
    records: &[SaveRecord],
    done: &[super::Done],
    arranged: &[Remembered],
) -> Result<Vec<u8>, Failure> {
    let touched: HashSet<_> = done
        .iter()
        .filter(|one| one.changes())
        .map(|one| one.at)
        .chain(arranged.iter().map(|one| one.at))
        .collect();
    digest_of(records, &touched)
}

fn digest_of(records: &[SaveRecord], changed: &HashSet<usize>) -> Result<Vec<u8>, Failure> {
    let all = records.iter().enumerate().map(|(at, record)| {
        if changed.contains(&at) {
            serde_json::to_value(record)
        } else {
            Ok(json!([record.kind, record.id]))
        }
    });
    let all: Result<Value, _> = all.collect();
    let all = all.map_err(|_| Failure::Unavailable)?;
    Ok(digest(&all.to_string()))
}

/// What an operation that was saved before did, from the history.
pub(super) async fn earlier(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    operation: &str,
    records: &[SaveRecord],
    asked: &[Asked<'_>],
) -> Result<Option<Saved>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT c.revision AS "revision!", c.mark AS "mark!",
            c.account_id = $3 AS "theirs!", c.request AS "request!",
            c.arranged AS "arranged?: Json<Vec<Remembered>>", r.place AS "place?",
            r.kind AS "kind?", r.record_id AS "id?", r.version AS "version?", r.what AS "what?",
            r.fields, r.stretch, (SELECT older.mark FROM record_changes older
                WHERE older.workspace_id=$1 AND older.revision=r.stretch AND r.stretch<c.revision) AS joined, r.effect AS "effect?: Json<crate::records::Effect>"
        FROM record_changes c
        -- One that only put cards in order changed no record.
        LEFT JOIN changed_records r ON r.workspace_id = c.workspace_id AND r.revision = c.revision
        WHERE c.workspace_id = $1 AND c.operation_id = $2 ORDER BY r.place"#,
        actor.workspace,
        operation,
        actor.account,
    )
    .fetch_all(write.db())
    .await?;
    let reply = reply(write, actor, operation, records).await?;
    let Some(first) = rows.first() else {
        return Ok(reply);
    };
    let arranged = first.arranged.as_ref().map_or(&[][..], |Json(all)| all);
    let stood = stood(arranged);
    let places = rows.iter().filter_map(|row| row.place).map(usize::try_from);
    let places = places.chain(arranged.iter().map(|one| Ok(one.at)));
    let places: Result<_, _> = places.collect();
    let places = places.map_err(|_| Failure::Unavailable)?;
    if !first.theirs || first.request != digest_of(records, &places)? {
        return Err(Failure::OperationReused);
    }
    let (revision, mark) = (first.revision, first.mark);
    let joined = first.joined.map(|id| id.to_string());
    let versions = versions_at(write, actor, asked, revision).await?;
    let mut answers = BTreeMap::new();
    for row in rows {
        let replaced = row.fields.map(serde_json::from_value).transpose();
        let replaced: Vec<Replaced> = replaced
            .map_err(|_| Failure::Unavailable)?
            .unwrap_or_default();
        let (Some(place), Some(kind), Some(id)) = (row.place, row.kind, row.id) else {
            continue;
        };
        let (Some(version), Some(what)) = (row.version, row.what) else {
            continue;
        };
        let place = usize::try_from(place).map_err(|_| Failure::Unavailable)?;
        let back = find(kinds, &kind).filter(|_| what == Happens::Restored.name());
        let replaced = match records.get(place) {
            Some(input) if row.stretch > Some(0) || input.append.is_some() => submitted(input),
            _ => replaced,
        };
        let saved = SavedRecord {
            kind,
            id,
            version,
            stood: stood.get(&place).copied(),
            taken: back.map_or_default(|kind| lost(kind, &replaced)),
            replaced,
            conflicts: Vec::new(),
            effect: row.effect.map(|value| value.0),
            follows: Vec::new(),
        };
        answers.insert(place, saved);
    }
    let records = asked.iter().map(|one| {
        answers.remove(&one.at).or_else(|| {
            Some(SavedRecord {
                kind: one.kind.name().to_owned(),
                id: one.id?,
                version: *versions.get(&one.id?)?,
                replaced: Vec::new(),
                conflicts: Vec::new(),
                effect: None,
                follows: Vec::new(),
                taken: Vec::new(),
                stood: stood.get(&one.at).copied(),
            })
        })
    });
    let records: Option<Vec<_>> = records.collect();
    let mut records = records.ok_or(Failure::Unavailable)?;
    let without_next_step = complete(&mut records, reply);
    whose(write, actor.workspace, kinds, &mut records).await?;
    Ok(Some(Saved {
        joined,
        without_next_step,
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records,
        // What they brought along has its place after them.
        also: answers.into_values().collect(),
        sums: None,
    }))
}

/// Only the parts of the reply that are absent from both request and history.
fn complete(records: &mut [SavedRecord], reply: Option<Saved>) -> Vec<uuid::Uuid> {
    let mut without_next_step = Vec::new();
    if let Some(reply) = reply {
        without_next_step = reply.without_next_step;
        for (record, previous) in records.iter_mut().zip(reply.records) {
            record.conflicts = previous.conflicts;
            if !previous.replaced.is_empty() {
                record.replaced = previous.replaced;
            }
        }
    }
    without_next_step
}

fn request(input: &[SaveRecord]) -> Result<Vec<u8>, Failure> {
    Ok(digest(
        &serde_json::to_string(input).map_err(|_| Failure::Unavailable)?,
    ))
}

/// Keep only what the history cannot tell us: a save that changed nothing,
/// conflicting lines and which records lost their last step at this revision.
pub(super) async fn remember(
    write: &mut Write,
    actor: &Actor,
    (operation, input): (&str, &[SaveRecord]),
    saved: &mut Saved,
    replies: Option<Conflicts>,
    writing: bool,
) -> Result<(), Failure> {
    let records = &mut saved.records;
    let left = &saved.without_next_step;
    for (one, lines) in records.iter_mut().zip(replies.into_iter().flatten()) {
        one.conflicts = lines;
    }
    let different = writing && records[0].replaced != submitted(&input[0]);
    if !different
        && saved.revision.is_some()
        && left.is_empty()
        && records.iter().all(|r| r.conflicts.is_empty())
    {
        return Ok(());
    }
    let ids: Vec<_> = records.iter().map(|r| r.id).collect();
    let versions: Vec<_> = records.iter().map(|r| r.version).collect();
    let conflicts: Vec<_> = records.iter().map(|r| &r.conflicts).collect();
    let conflicts = serde_json::to_value(conflicts).map_err(|_| Failure::Unavailable)?;
    let replaced = different.then(|| json!(records[0].replaced));
    let mut mentions = Vec::new();
    for said in replaced.iter().chain([&conflicts]) {
        mentioned(said, &mut mentions);
    }
    sqlx::query!(
        "INSERT INTO save_replies
        (workspace_id,operation_id,account_id,request,records,versions,conflicts,without_next_step,replaced,mentions)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        actor.workspace,
        operation,
        actor.account,
        request(input)?,
        &ids,
        &versions,
        conflicts,
        left,
        replaced,
        &mentions
    )
    .execute(write.db())
    .await?;
    Ok(())
}

/// The records that these lines mention. Members have accounts, and are nobody to erase here.
fn mentioned(said: &Value, ids: &mut Vec<uuid::Uuid>) {
    match said {
        Value::String(text) if text.contains("@[") => {
            let blocks = document::read(text);
            let those = document::mentions(&blocks).filter(|one| one.mention != "member");
            ids.extend(those.filter_map(|one| uuid::Uuid::parse_str(&one.id).ok()));
        }
        Value::Array(all) => all.iter().for_each(|one| mentioned(one, ids)),
        Value::Object(all) => all.values().for_each(|one| mentioned(one, ids)),
        _ => {}
    }
}

async fn reply(
    write: &mut Write,
    actor: &Actor,
    operation: &str,
    input: &[SaveRecord],
) -> Result<Option<Saved>, Failure> {
    let row = sqlx::query!(
        r#"SELECT account_id,request,records,versions,without_next_step,CASE WHEN jsonb_typeof(replaced)='array' THEN replaced END AS "replaced: Json<Vec<Replaced>>",conflicts AS "conflicts: Json<Conflicts>"
        FROM save_replies WHERE workspace_id=$1 AND operation_id=$2"#,
        actor.workspace,
        operation
    )
    .fetch_optional(write.db())
    .await?;
    let Some(row) = row else { return Ok(None) };
    if Some(row.account_id) != actor.account || row.request != request(input)? {
        return Err(Failure::OperationReused);
    }
    let records = input
        .iter()
        .zip(row.records)
        .zip(row.versions)
        .zip(row.conflicts.0);
    let mut saved = Saved::unchanged(
        records
            .map(|(((one, id), version), conflicts)| SavedRecord {
                kind: one.kind.clone(),
                id,
                version,
                conflicts,
                replaced: vec![],
                effect: None,
                follows: vec![],
                taken: vec![],
                stood: None,
            })
            .collect(),
    );
    if let Some(Json(parts)) = row.replaced {
        saved.records[0].replaced = parts;
    }
    saved.without_next_step = row.without_next_step;
    Ok(Some(saved))
}

/// An edit that changed nothing left no row. Its version is the one the record had then.
async fn versions_at(
    write: &mut Write,
    actor: &Actor,
    asked: &[Asked<'_>],
    revision: i64,
) -> Result<HashMap<uuid::Uuid, i64>, Failure> {
    let ids: Vec<_> = asked.iter().filter_map(|one| one.id).collect();
    let versions = sqlx::query!(
        r#"SELECT DISTINCT ON (record_id) record_id, version FROM changed_records
        WHERE workspace_id = $1 AND record_id = ANY($2) AND revision <= $3
        ORDER BY record_id, revision DESC"#,
        actor.workspace,
        &ids,
        revision,
    )
    .fetch_all(write.db())
    .await?;
    Ok(versions
        .into_iter()
        .map(|row| (row.record_id, row.version))
        .collect())
}

/// Once the digest matches, a writer has supplied the two texts again. Only
/// a merge or a change of spelling by the server needs a separate answer.
fn submitted(record: &SaveRecord) -> Vec<Replaced> {
    let mut parts: Vec<_> = record
        .edit
        .iter()
        .flatten()
        .filter(|e| e.saw != e.want)
        .map(|e| Replaced {
            field: e.field.clone(),
            before: e.saw.clone(),
            after: e.want.clone(),
        })
        .collect();
    parts.sort_by(|a, b| a.field.cmp(&b.field));
    parts
}
