//! What a link to another record is. Its field says whether a record has one of it or several, and
//! the link says where it leads, what it says about both ends, and whether several have an order.
//!
//! Its value is an object with the `id` of the other record, and beside it each part that says
//! something, such as `role`. Those in an order have a `place` as well. If the field can lead to
//! several kinds, each value also names its `kind`. IDs are unique across kinds in a workspace, so
//! the ID alone still finds the value in an edit, the history and a filter.
use std::borrow::Cow;

use serde_json::{Map, Value};

use super::value::id_in;
use super::{Description, Read, Type};
use crate::records::kind::{Field, Fields, Invalid};

const ID: &str = "id";
const KIND: &str = "kind";
const PLACE: &str = "place";

#[derive(Clone, Debug)]
pub(crate) struct Link {
    /// A derived link sorted by the day of its target. Only its presence can be filtered.
    pub(crate) by_day: bool,
    first: &'static str,
    others: &'static [&'static str],
    /// What it says about both ends. A list sorts and filters by each like by a field.
    pub(crate) parts: Cow<'static, [Part]>,
    /// Whether several stay in the order in which they were added.
    pub(crate) ordered: bool,
    /// The word under which somebody names one that nobody has yet, such as `new_company`. Without
    /// it the other record has to be there.
    pub(crate) adds: Option<&'static str>,
}

/// One thing that a link says about both ends, such as the job title of a contact at a company.
#[derive(Clone, Debug)]
pub(crate) struct Part {
    /// A line of text or a choice. Its key is that of the field and its own, such as
    /// `people.role`. A field with one link finds it there in `Loaded::columns` as well.
    pub(crate) is: Description,
    /// What a page offers while it is empty, such as `Add a job title`.
    pub(crate) add: &'static str,
    /// How it reads with the name of the other record, such as `{part} at {record}`.
    pub(crate) reads: &'static str,
}

impl Part {
    /// What a link calls it, such as `role`.
    pub(in crate::records) fn key(&self) -> &str {
        let key = &*self.is.key;
        key.rsplit_once('.').map_or(key, |(_, own)| own)
    }
}

impl Link {
    pub(crate) const fn to(kind: &'static str, parts: &'static [Part]) -> Self {
        Self::to_any(kind, &[], parts)
    }

    pub(crate) const fn to_any(
        first: &'static str,
        others: &'static [&'static str],
        parts: &'static [Part],
    ) -> Self {
        Self {
            first,
            others,
            parts: Cow::Borrowed(parts),
            ordered: false,
            by_day: false,
            adds: None,
        }
    }

    pub(in crate::records) fn kinds(&self) -> impl Iterator<Item = &'static str> {
        std::iter::once(self.first).chain(self.others.iter().copied())
    }

    /// The only possible kind, if the value need not say it.
    pub(in crate::records) fn only(&self) -> Option<&'static str> {
        self.others.is_empty().then_some(self.first)
    }

    /// Always take the kind from the description, even when the value chooses it.
    pub(in crate::records) fn target(&self, value: &Value) -> Option<&'static str> {
        self.only().or_else(|| {
            let named = value[KIND].as_str()?;
            self.kinds().find(|&kind| kind == named)
        })
    }

    /// Whoever writes a name under this word adds the other record in the same save.
    pub(crate) const fn adds(mut self, word: &'static str) -> Self {
        self.adds = Some(word);
        self
    }

    pub(crate) const fn by_day(mut self) -> Self {
        self.by_day = true;
        self
    }

    /// They stay in the order in which they were added.
    pub(crate) const fn in_order(mut self) -> Self {
        self.ordered = true;
        self
    }

    /// A link is found by where it leads. The ID can stand alone for a single kind.
    pub(super) fn read(&self, value: &Value) -> Result<Option<Read>, Invalid> {
        let said = match value {
            Value::Null => return Ok(None),
            Value::String(_) => None,
            Value::Object(said) => Some(said),
            _ => return Err(Invalid),
        };
        let to = id_in(value).ok_or(Invalid)?.to_string();
        let mut link = Map::from_iter([(ID.to_owned(), to.clone().into())]);
        if self.only().is_none() {
            link.insert(KIND.to_owned(), self.target(value).ok_or(Invalid)?.into());
        }
        for (key, value) in said.into_iter().flatten() {
            if key == ID || (key == KIND && self.only().is_none()) {
                continue;
            }
            let read = if self.ordered && key == PLACE {
                Type::Count.read(&[], value)?
            } else {
                let part = self.parts.iter().find(|part| part.key() == key);
                part.ok_or(Invalid)?.is.is.read(&[], value)?
            };
            if let Some(one) = read {
                link.insert(key.clone(), one.value);
            }
        }
        Ok(Some(Read {
            key: to,
            value: link.into(),
        }))
    }

    /// Say where this link stands if nobody did: where it is among `there`, or behind all of them.
    pub(in crate::records) fn put(&self, field: &Field, link: &mut Value, there: &Fields) {
        if !self.ordered || !link[PLACE].is_null() {
            return;
        }
        let place = there.get(field).map_or_else(
            || {
                let others = there.iter().filter(|(other, _)| other.name == field.name);
                others.map(|(_, link)| place(link)).max().unwrap_or(0) + 1
            },
            place,
        );
        link[PLACE] = place.into();
    }

    /// Several links of one record, in the order in which people read them.
    pub(in crate::records) fn sort(&self, links: &mut [Value]) {
        if self.ordered {
            links.sort_by_key(place);
        }
    }

    /// For a field with one link, write the ID in the field's column or the selected kind's
    /// column. The other kinds are absent, so `jsonb_to_recordset` leaves their columns null.
    pub(in crate::records) fn columns(
        &self,
        field: &Field,
        link: &Value,
    ) -> impl Iterator<Item = (String, Value)> {
        let parts = self.parts.iter();
        let parts = parts.map(|part| (part.is.key.to_string(), link[part.key()].clone()));
        let column = match self.target(link) {
            Some(kind) if self.only().is_none() => format!("{}.{kind}", field.name),
            _ => field.name.to_string(),
        };
        std::iter::once((column, link[ID].clone())).chain(parts)
    }
}

