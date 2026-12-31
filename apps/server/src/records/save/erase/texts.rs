//! The texts about somebody who is erased. A text is not theirs like an address is, so the record that
//! has it stays, and only what names them goes out of it.
use std::collections::HashMap;

use serde_json::Value;
use uuid::Uuid;

use crate::platform::{Failure, Write};
use crate::records::field::{Description, Type};
use crate::records::kind::{Fields, KeptText, Kind};
use crate::records::traces::Traces;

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

    fn without(&self, text: &str, who: &[Uuid], alone: bool) -> Option<String> {
        let traces = who.iter().filter_map(|id| self.all.get(id));
        traces.fold(None, |said, one| {
            let text = said.as_deref().unwrap_or(text);
            one.without(text, self.instead, alone).or(said)
        })
    }

    /// Take them out of what a record says that was about `who`. Gives the fields that say something
    /// else now.
    pub(super) fn leave(
        &self,
        described: &[Description],
        fields: &mut Fields,
        who: &[Uuid],
    ) -> Vec<String> {
        let mut changed = Vec::new();
        for of in described.iter().filter(|of| of.is_typed()) {
            let field = of.field(String::new());
            let Some(Value::String(text)) = fields.get_mut(&field) else {
                continue;
            };
            let Some(without) = self.without(text, who, false) else {
                continue;
            };
            let longest = match of.is {
                Type::Text { longest, .. } => longest,
                _ => usize::MAX,
            };
            *text = without.chars().take(longest).collect();
            changed.push(field.name.into_owned());
        }
        changed
    }

    /// The same for what the kind keeps beside the fields. Nobody can correct that, so a first or a
    /// last name alone goes out of it as well.
    pub(super) async fn leave_texts(
        &self,
        write: &mut Write,
        workspace: Uuid,
        kind: &'static dyn Kind,
        about: &About,
    ) -> Result<(), Failure> {
        let these: Vec<_> = about.keys().copied().collect();
        let kept = kind.texts(write.db(), workspace, &these).await?;
        let texts = kept.into_iter().filter_map(|one| {
            let text = self.without(&one.text, about.get(&one.record)?, true)?;
            Some(KeptText { text, ..one })
        });
        let texts: Vec<_> = texts.collect();
        if !texts.is_empty() {
            kind.rewrite(write.db(), workspace, &texts).await?;
        }
        Ok(())
    }
}
