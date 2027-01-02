//! A change of options moves their records in the same save.
use std::collections::{BTreeMap, BTreeSet};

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
use crate::records::field::{Choice, Type, find as described, id_in};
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
        let ids = if kind.lists().iter().any(|one| one.name() == list) {
            kind.having(write.db(), workspace, list, option).await?
        } else if let Some(key) = list
            .strip_prefix(kind.name())
            .and_then(|s| s.strip_prefix(".own."))
            && let Some(own) = kind.own_fields()
        {
            (own.having)(write.db(), workspace, key, option).await?
        } else {
            continue;
        };
        if !ids.is_empty() {
            all.push((*kind, ids));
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
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
    ahead: &mut Ahead,
) -> Result<Vec<Back>, Failure> {
    let mut all = Vec::new();
    let shape = Shape::read(write.db(), kinds, workspace).await?;
    for (kind, ids) in affected(write, kinds, workspace, list, transfers).await? {
        let records = ahead.now(write, workspace, kind, &ids).await?;
        all.extend(records.filter_map(|one| moved(&shape, kind, one, list, transfers)));
    }
    Ok(all)
}

/// Several choices are separate edits, so a record that already has the
/// destination keeps it even after undo. A link keeps its other parts.
pub(super) fn moved(
    shape: &Shape,
    kind: &'static dyn Kind,
    record: &Loaded,
    list: &str,
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
) -> Option<Back> {
    let choice = |is: &Type| matches!(is,Type::Choice{list:own,..} if own==list);
    let destination = |value: &Value| {
        transfers
            .get(&id_in(value)?)
            .map(|id| id.map(|id| Value::from(id.to_string())))
    };
    let mut edits = Vec::new();
    let mut added = BTreeSet::new();
    for (field, value) in &record.fields {
        let Some(of) = described(shape.of(kind), &field.name).filter(|of| of.made.is_none()) else {
            continue;
        };
        let edit = |saw, want| EditField {
            field: field.name.to_string(),
            saw,
            want,
        };
        if choice(&of.is) {
            let Some(to) = destination(value) else {
                continue;
            };
            if of.most.is_some() {
                edits.push(edit(Some(value.clone()), None));
                if let Some(to) = to
                    && added.insert(id_in(&to)?)
                    && !record
                        .fields
                        .iter()
                        .any(|(key, v)| key.name == field.name && *v == to)
                {
                    edits.push(edit(None, Some(to)));
                }
            } else {
                edits.push(edit(Some(value.clone()), to));
            }
        } else if let Some(link) = of.link() {
            let mut next = value.clone();
            for part in link.parts.iter().filter(|part| choice(&part.is.is)) {
                if let Some(to) = destination(&value[part.key()]) {
                    if let Some(to) = to {
                        next[part.key()] = to;
                    } else {
                        next.as_object_mut()?.remove(part.key());
                    }
                }
            }
            if &next != value {
                edits.push(edit(Some(value.clone()), Some(next)));
            }
        }
    }
    (!edits.is_empty()).then_some(Back {
        kind,
        id: record.id,
        edits,
        moves: None,
    })
}

/// Collect once per kind, even when several choices on one record go.
async fn affected(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
) -> Result<Vec<(&'static dyn Kind, Vec<Uuid>)>, Failure> {
    let mut union = BTreeMap::<_, BTreeSet<_>>::new();
    for id in transfers.keys() {
        for (kind, ids) in having(write, kinds, workspace, list, *id).await? {
            union.entry(kind.name()).or_default().extend(ids);
        }
    }
    let those: Vec<_> = kinds
        .iter()
        .filter_map(|kind| {
            Some((
                *kind,
                union.remove(kind.name())?.into_iter().collect::<Vec<_>>(),
            ))
        })
        .collect();
    let count = those.iter().map(|(_, ids)| ids.len()).sum::<usize>();
    if count > super::super::MOST {
        return Err(Failure::OptionMany { records: count });
    }
    Ok(those)
}

pub(super) async fn replace(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    list: &str,
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
    ahead: Ahead,
) -> Result<Vec<Done>, Failure> {
    let those = affected(write, kinds, actor.workspace, list, transfers).await?;
    move_part(write, kinds, actor, list, transfers, ahead, &those).await
}

/// Move a bounded set under the option lock. Recheck each record after
/// taking its lock, since somebody could have changed it meanwhile.
pub(in crate::records::save) async fn move_part(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    list: &str,
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
    ahead: Ahead,
    those: &super::super::ahead::OfKinds,
) -> Result<Vec<Done>, Failure> {
    let held = ahead.hold(write, actor.workspace, those).await?;
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let mut moves = Vec::new();
    for (kind, ids) in those {
        let records = ids.iter().filter_map(|id| held.get(id));
        moves.extend(records.filter_map(|one| moved(&shape, *kind, one, list, transfers)));
    }
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    let asked: Vec<_> = moves
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Nothing, true))
        .collect();
    let (mut read, problems) = read(&asked, kinds, &shape, actor)?;
    let nobody = BTreeSet::new();
    let found = Found::with(write, actor.workspace, kinds, &shape, &read, &nobody, held).await?;
    let done = fit(&mut read, &found, actor, problems).map_err(|_| Failure::Unavailable)?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    arrange(write, actor.workspace, &asked, &done).await?;
    Ok(done)
}