fn place(link: &Value) -> u64 {
    link[PLACE].as_u64().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde_json::json;
    use uuid::Uuid;

    use super::*;
    use crate::records::field::Choice;

    const HERE: &str = "00000000-0000-4000-8000-000000000001";
    const THERE: &str = "00000000-0000-4000-8000-000000000002";
    const PARTS: &[Part] = &[Part {
        is: Description::new("people.role", "Role", Type::line(10)),
        add: "Add a role",
        reads: "{record}, {part}",
    }];

    fn read(link: &Link, value: &Value) -> Result<Value, Invalid> {
        link.read(value).map(|read| read.unwrap().value)
    }

    #[test]
    fn a_link_is_found_by_where_it_leads() {
        let link = Link::to("person", PARTS);
        let whole = link.read(&json!({ "id": HERE, "role": " Adviser " }));
        let value = json!({ "id": HERE, "role": "Adviser" });
        let key = HERE.to_owned();
        assert_eq!(whole, Ok(Some(Read { key, value })));
        for same in [HERE.into(), json!({ "id": HERE, "role": null })] {
            assert_eq!(read(&link, &same), Ok(json!({ "id": HERE })));
        }
        for wrong in [
            json!({ "role": "Adviser" }),
            json!({ "id": HERE, "title": "Adviser" }),
            json!({ "id": HERE, "role": "Much too long" }),
            json!({ "id": HERE, "place": 1 }),
            json!("Berg"),
        ] {
            assert_eq!(read(&link, &wrong), Err(Invalid), "{wrong}");
        }
        let plain = Link::to("person", &[]);
        assert_eq!(read(&plain, &HERE.into()), Ok(json!({ "id": HERE })));
        let role = json!({ "id": HERE, "role": "Adviser" });
        assert_eq!(read(&plain, &role), Err(Invalid));
    }

    #[test]
    fn one_link_uses_the_column_of_its_kind() {
        let link = Link::to_any("person", &["place"], PARTS);
        let field = Field::once("people");
        let value = json!({ "kind": "place", "id": HERE, "role": "Host" });
        let columns: Map<_, _> = link.columns(&field, &value).collect();
        assert_eq!(
            Value::Object(columns),
            json!({ "people.place": HERE, "people.role": "Host" })
        );
    }

    #[test]
    fn the_main_link_keeps_its_kind_without_its_parts() {
        let link = Link::to_any("person", &["place"], PARTS);
        let fields = [Description::new("people", "People", Type::Link(link)).several(3)];
        let main = Type::MainOf("people");
        let value = json!({ "kind": "place", "id": HERE, "role": "Host" });
        let read = main.read(&fields, &value).unwrap().unwrap();
        assert_eq!(read.value, json!({ "kind": "place", "id": HERE }));
        assert_eq!(main.read(&fields, &read.value).unwrap(), Some(read));
    }

    #[test]
    fn what_a_link_says_can_be_an_option() {
        let options = vec![Choice {
            id: Uuid::from_u128(7),
            name: "Host".to_owned(),
            colour: "blue".to_owned(),
            means: None,
            removed: false,
            removing: false,
            successor: None,
            numbers: BTreeMap::new(),
        }];
        let list = "role".into();
        let link = Link {
            parts: vec![Part {
                is: Description::new("people.role", "Role", Type::Choice { list, options }),
                ..PARTS[0].clone()
            }]
            .into(),
            ..Link::to("person", &[])
        };
        let host = json!({ "id": HERE, "role": Uuid::from_u128(7) });
        assert_eq!(read(&link, &host), Ok(host));
        for wrong in [json!("Host"), json!(HERE)] {
            let wrong = json!({ "id": HERE, "role": wrong });
            assert_eq!(read(&link, &wrong), Err(Invalid), "{wrong}");
        }
    }

    #[test]
    fn a_new_link_stands_behind_the_others() {
        let link = Link::to("person", PARTS).in_order();
        let field = |key: &str| Field {
            name: "people".into(),
            key: key.to_owned(),
        };
        let mut there = Fields::from([(field(THERE), json!({ "id": THERE, "place": 4 }))]);
        let mut put = |to: &str, value: Value| {
            let mut value = read(&link, &value).unwrap();
            link.put(&field(to), &mut value, &there);
            there.insert(field(to), value.clone());
            value["place"].clone()
        };
        assert_eq!(put(HERE, json!(HERE)), 5);
        // Another role does not move it, and somebody can say another place.
        assert_eq!(put(THERE, json!({ "id": THERE, "role": "Host" })), 4);
        assert_eq!(put(THERE, json!({ "id": THERE, "place": 9 })), 9);
        let mut all: Vec<_> = there.into_values().rev().collect();
        link.sort(&mut all);
        let ids: Vec<_> = all.iter().map(|one| &one["id"]).collect();
        assert_eq!(ids, [HERE, THERE]);
    }
}
