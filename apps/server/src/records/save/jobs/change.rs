//! One ordinary save. Who asked and the run come from the job.
use super::super::{
    Actor, Asked, Beside, EditField, Given, Kinds, Shape, Yields, arrange, fit, follows, read,
    store, write_change,
};
use crate::platform::{Failure, Write, secret};
use crate::records::kind::find;
use serde_json::{Map, Value};
use uuid::Uuid;

pub(super) async fn save(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    run: Option<Uuid>,
    name: &str,
    ids: &[Uuid],
    set: &Map<String, Value>,
) -> Result<Vec<Uuid>, Failure> {
    let workspace = actor.workspace;
    let shape = Shape::read(write.db(), kinds, workspace).await?;
    let kind = find(kinds, name).ok_or(Failure::InvalidRequest)?;
    let fields = set
        .iter()
        .map(|(key, value)| EditField {
            field: key.clone(),
            saw: None,
            want: Some(value.clone()),
        })
        .collect::<Vec<_>>();
    let asked = ids
        .iter()
        .enumerate()
        .map(|(at, &id)| Asked {
            at,
            kind,
            id: Some(id),
            named: Some(id.to_string()),
            given: Given::Change(&fields, None),
            place: None,
            replaces: false,
            yields: Yields::Nothing,
        })
        .collect::<Vec<_>>();
    let (mut changes, problems) = read(&asked, kinds, &shape, actor)?;
    let (mut found, also) = follows::hold(write, workspace, kinds, &shape, &changes).await?;
    for one in &mut changes {
        if let super::super::What::Change(edits, _) = &mut one.what
            && let Some(record) = one.asked.id.and_then(|id| found.records.get(&id))
        {
            for edit in edits {
                edit.saw = record.fields.get(&edit.field).cloned();
            }
        }
    }
    let beside = follows::beside(kinds, &found, &asked, &also);
    changes.extend(read(&beside, kinds, &shape, actor)?.0);
    found.follows = also;
    let mut done =
        fit(&mut changes, &found, actor, problems).map_err(|_| Failure::InvalidRequest)?;
    let cause = follows::Cause::Named(&changes[..asked.len()]);
    follows::apply(write, actor, kinds, &shape, (&mut found, &mut done), cause).await?;
    store(write, workspace, kinds, &found, &done).await?;
    arrange(write, workspace, &asked, &done).await?;
    let changed = done
        .iter()
        .filter(|one| one.at < asked.len() && one.changes())
        .map(|one| one.record.id)
        .collect();
    if done.iter().any(super::super::Done::changes) {
        let operation = secret().map_err(|_| Failure::Unavailable)?;
        write_change(
            write,
            actor,
            &(&operation, Vec::new()),
            &done,
            Beside {
                job: run,
                ..Default::default()
            },
        )
        .await?;
    }
    Ok(changed)
}
