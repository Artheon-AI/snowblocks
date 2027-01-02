//! A change of options moves their records in the same save.
use std::collections::BTreeSet;

use serde_json::Value;
use uuid::Uuid;

use super::super::ahead::Ahead;
use super::super::arrange::arrange;
use super::super::decide::fit;
use super::super::read::read;
use super::super::request::EditField;
use super::super::store::store;
use super::super::undo::Back;
use super::super::{Actor, Done, Found, Yields};
use crate::platform::{Failure, Write};
use crate::records::field::{Choice, Description, Type, find as described};
use crate::records::kind::{Kind, Kinds, Loaded};
use crate::records::options::List;
use crate::records::shape::Shape;

/// The refusal for one that records still have.
pub(super) async fn used(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &dyn List,
    option: Uuid,
    instead: Option<&Choice>,
) -> Result<Option<Failure>, Failure> {
    let (mut records, mut trashed) = (0, 0);
    for (kind, ids) in having(write, kinds, workspace, list.name(), option).await? {
        let all = kind.load(write.db(), workspace, &ids).await?;
        let in_trash = all.iter().filter(|one| one.trashed_at.is_some());
        trashed += i64::try_from(in_trash.count()).unwrap_or(i64::MAX);
        records += i64::try_from(all.len()).unwrap_or(i64::MAX);
    }
    Ok((records > 0).then(|| Failure::OptionUsed {
        records,
        trashed,
        to: instead.map(|one| one.id.to_string()),
    }))
}

/// The records of each kind that say this option.
pub(super) async fn having(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    option: Uuid,
) -> Result<Vec<(&'static dyn Kind, Vec<Uuid>)>, Failure> {
    let mut all = Vec::new();
    for kind in kinds {
        if kind.lists().iter().any(|one| one.name() == list) {
            let ids = kind.having(write.db(), workspace, list, option).await?;
            if !ids.is_empty() {
                all.push((*kind, ids));
            }
        }
    }
    Ok(all)
}

/// What gives each record that says this option another one.
pub(super) async fn moves(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    both: (Uuid, Uuid),
    ahead: &mut Ahead,
) -> Result<Vec<Back>, Failure> {
    let mut all = Vec::new();
    for (kind, ids) in having(write, kinds, workspace, list, both.0).await? {
        let records = ahead.now(write, workspace, kind, &ids).await?;
        all.extend(records.filter_map(|one| moved(kind, one, list, both)));
    }
    Ok(all)
}

/// What gives this record the other option. None if it has the first one no more.
fn moved(kind: &'static dyn Kind, record: &Loaded, list: &str, both: (Uuid, Uuid)) -> Option<Back> {
    let edits = record.fields.iter().filter_map(|(field, value)| {
        let of = described(kind.fields(), &field.name).filter(|of| of.made.is_none())?;
        Some(EditField {
            field: field.name.to_string(),
            saw: Some(value.clone()),
            want: Some(replaced(of, value, list, both)?),
        })
    });
    let edits: Vec<_> = edits.collect();
    (!edits.is_empty()).then_some(Back {
        kind,
        id: record.id,
        edits,
        moves: None,
    })
}

/// This value with the other option, if it says the first one.
fn replaced(
    of: &Description,
    value: &Value,
    list: &str,
    (from, to): (Uuid, Uuid),
) -> Option<Value> {
    let from = Value::from(from.to_string());
    let is_it = |is: &Type| matches!(is, Type::Choice { list: own, .. } if own == list);
    if is_it(&of.is) {
        return (*value == from).then(|| to.to_string().into());
    }
    let parts = of.parts().iter().filter(|part| is_it(&part.is.is));
    let says: Vec<_> = parts.filter(|part| value[part.key()] == from).collect();
    (!says.is_empty()).then(|| {
        let mut value = value.clone();
        for part in says {
            value[part.key()] = to.to_string().into();
        }
        value
    })
}

/// Give every record that says this option the other one, as if somebody did it with each of them.
pub(super) async fn replace(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    list: &dyn List,
    both: (Uuid, Uuid),
    ahead: Ahead,
) -> Result<Vec<Done>, Failure> {
    let those = having(write, kinds, actor.workspace, list.name(), both.0).await?;
    let held = ahead.hold(write, actor.workspace, &those).await?;
    let mut moves = Vec::new();
    for (kind, ids) in those {
        let records = ids.iter().filter_map(|id| held.get(id));
        moves.extend(records.filter_map(|one| moved(kind, one, list.name(), both)));
    }
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    let asked: Vec<_> = moves
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Nothing, true))
        .collect();
    // It has the option that goes as one that was removed, and what already says that still fits.
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (mut read, problems) = read(&asked, kinds, &shape, actor)?;
    let nobody = BTreeSet::new();
    let found = Found::with(write, actor.workspace, kinds, &shape, &read, &nobody, held).await?;
    let done = fit(&mut read, &found, actor, problems).map_err(|_| Failure::Unavailable)?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    arrange(write, actor.workspace, &asked, &done).await?;
    Ok(done)
}
