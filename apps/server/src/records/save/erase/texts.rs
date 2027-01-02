//! The texts about somebody who is erased. A text is not theirs like an address is, so the record that
//! has it stays, and only what names them goes out of it.
use std::collections::HashMap;

use serde_json::Value;
use snowblocks_actions::document;
use uuid::Uuid;

use crate::records::field::{Description, Type};
use crate::records::kind::{Fields, KeptText};
use crate::records::traces::{Traces, combine, replace};

/// Whoever is erased, by their ID, and what a text says in their place.
#[derive(Default)]
pub(super) struct People {
    pub(super) all: HashMap<Uuid, Traces>,
    pub(super) instead: &'static str,
}

/// The records of one kind that are or were about them, each with them.
pub(super) type About = HashMap<Uuid, Vec<Uuid>>;

impl People {
    pub(super) fn ids(&self) -> Vec<Uuid> {
        self.all.keys().copied().collect()
    }

    fn ending(&self, text: &str, who: &[Uuid]) -> Option<String> {
        let traces = who.iter().filter_map(|id| self.all.get(id));
        traces.fold(None, |said, one| {
            let text = said.as_deref().unwrap_or(text);
            one.without(text, self.instead, true).or(said)
        })
    }

    pub(super) fn clean(
        &self,
        of: &Description,
        text: &str,
        who: &[Uuid],
        upload: bool,
        earlier: bool,
    ) -> Option<String> {
        let Type::Text { longest, .. } = of.is else {
            return None;
        };
        let people: Vec<_> = who.iter().filter_map(|id| self.all.get(id)).collect();
        let find = |plain: &str| {
            let mut places = if upload {
                Traces::in_name(plain, &people).sure
            } else {
                people
                    .iter()
                    .flat_map(|one| one.find(plain, false))
                    .collect()
            };
            if earlier {
                places.extend(people.iter().flat_map(|one| one.earlier(plain)));
            }
            combine(&mut places);
            places
        };
        if of.document {
            return document::redact(text, longest, self.instead, find);
        }
        let places = find(text);
        let without = |instead| replace(text, &places, instead);
        let clean = without(self.instead)?;
        if clean.chars().count() <= longest {
            return Some(clean);
        }
        // Nothing that somebody else wrote goes to make room.
        without(document::SHORT)
    }

    /// Take them out of what a record says that was about `who`. Gives the fields that say something
    /// else now.
    pub(super) fn leave(
        &self,
        described: &[Description],
        fields: &mut Fields,
        who: &[Uuid],
        upload: bool,
    ) -> Vec<String> {
        let mut changed = Vec::new();
        for of in described.iter().filter(|of| of.is_typed()) {
            let field = of.field(String::new());
            let Some(Value::String(text)) = fields.get_mut(&field) else {
                continue;
            };
            let Some(without) = self.clean(of, text, who, upload, false) else {
                continue;
            };
            *text = without;
            changed.push(field.name.into_owned());
        }
        changed
    }

    /// Keep a comparison copy in step with the field it still matches.
    /// Nobody can correct an earlier ending, so there capitals do not matter.
    pub(super) fn clean_kept(&self, one: &KeptText, about: &About) -> Option<KeptText> {
        let who = about.get(&one.record)?;
        let text = if let Some((of, matched)) = one.field {
            self.clean(of, &one.text, who, false, !matched)?
        } else {
            self.ending(&one.text, who)?
        };
        Some(KeptText { text, ..*one })
    }
}
