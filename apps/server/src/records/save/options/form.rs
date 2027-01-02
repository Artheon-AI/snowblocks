//! The field form sends its ordered list once. Check the complete snapshot
//! before writing, so even two simultaneous reorders cannot lose a change.
use std::collections::{BTreeMap, BTreeSet};

use serde_json::json;

use super::super::{
    Actor,
    jobs::removal::{Moved, Removal},
};
use super::{add, between, go, new_id, options, put, told, used};
use crate::platform::{Failure, Write, id};
use crate::records::kind::Kinds;
use crate::records::options::{ChangedOption, List, OptionDid, OptionSays, Placed, Plain, granted};
use crate::records::own::{ChangeField, ChangedField, FieldOptionRow, MOST_OPTIONS, OwnType};

pub(in crate::records::save) async fn snapshot(
    write: &mut Write,
    workspace: uuid::Uuid,
    name: &str,
    input: &ChangeField,
    current: (&str, bool),
    matches: bool,
) -> Result<Vec<Placed>, Failure> {
    let all = options(write, workspace, name).await?;
    let offered = all.iter().filter(|row| !row.option.removed);
    let saw = input
        .saw
        .as_ref()
        .and_then(|saw| saw.options.as_deref())
        .ok_or(Failure::InvalidRequest)?;
    if !matches
        || offered.clone().count() != saw.len()
        || !offered
            .clone()
            .map(|one| &one.option)
            .zip(saw)
            .all(|(one, row)| {
                row.id.as_deref().and_then(id) == Some(one.id)
                    && row.name.as_ref() == Some(&one.name)
                    && row.colour.as_ref() == Some(&one.colour)
            })
    {
        let options: Vec<_> = offered.map(|o| &o.option).collect();
        return Err(Failure::FieldChanged {
            now: json!({"name":current.0,"ask":current.1,"options":options}),
        });
    }
    Ok(all)
}

pub(in crate::records::save) async fn save(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    field: &ChangedField,
    all: &[Placed],
    input: &ChangeField,
    operation: &(&str, Vec<u8>),
) -> Result<Moved, Failure> {
    let Some(rows) = input.edit.as_ref().and_then(|edit| edit.options.as_deref()) else {
        return Ok(Moved::default());
    };
    if !matches!(field.r#type, OwnType::Choice | OwnType::Several) {
        return Err(Failure::InvalidRequest);
    }
    let workspace = actor.workspace;
    let name = format!("{}.{}", field.kind, field.key);
    let list = Plain::own(&name);
    let offered = all.iter().filter(|row| !row.option.removed);
    let unchanged = same_order(all, rows);
    let mut renamed = BTreeSet::new();
    let mut existing = offered
        .map(|one| (one.option.id, one))
        .collect::<BTreeMap<_, _>>();
    let mut active = Vec::<Placed>::new();
    let mut changes = Vec::<ChangedOption>::new();
    let mut removed = Vec::new();
    let mut seen = BTreeSet::new();
    for row in rows {
        let (key, before) = match &row.id {
            None => (new_id().ok_or(Failure::Unavailable)?, None),
            Some(text) => {
                let key = id(text).ok_or(Failure::InvalidRequest)?;
                let before = if row.new {
                    None
                } else {
                    Some(existing.remove(&key).ok_or(Failure::OptionUnknown)?)
                };
                (key, before)
            }
        };
        if !seen.insert(key) {
            return Err(Failure::InvalidRequest);
        }
        if let Some(remove) = &row.remove {
            let old = before.ok_or(Failure::InvalidRequest)?;
            if old.option.removing {
                return Err(Failure::OptionUnknown);
            }
            removed.push((old, remove));
            continue;
        }
        if active.len() >= MOST_OPTIONS {
            return Err(Failure::OptionLimit { most: MOST_OPTIONS });
        }
        let prior = active.iter().map(|p| &p.option).collect::<Vec<_>>();
        let says = wish(row);
        let option = granted(&list, &prior, before.map(|v| &v.option), key, &says)?;
        // Old fields can already have duplicate names. A new or renamed
        // row must also be distinct from the unchanged rows that follow.
        let folded = snowblocks_actions::words::option_name(&option.name);
        if renamed.contains(&folded) {
            return Err(Failure::OptionNameTaken);
        }
        let different = before.is_none_or(|old| old.option.name != option.name);
        // Keep exact positions for a rename. On reordering use fresh
        // positions beyond the old ones, so undo finds every place free.
        let place = if let Some(before) = before.filter(|_| unchanged) {
            before.place.clone()
        } else {
            between(write, active.last().or_else(|| all.last()), None).await?
        };
        let after = Placed { option, place };
        if let Some(before) = before {
            let change = told(&list, OptionDid::Edited, before, &after, None);
            if !change.fields.is_empty() {
                put(write, workspace, &list, before, &after).await?;
                changes.push(change);
            }
        } else {
            add(write, workspace, &list, &after).await?;
            let mut absent = after.clone();
            absent.option.removed = true;
            changes.push(told(&list, OptionDid::Added, &absent, &after, None));
        }
        if different {
            renamed.insert(folded);
        }
        active.push(after);
    }
    if !existing.is_empty() {
        return Err(Failure::InvalidRequest);
    }
    let mut result = match remove(write, kinds, actor, &list, &active, removed).await? {
        None => Moved::default(),
        Some(removal) => {
            removal
                .execute(write, kinds, actor, &input.workspace, operation)
                .await?
        }
    };
    if result.job.is_some() {
        check_stopped(all, &active, rows)?;
    }
    changes.append(&mut result.changes);
    result.changes = changes;
    Ok(result)
}

