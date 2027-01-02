//! A choice may name an option to add with the value. Resolve those names
//! under the exclusive lock, before the ordinary value checks and writes.
use std::collections::{BTreeMap, HashMap};

use serde::Deserialize;
use serde_json::{Map, Value};
use snowblocks_actions::words::option_name;

use super::super::{Actor, SaveRecord, Shape};
use super::{add, list_of, new_id, options, told, wanted};
use crate::platform::{Failure, Write};
use crate::records::field::{Description, Type, find as described};
use crate::records::kind::{Kinds, find};
use crate::records::options::{ChangedOption, List, OptionDid, OptionSays, Placed, Plain};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewChoice {
    new: String,
    colour: Option<String>,
}

pub(in crate::records::save) fn pending(value: &Value) -> bool {
    match value {
        Value::Array(values) => values.iter().any(pending),
        Value::Object(parts) => {
            parts.contains_key("new") || parts.values().any(|part| part.get("new").is_some())
        }
        _ => false,
    }
}

fn requested(records: &[SaveRecord]) -> bool {
    records.iter().any(|one| {
        one.add.iter().flat_map(Map::values).any(pending)
            || one
                .edit
                .iter()
                .flatten()
                .filter_map(|edit| edit.want.as_ref())
                .any(pending)
    })
}

fn collect<'a>(
    all: &[Description],
    key: &str,
    value: &'a mut Value,
    values: &mut Vec<(String, &'a mut Value)>,
) {
    let Some(of) = described(all, key).filter(|of| of.made.is_none()) else {
        return;
    };
    let entries = match value {
        Value::Array(v) => v.as_mut_slice(),
        _ => std::slice::from_mut(value),
    };
    for entry in entries {
        if let Type::Choice { list, .. } = &of.is
            && entry.get("new").is_some()
        {
            values.push((list.to_string(), entry));
        } else if let Some(parts) = entry.as_object_mut() {
            for (key, value) in parts {
                if value.get("new").is_none() {
                    continue;
                }
                if let Some(part) = of.parts().iter().find(|p| p.key() == key)
                    && let Type::Choice { list, .. } = &part.is.is
                {
                    values.push((list.to_string(), value));
                }
            }
        }
    }
}

async fn records(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    shape: &Shape,
    data: &mut [SaveRecord],
) -> Result<Vec<ChangedOption>, Failure> {
    let mut values = Vec::new();
    for record in data {
        let kind = find(kinds, &record.kind).ok_or(Failure::InvalidRequest)?;
        let all = shape.of(kind);
        for (key, value) in record.add.iter_mut().flatten() {
            collect(all, key, value, &mut values);
        }
        for edit in record.edit.iter_mut().flatten() {
            if let Some(value) = &mut edit.want {
                collect(all, &edit.field, value, &mut values);
            }
        }
    }
    resolve(write, kinds, actor, values).await
}

pub(in crate::records::save) async fn set(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    all: &[Description],
    set: &mut Map<String, Value>,
) -> Result<Vec<ChangedOption>, Failure> {
    let mut values = Vec::new();
    for (key, value) in set {
        collect(all, key, value, &mut values);
    }
    resolve(write, kinds, actor, values).await
}

async fn resolve(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    values: Vec<(String, &mut Value)>,
) -> Result<Vec<ChangedOption>, Failure> {
    let mut changed = Vec::new();
    let mut lists = HashMap::<String, Vec<Placed>>::new();
    for (name, value) in values {
        let plain = Plain {
            name: &name,
            least: 0,
            keep: None,
        };
        let list: &dyn List = match list_of(kinds, &name) {
            Some(list) if actor.manages => list,
            Some(_) => return Err(Failure::Forbidden),
            None if name.contains(".own.") => &plain,
            None => return Err(Failure::InvalidRequest),
        };
        let request: NewChoice =
            serde_json::from_value(value.take()).map_err(|_| Failure::InvalidRequest)?;
        let all = match lists.entry(name.clone()) {
            std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::hash_map::Entry::Vacant(e) => {
                e.insert(options(write, actor.workspace, &name).await?)
            }
        };
        let key = option_name(&request.new);
        let mut same = all
            .iter()
            .filter(|o| !o.option.removed && option_name(&o.option.name) == key);
        let id = if let Some(one) = same.next() {
            if same.next().is_some() {
                return Err(Failure::OptionNameTaken);
            }
            one.option.id
        } else {
            let id = new_id().ok_or(Failure::Unavailable)?;
            let wish = OptionSays {
                name: Some(request.new),
                colour: request.colour,
                place: None,
                numbers: BTreeMap::new(),
            };
            let after = wanted(write, list, all, None, id, &wish).await?;
            add(write, actor.workspace, list, &after).await?;
            let mut absent = after.clone();
            absent.option.removed = true;
            changed.push(told(list, OptionDid::Added, &absent, &after, None));
            *all = options(write, actor.workspace, &name).await?;
            id
        };
        *value = Value::from(id.to_string());
    }
    Ok(changed)
}

pub(in crate::records::save) async fn prepare(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    asked: &[super::super::Asked<'_>],
    data: &[SaveRecord],
) -> Result<(Shape, Option<Vec<SaveRecord>>, Option<Value>), Failure> {
    if !requested(data) {
        let sets = super::Sets::of(kinds, asked);
        super::hold(write, actor.workspace, &sets).await?;
        return Ok((
            Shape::read(write.db(), kinds, actor.workspace).await?,
            None,
            None,
        ));
    }
    super::alone(write, actor.workspace).await?;
    let mut shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let mut resolved = data.to_vec();
    let added = records(write, kinds, actor, &shape, &mut resolved).await?;
    let changes = if added.is_empty() {
        None
    } else {
        shape = Shape::read(write.db(), kinds, actor.workspace).await?;
        Some(super::remembered(&added)?)
    };
    Ok((shape, Some(resolved), changes))
}
