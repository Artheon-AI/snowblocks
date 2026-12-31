//! An ordinary save compares documents only after it has locked and read them.
//! An undo keeps the usual rule for a whole field.
use serde_json::Value;
use snowblocks_actions::document;
use sqlx::types::Json;

use super::request::{LineConflict, Problem, Reason};
use super::{Actor, Found, Read, SaveRecord, SavedRecord, What, described};
use crate::platform::{Failure, Write, digest};

type Conflicts = Vec<Vec<LineConflict>>;

fn text(value: Option<&Value>) -> &str {
    value.and_then(Value::as_str).unwrap_or_default()
}

pub(super) fn merge(
    read: &mut [Read<'_>],
    found: &Found,
    problems: &mut Vec<Problem>,
) -> Option<Conflicts> {
    let mut replies = None;
    let count = read.len();
    for one in read {
        let What::Change(edits, None) = &mut one.what else {
            continue;
        };
        let Some(record) = one.asked.id.and_then(|id| found.records.get(&id)) else {
            continue;
        };
        for edit in edits {
            let Some(of) = described(one.fields, &edit.field.name).filter(|of| of.document) else {
                continue;
            };
            let replies = replies.get_or_insert_with(|| vec![Vec::new(); count]);
            let now = record.fields.get(&edit.field);
            if now == edit.saw.as_ref() || now == edit.want.as_ref() {
                continue;
            }
            let (merged, conflicts) =
                document::merge(text(edit.saw.as_ref()), text(now), text(edit.want.as_ref()));
            let field = edit.field.name.to_string();
            let Ok((_, want)) = of.read(one.fields, &merged.into()) else {
                problems.push(Problem {
                    field: Some(field),
                    ..one.asked.problem(Reason::Invalid)
                });
                continue;
            };
            edit.saw = now.cloned();
            edit.want = want;
            replies[one.asked.at].extend(conflicts.into_iter().map(|both| LineConflict {
                field: field.clone(),
                line: both.line,
                saw: both.saw,
                saved: both.saved,
                want: both.want,
            }));
        }
    }
    replies
}

fn request(input: &[SaveRecord]) -> Result<Vec<u8>, Failure> {
    Ok(digest(
        &serde_json::to_string(input).map_err(|_| Failure::Unavailable)?,
    ))
}

/// A conflict or a save that made no change would otherwise be forgotten.
pub(super) async fn remember(
    write: &mut Write,
    actor: &Actor,
    (operation, input): (&str, &[SaveRecord]),
    records: &mut [SavedRecord],
    replies: Option<Conflicts>,
    empty: bool,
) -> Result<(), Failure> {
    let Some(conflicts) = replies else {
        return Ok(());
    };
    for (one, lines) in records.iter_mut().zip(conflicts) {
        one.conflicts = lines;
    }
    if !empty && records.iter().all(|r| r.conflicts.is_empty()) {
        return Ok(());
    }
    let ids: Vec<_> = records.iter().map(|r| r.id).collect();
    let versions: Vec<_> = records.iter().map(|r| r.version).collect();
    let conflicts: Vec<_> = records.iter().map(|r| &r.conflicts).collect();
    sqlx::query!(
        "INSERT INTO document_replies
        (workspace_id,operation_id,account_id,request,records,versions,conflicts)
        VALUES ($1,$2,$3,$4,$5,$6,$7)",
        actor.workspace,
        operation,
        actor.account,
        request(input)?,
        &ids,
        &versions,
        serde_json::to_value(conflicts).map_err(|_| Failure::Unavailable)?
    )
    .execute(write.db())
    .await?;
    Ok(())
}

pub(super) async fn reply(
    write: &mut Write,
    actor: &Actor,
    operation: &str,
    input: &[SaveRecord],
) -> Result<Option<Vec<SavedRecord>>, Failure> {
    let row = sqlx::query!(
        r#"SELECT account_id,request,records,versions,conflicts AS "conflicts: Json<Conflicts>"
        FROM document_replies WHERE workspace_id=$1 AND operation_id=$2"#,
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
    Ok(Some(
        records
            .map(|(((one, id), version), conflicts)| SavedRecord {
                kind: one.kind.clone(),
                id,
                version,
                conflicts,
                replaced: vec![],
                follows: vec![],
                taken: vec![],
                stood: None,
            })
            .collect(),
    ))
}
