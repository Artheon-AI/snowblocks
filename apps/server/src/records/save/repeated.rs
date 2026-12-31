//! A save that was sent before gets its answer again, from the history. Only who has an address that a
//! record came back without is asked anew.
use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{Value, json};
use sqlx::types::Json;

use super::arrange::{Remembered, stood};
use super::request::{Replaced, SaveRecord, Saved, SavedRecord};
use super::whose::{lost, whose};
use super::{Actor, Asked, Happens};
use crate::platform::{Failure, Write, digest};
use crate::records::kind::{Kinds, find};

/// The digest of what was asked for. Of a record that stayed as it is only the ID counts. Nothing
/// in the history belongs to it then, so what this says of it would outlast it.
pub(super) fn requested(
    records: &[SaveRecord],
    changed: &HashSet<usize>,
) -> Result<Vec<u8>, Failure> {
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
            r.fields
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
    let reply = super::documents::reply(write, actor, operation, records).await?;
    let Some(first) = rows.first() else {
        return Ok(reply.map(|records| Saved {
            revision: None,
            mark: None,
            records,
            also: Vec::new(),
            sums: None,
        }));
    };
    let arranged = first.arranged.as_ref().map_or(&[][..], |Json(all)| all);
    let stood = stood(arranged);
    let places = rows.iter().filter_map(|row| row.place).map(usize::try_from);
    let places = places.chain(arranged.iter().map(|one| Ok(one.at)));
    let places: Result<_, _> = places.collect();
    let places = places.map_err(|_| Failure::Unavailable)?;
    if !first.theirs || first.request != requested(records, &places)? {
        return Err(Failure::OperationReused);
    }
    let (revision, mark) = (first.revision, first.mark);
    // An edit that changed nothing left no row. Its version is the one that the record had then.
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
    let versions: HashMap<_, _> = versions
        .into_iter()
        .map(|row| (row.record_id, row.version))
        .collect();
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
        let saved = SavedRecord {
            kind,
            id,
            version,
            stood: stood.get(&place).copied(),
            taken: back.map_or_default(|kind| lost(kind, &replaced)),
            replaced,
            conflicts: Vec::new(),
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
                follows: Vec::new(),
                taken: Vec::new(),
                stood: stood.get(&one.at).copied(),
            })
        })
    });
    let records: Option<Vec<_>> = records.collect();
    let mut records = records.ok_or(Failure::Unavailable)?;
    if let Some(reply) = reply {
        for (record, previous) in records.iter_mut().zip(reply) {
            record.conflicts = previous.conflicts;
        }
    }
    whose(write, actor.workspace, kinds, &mut records).await?;
    Ok(Some(Saved {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records,
        // What they brought along has its place after them.
        also: answers.into_values().collect(),
        sums: None,
    }))
}
