//! A finish or reopen is an intention. Only after the lock do we know
//! whether to change anything, and which two values to put in the history.
use serde_json::Value;
use uuid::Uuid;

use super::{Actor, Asked, Done, Edit, Field, Found, Given, Read, What};
use crate::platform::{Failure, Write};

pub(super) async fn apply(
    write: &mut Write,
    actor: &Actor,
    read: &mut [Read<'_>],
    found: &Found,
) -> Result<bool, Failure> {
    if !read
        .iter()
        .any(|one| matches!(one.asked.given, Given::Finish { .. }))
    {
        return Ok(false);
    }
    let person = actor.account.ok_or(Failure::InvalidRequest)?;
    let now = sqlx::query_scalar!(r#"SELECT moment(clock_timestamp()) AS "now!""#)
        .fetch_one(write.db())
        .await?;
    for one in read {
        let Given::Finish { finish, at, by } = one.asked.given else {
            continue;
        };
        let Some(record) = one.asked.id.and_then(|id| found.records.get(&id)) else {
            continue;
        };
        let at = Field::once(at);
        let by = Field::once(by);
        let before = &record.fields;
        let change = |field: Field, value: Value| Edit {
            saw: before.get(&field).cloned(),
            want: finish.then_some(value),
            field,
        };
        // Include an edit even on a no-op, so the trash rule still applies.
        let edits = if finish && before.contains_key(&at) {
            vec![Edit {
                field: at.clone(),
                saw: None,
                want: before.get(&at).cloned(),
            }]
        } else {
            vec![
                change(at, now.clone().into()),
                change(by, person.to_string().into()),
            ]
        };
        one.what = What::Change(edits, None);
    }
    Ok(true)
}

/// Called while holding the revision, after any save that took the previous one committed.
pub(super) async fn left(
    write: &mut Write,
    workspace: Uuid,
    asked: &[Asked<'_>],
    done: &[Done],
) -> Result<Vec<Uuid>, Failure> {
    let mut left = Vec::new();
    if let Some(kind) = asked
        .iter()
        .find(|one| matches!(one.given, Given::Finish { finish: true, .. }))
        .map(|one| one.kind)
    {
        let finished: Vec<_> = done
            .iter()
            .filter(|one| {
                one.changes()
                    && asked
                        .get(one.at)
                        .is_some_and(|one| matches!(one.given, Given::Finish { finish: true, .. }))
            })
            .map(|one| one.record.id)
            .collect();
        if !finished.is_empty() {
            left = kind
                .without_next_step(write.db(), workspace, &finished)
                .await?;
        }
    }
    Ok(left)
}