async fn remove(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    list: &dyn List,
    active: &[Placed],
    removed: Vec<(&Placed, &crate::records::options::RemoveOption)>,
) -> Result<Option<Removal>, Failure> {
    if removed.is_empty() {
        return Ok(None);
    }
    let mut clear = BTreeSet::new();
    let workspace = actor.workspace;
    go(
        write,
        workspace,
        removed.iter().map(|(row, _)| row.option.id).collect(),
    )
    .await?;
    let mut transfers = BTreeMap::new();
    for (before, remove) in removed {
        let key = before.option.id;
        let to = match remove.to.as_deref() {
            Some("none") => {
                clear.insert(key);
                None
            }
            Some(text) => {
                Some(&super::offered(active, id(text).ok_or(Failure::InvalidRequest)?)?.option)
            }
            None => {
                let instead = active.first().map(|v| &v.option);
                if let Some(why) = used(write, kinds, workspace, list, key, instead).await? {
                    return Err(why);
                }
                None
            }
        };
        transfers.insert(key, to.map(|one| one.id));
    }
    Ok(Some(Removal::new(list.name(), transfers, clear)))
}

fn wish(row: &FieldOptionRow) -> OptionSays {
    OptionSays {
        name: row.name.clone(),
        colour: row.colour.clone(),
        place: None,
        numbers: BTreeMap::new(),
    }
}

fn same_order(all: &[Placed], rows: &[FieldOptionRow]) -> bool {
    all.iter()
        .filter(|row| !row.option.removed)
        .map(|one| one.option.id)
        .eq(rows
            .iter()
            .filter(|row| row.remove.is_none())
            .filter_map(|row| row.id.as_deref().and_then(id)))
        && !rows.iter().any(|row| row.id.is_none() || row.new)
}

fn check_stopped(
    all: &[Placed],
    active: &[Placed],
    rows: &[FieldOptionRow],
) -> Result<(), Failure> {
    // All these choices must be valid together if the user stops.
    if active.len() + rows.iter().filter(|row| row.remove.is_some()).count() > MOST_OPTIONS {
        return Err(Failure::OptionLimit { most: MOST_OPTIONS });
    }
    let kept = active.iter().map(|one| &one.option).collect::<Vec<_>>();
    if all.iter().any(|one| {
        rows.iter().any(|row| {
            row.remove.is_some() && row.id.as_deref().and_then(id) == Some(one.option.id)
        }) && crate::records::options::is_taken(&kept, &one.option.name)
    }) {
        return Err(Failure::OptionNameTaken);
    }

    Ok(())
}
