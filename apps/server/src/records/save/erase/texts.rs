//! The texts about somebody who is erased. A text is not theirs like an address is, so the record that
//! has it stays, and only what names them goes out of it.
use std::collections::HashMap;

use serde_json::Value;
use snowblocks_actions::document;
use uuid::Uuid;

use crate::platform::{Failure, Write};
use crate::records::field::{Description, Type};
use crate::records::kind::{Fields, KeptText, Kind};
use crate::records::traces::Traces;

/// The endings that stand before another one, as in `.tar.gz`. Whatever else stands there may be the
/// rest of a longer address, which is somebody else's.
const INNER: [&str; 20] = [
    "tar", "pdf", "csv", "tsv", "txt", "json", "xml", "html", "sql", "log", "eml", "ics", "vcf",
    "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt",
];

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

    fn without(&self, text: &str, who: &[Uuid], alone: bool, instead: &str) -> Option<String> {
        let traces = who.iter().filter_map(|id| self.all.get(id));
        traces.fold(None, |said, one| {
            let text = said.as_deref().unwrap_or(text);
            one.without(text, instead, alone).or(said)
        })
    }

    /// What is left of the name of an upload. Its endings can look like the end of an address, so the
    /// name is also read without them.
    fn without_in_name(&self, name: &str, who: &[Uuid], instead: &str) -> Option<String> {
        let mut clean = self.without(name, who, false, instead);
        let mut endings = 0;
        loop {
            let name = clean.as_deref().unwrap_or(name);
            let Some((at, _)) = name.rmatch_indices('.').nth(endings) else {
                return clean;
            };
            let (stem, rest) = name.split_at(at);
            let before_last = rest[1..].split('.').next().filter(|_| endings > 0);
            if before_last.is_some_and(|one| !INNER.contains(&one.to_lowercase().as_str())) {
                return clean;
            }
            if let Some(stem) = self.without(stem, who, false, instead) {
                clean = Some(stem + rest);
            }
            endings += 1;
        }
    }

    pub(super) fn clean(
        &self,
        of: &Description,
        text: &str,
        who: &[Uuid],
        upload: bool,
    ) -> Option<String> {
        let Type::Text { longest, .. } = of.is else {
            return None;
        };
        if of.document {
            return document::redact(text, longest, self.instead, |plain| {
                let mut ranges: Vec<_> = who
                    .iter()
                    .filter_map(|id| self.all.get(id))
                    .flat_map(|one| one.find(plain, false))
                    .collect();
                ranges.sort_by_key(|r| r.start);
                ranges.dedup_by(|next, last| {
                    if next.start >= last.end {
                        return false;
                    }
                    last.end = last.end.max(next.end);
                    true
                });
                ranges
            });
        }
        let without = |instead| {
            if upload {
                self.without_in_name(text, who, instead)
            } else {
                self.without(text, who, false, instead)
            }
        };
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
            let Some(without) = self.clean(of, text, who, upload) else {
                continue;
            };
            *text = without;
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
            let who = about.get(&one.record)?;
            let text = if let Some(of) = one.field {
                self.clean(of, &one.text, who, false)?
            } else {
                self.without(&one.text, who, true, self.instead)?
            };
            Some(KeptText { text, ..one })
        });
        let texts: Vec<_> = texts.collect();
        if !texts.is_empty() {
            kind.rewrite(write.db(), workspace, &texts).await?;
        }
        Ok(())
    }
}
