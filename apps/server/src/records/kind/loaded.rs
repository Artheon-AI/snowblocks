//! Between the columns of a kind and the fields of a record.
use super::{Field, Fields, OWN};
use crate::records::field::{Description, Type, find as described};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::mem;
use uuid::Uuid;

/// A record as it is saved.
#[derive(Clone, Debug)]
pub(crate) struct Loaded {
    pub(crate) id: Uuid,
    /// How often it was saved, from 1.
    pub(crate) version: i64,
    /// When it went to the trash. None for one that is not there.
    pub(crate) trashed_at: Option<String>,
    pub(crate) fields: Fields,
}

/// A record as the function of its kind in the migration gives it. Several values of one field are
/// a list of keys with their values, and a main one is the key of its value. What is empty is null.
#[derive(Debug, Deserialize)]
pub(crate) struct Row {
    id: Uuid,
    version: i64,
    trashed_at: Option<String>,
    fields: Map<String, Value>,
    /// What the fields of a team say, by their key without `OWN`.
    own: Map<String, Value>,
}

/// A value without all that is empty in it.
fn bare(mut value: Value) -> Value {
    match &mut value {
        Value::Object(all) => {
            let full = mem::take(all).into_iter().filter(|(_, one)| !one.is_null());
            *all = full.map(|(key, one)| (key, bare(one))).collect();
        }
        Value::Array(all) => all.iter_mut().for_each(|one| *one = bare(one.take())),
        _ => {}
    }
    value
}

impl Row {
    pub(in crate::records) const fn id(&self) -> Uuid {
        self.id
    }

    /// `fields` are those of its kind.
    pub(crate) fn loaded(self, fields: &[Description]) -> Loaded {
        let (mut all, mut mains) = (Fields::new(), Vec::new());
        // A kind loads records before it knows the workspace's fields. Several choices are
        // stored as their distinct IDs in key order. Preserve any other JSON verbatim, including
        // arrays that are not in this form and nulls inside objects.
        for (key, value) in self.own {
            let name = format!("{OWN}{key}");
            if let Value::Array(values) = &value
                && !values.is_empty()
                && values
                    .iter()
                    .all(|one| one.as_str().is_some_and(|id| !id.is_empty()))
                && values
                    .windows(2)
                    .all(|pair| pair[0].as_str() < pair[1].as_str())
            {
                for one in values {
                    let key = one.as_str().unwrap_or_default().to_owned();
                    all.insert(
                        Field {
                            name: name.clone().into(),
                            key,
                        },
                        one.clone(),
                    );
                }
            } else {
                all.insert(
                    Field {
                        name: name.into(),
                        key: String::new(),
                    },
                    value,
                );
            }
        }
        for (name, value) in self
            .fields
            .into_iter()
            .filter(|(_, value)| !value.is_null())
        {
            let value = bare(value);
            let of = described(fields, &name).map(|one| &one.is);
            match (of, value) {
                (Some(Type::MainOf(of)), key) => mains.push((name, *of, key)),
                (_, Value::Array(several)) => {
                    all.extend(several.into_iter().filter_map(|mut one| {
                        let key = one[0].as_str()?.to_owned();
                        let name = name.clone().into();
                        Some((Field { name, key }, one[1].take()))
                    }));
                }
                (_, value) => {
                    let (name, key) = (name.into(), String::new());
                    all.insert(Field { name, key }, value);
                }
            }
        }
        for (name, of, key) in mains {
            let key = key.as_str().unwrap_or_default().to_owned();
            let place = Field {
                name: of.into(),
                key,
            };
            let main = all.get(&place).zip(described(fields, of));
            if let Some(value) = main.map(|(value, of)| of.is.called(value)) {
                let (name, key) = (name.into(), String::new());
                all.insert(Field { name, key }, value);
            }
        }
        Loaded {
            id: self.id,
            version: self.version,
            trashed_at: self.trashed_at,
            fields: all,
        }
    }
}

impl Loaded {
    /// The columns of its table, for `jsonb_to_recordset`. What it has several of is not in it, and
    /// what the fields of a team say is together in `own`. `search` is what a search looks in. A
    /// link is the ID of the other record, and each of its parts has a column with its whole key.
    pub(crate) fn columns(&self, fields: &[Description]) -> Value {
        let (mut row, mut own) = (Map::new(), Map::new());
        row.insert("id".to_owned(), self.id.to_string().into());
        row.insert("version".to_owned(), self.version.into());
        row.insert("trashed_at".to_owned(), self.trashed_at.clone().into());
        for (field, value) in &self.fields {
            if let Some(key) = field.name.strip_prefix(OWN) {
                if field.repeats() {
                    let list = own.entry(key).or_insert_with(|| Value::Array(Vec::new()));
                    if let Value::Array(values) = list {
                        values.push(value.clone());
                    }
                } else {
                    own.insert(key.to_owned(), value.clone());
                }
                continue;
            }
            if field.repeats() {
                continue;
            }
            let of = described(fields, &field.name);
            if let Some(link) = of.and_then(Description::link) {
                row.extend(link.columns(field, value));
                continue;
            }
            let main = of.and_then(|of| of.key_of_main(fields, value));
            row.insert(
                field.name.to_string(),
                main.map_or_else(|| value.clone(), Into::into),
            );
        }
        row.insert("own".to_owned(), own.into());
        let sought = self.fields.iter().filter_map(|(field, value)| {
            described(fields, &field.name).and_then(|of| of.sought(field, value))
        });
        let search = sought.collect::<Vec<_>>().join(" ");
        row.insert("search".to_owned(), search.into());
        row.into()
    }
}

#[test]
fn a_save_keeps_every_own_value_it_does_not_know() {
    use serde_json::json;

    let own = json!({
        "size": 0, "tiers": [["a", "a"], ["b", "b"]],
        "other": ["one", "two"], "details": {"missing": null}, "empty": [], "nothing": null
    });
    let row: Row = serde_json::from_value(json!({
        "id": Uuid::nil(), "version": 1, "fields": {}, "own": own
    }))
    .unwrap();
    assert_eq!(row.loaded(&[]).columns(&[])["own"], own);
}
