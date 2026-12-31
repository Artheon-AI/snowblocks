//! Claim uploads in ID order, after the operation has had its chance to replay.
//! A refusal anywhere else in the save rolls all claims back.
use std::collections::BTreeMap;

use super::{Actor, Field, Problem, Read, Reason, SaveRecord, What};
use crate::platform::{Failure, Write, id};
use crate::uploads::Store;

pub(super) async fn claim(
    store: &Store,
    write: &mut Write,
    actor: &Actor,
    records: &[SaveRecord],
    read: &mut [Read<'_>],
    problems: &mut Vec<Problem>,
) -> Result<(), Failure> {
    let mut claims = BTreeMap::new();
    for (record, one) in records.iter().zip(read) {
        let needed = one.asked.kind.needs_upload() && one.asked.is_new();
        if !needed {
            if record.upload.is_some() {
                problems.push(one.asked.problem(Reason::Invalid));
            }
            continue;
        }
        let Some(upload) = record.upload.as_deref().and_then(id) else {
            problems.push(one.asked.problem(Reason::Missing));
            continue;
        };
        if let Some(other) = claims.insert(upload, one) {
            problems.push(other.asked.problem(Reason::Missing));
        }
    }
    if claims.is_empty() || !problems.is_empty() {
        return Ok(());
    }
    let ids: Vec<_> = claims.keys().copied().collect();
    let claimed = store
        .claim(write.db(), actor.workspace, actor.account, &ids)
        .await?;
    for (upload, one) in claims {
        if claimed.contains(&upload)
            && let What::Add(fields) = &mut one.what
        {
            fields.insert(Field::once("content_id"), upload.to_string().into());
        } else {
            problems.push(one.asked.problem(Reason::Missing));
        }
    }
    Ok(())
}
