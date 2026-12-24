//! One person's order and folders of the blocks in a workspace, and what they can change there.
//! The web client has the same rules in `apps/web/src/sync/layout.ts`.
use serde_json::{Map, Value, json};

/// A block by its ID, or a folder with the IDs of its blocks.
#[derive(Clone, Debug, PartialEq)]
enum Entry {
    Block(String),
    Folder {
        /// Everything about it but its blocks.
        about: Map<String, Value>,
        blocks: Vec<String>,
    },
}

/// Where things go. A place beside a block that is in a folder is in that folder.
pub(crate) enum To<'a> {
    First,
    Last,
    Before(&'a str),
    After(&'a str),
    /// To the end of a folder.
    Into(&'a str),
    /// Into a new folder with this ID and name, where the first of them is.
    New(&'a str, &'a str),
}

#[derive(Debug, PartialEq)]
pub(crate) struct Rail(Vec<Entry>);

impl Entry {
    fn id(&self) -> &str {
        match self {
            Self::Block(id) => id,
            Self::Folder { about, .. } => about["folder_id"].as_str().unwrap_or_default(),
        }
    }
}

impl Rail {
    /// Every block in the order it was added, without folders.
    pub(crate) fn unarranged(answer: &Value) -> Self {
        Self::of(&json!({ "blocks": answer["blocks"] }))
    }

    /// From an answer to `listBlocks`. Every block is there once: where the person put it, or
    /// else at the end in the order they were added.
    pub(crate) fn of(answer: &Value) -> Self {
        let mut left: Vec<_> = items(&answer["blocks"])
            .filter_map(|block| block["block_id"].as_str())
            .collect();
        let mut take = |id: &Value| {
            let at = left.iter().position(|one| *id == **one)?;
            Some(left.remove(at).to_owned())
        };
        let mut entries: Vec<_> = items(&answer["layout"]["entries"])
            .filter_map(|entry| {
                if !entry["block"].is_null() {
                    return take(&entry["block"]).map(Entry::Block);
                }
                let mut about = entry["folder"].as_object()?.clone();
                let blocks = about.remove("blocks")?;
                let blocks = items(&blocks).filter_map(&mut take).collect();
                Some(Entry::Folder { about, blocks })
            })
            .collect();
        entries.extend(left.into_iter().map(|id| Entry::Block(id.to_owned())));
        Self(entries).without_empty()
    }

    /// Every folder, as the instance describes it.
    pub(crate) fn folders(&self) -> Vec<Value> {
        let folder = |entry: &Entry| match entry {
            Entry::Folder { about, .. } => Some(about.clone().into()),
            Entry::Block(_) => None,
        };
        self.0.iter().filter_map(folder).collect()
    }

    /// The blocks in this order, each with its folder or null.
    pub(crate) fn blocks(&self, known: &Value) -> Vec<Value> {
        let one = |id: &String, folder: Value| {
            let mut block = items(&known["blocks"])
                .find(|block| block["block_id"] == **id)?
                .clone();
            block["folder"] = folder;
            Some(block)
        };
        let all = self.0.iter().flat_map(|entry| match entry {
            Entry::Block(id) => vec![one(id, Value::Null)],
            Entry::Folder { about, blocks } => {
                let folder = json!({ "folder_id": about["folder_id"], "name": about["name"] });
                blocks.iter().map(|id| one(id, folder.clone())).collect()
            }
        });
        all.flatten().collect()
    }

    /// Put these somewhere, in this order. Says what is wrong if that place does not exist.
    pub(crate) fn place(mut self, things: &[String], to: &To<'_>) -> Result<Self, &'static str> {
        let folder = |entry: &&Entry| matches!(entry, Entry::Folder { .. });
        let folders = |rail: &Self| {
            let mut all = rail.0.iter().filter(folder);
            all.any(|entry| things.iter().any(|thing| thing == entry.id()))
        };
        let beside = match to {
            To::Before(other) | To::After(other) | To::Into(other) => Some(*other),
            _ => None,
        };
        if things.iter().any(|thing| Some(thing.as_str()) == beside) {
            return Err("Something cannot go beside or into itself.");
        }
        let inside = match to {
            To::Into(_) | To::New(..) => true,
            To::Before(other) | To::After(other) => {
                !self.0.iter().any(|entry| entry.id() == *other)
            }
            To::First | To::Last => false,
        };
        if inside && folders(&self) {
            return Err("A folder cannot go into a folder.");
        }
        if let To::New(id, name) = to {
            let first = things.first().map_or("", String::as_str);
            let at = self.0.iter().position(|entry| match entry {
                Entry::Block(id) => id == first,
                Entry::Folder { blocks, .. } => blocks.iter().any(|id| id == first),
            });
            // After the folder that it was in, or else in its own place.
            let at = at.map_or(self.0.len(), |at| {
                at + usize::from(matches!(self.0[at], Entry::Folder { .. }))
            });
            let mut about = Map::new();
            about.insert("folder_id".to_owned(), json!(id));
            about.insert("name".to_owned(), json!(name));
            about.insert("paint".to_owned(), Value::Null);
            let blocks = Vec::new();
            self.0.insert(at, Entry::Folder { about, blocks });
        }
        let lifted = self.lift(things);
        match to {
            To::First => drop(self.0.splice(0..0, lifted)),
            To::Last => self.0.extend(lifted),
            To::Into(other) | To::New(other, _) => {
                for entry in &mut self.0 {
                    if entry.id() == *other
                        && let Entry::Folder { blocks, .. } = entry
                    {
                        blocks.extend_from_slice(things);
                    }
                }
            }
            To::Before(other) | To::After(other) => {
                let behind = usize::from(matches!(to, To::After(_)));
                if let Some(at) = self.0.iter().position(|entry| entry.id() == *other) {
                    drop(self.0.splice(at + behind..at + behind, lifted));
                } else {
                    for entry in &mut self.0 {
                        if let Entry::Folder { blocks, .. } = entry
                            && let Some(at) = blocks.iter().position(|id| id == other)
                        {
                            let at = at + behind;
                            drop(blocks.splice(at..at, things.iter().cloned()));
                            break;
                        }
                    }
                }
            }
        }
        Ok(self.without_empty())
    }

    /// Take these out, wherever they are, and give them back in the order asked for.
    fn lift(&mut self, things: &[String]) -> Vec<Entry> {
        // Out of the folders first, because one of those can be among them.
        for entry in &mut self.0 {
            if let Entry::Folder { blocks, .. } = entry {
                blocks.retain(|id| !things.contains(id));
            }
        }
        let mut lift = |thing: &String| {
            let at = self.0.iter().position(|entry| entry.id() == thing);
            at.map_or_else(|| Entry::Block(thing.clone()), |at| self.0.remove(at))
        };
        things.iter().map(&mut lift).collect()
    }

    fn without_empty(mut self) -> Self {
        self.0
            .retain(|entry| !matches!(entry, Entry::Folder { blocks, .. } if blocks.is_empty()));
        self
    }

    /// As the instance saves it. `touched` is what this operation placed, which other devices of
    /// the person compare with what they change themselves.
    pub(crate) fn layout(&self, before: &Value, touched: &[String], operation: &str) -> Value {
        let mut ids = vec!["reset".to_owned()];
        let mut entries = Vec::new();
        for entry in &self.0 {
            ids.push(entry.id().to_owned());
            entries.push(match entry {
                Entry::Block(id) => json!({ "block": id }),
                Entry::Folder { about, blocks } => {
                    ids.push(format!("look:{}", entry.id()));
                    ids.extend(blocks.iter().cloned());
                    let mut folder = about.clone();
                    folder.insert("blocks".to_owned(), json!(blocks));
                    json!({ "folder": folder })
                }
            });
        }
        let mut changed = before["changed"].as_object().cloned().unwrap_or_default();
        changed.extend(touched.iter().map(|id| (id.clone(), json!(operation))));
        changed.retain(|id, _| ids.contains(id));
        json!({ "entries": entries, "changed": changed })
    }
}

fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Blocks a to e in the order they were added. The person put c first and has a folder.
    fn answer() -> Value {
        let blocks: Vec<_> = ["a", "b", "c", "d", "e"]
            .iter()
            .map(|id| json!({ "block_id": id, "name": id.to_uppercase() }))
            .collect();
        json!({ "blocks": blocks, "layout": { "version": 3, "entries": [
            { "block": "c" }, { "block": "gone" },
            { "folder": { "folder_id": "F", "name": "Docs", "paint": "pink", "blocks": ["a", "b"] } },
            { "folder": { "folder_id": "G", "name": "Old", "blocks": ["gone too"] } },
        ], "changed": { "c": "first", "gone": "second", "look:F": "third" } } })
    }

    /// Such as `c F(a b) d e`.
    fn sketch(rail: &Rail) -> String {
        let entries = rail.0.iter().map(|entry| match entry {
            Entry::Block(id) => id.clone(),
            Entry::Folder { blocks, .. } => format!("{}({})", entry.id(), blocks.join(" ")),
        });
        entries.collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn every_block_is_there_once() {
        let answer = answer();
        assert_eq!(sketch(&Rail::of(&answer)), "c F(a b) d e");
        assert_eq!(sketch(&Rail::unarranged(&answer)), "a b c d e");
        let blocks = Rail::of(&answer).blocks(&answer);
        let shown: Vec<_> = blocks
            .iter()
            .map(|b| (&b["name"], &b["folder"]["name"]))
            .collect();
        let docs = &json!("Docs");
        assert_eq!(
            shown[..2],
            [(&json!("C"), &Value::Null), (&json!("A"), docs)]
        );
    }

    #[test]
    fn things_go_where_someone_says() {
        let place = |things: &[&str], to| {
            let things: Vec<_> = things.iter().map(ToString::to_string).collect();
            Rail::of(&answer())
                .place(&things, &to)
                .map(|rail| sketch(&rail))
        };
        for (things, to, after) in [
            (&["e"][..], To::First, "e c F(a b) d"),
            (&["e", "a"], To::First, "e a c F(b) d"),
            (&["F"], To::Last, "c d e F(a b)"),
            (&["d"], To::Before("c"), "d c F(a b) e"),
            (&["c"], To::After("F"), "F(a b) c d e"),
            (&["d", "c"], To::Before("b"), "F(a d c b) e"),
            (&["a"], To::After("b"), "c F(b a) d e"),
            (&["a", "d"], To::Into("F"), "c F(b a d) e"),
            // Once, also when their folder moves too.
            (&["F", "a"], To::Last, "c d e F(b) a"),
            (&["b", "F"], To::First, "b F(a) c d e"),
            // A folder without blocks goes.
            (&["a", "b"], To::Last, "c d e a b"),
            (&["d", "c"], To::New("N", "New"), "F(a b) N(d c) e"),
            (&["a"], To::New("N", "New"), "c F(b) N(a) d e"),
        ] {
            assert_eq!(place(things, to).unwrap(), after, "{things:?}");
        }
        assert!(place(&["F"], To::After("a")).is_err());
        assert!(place(&["F"], To::New("N", "New")).is_err());
        assert!(place(&["c"], To::Before("c")).is_err());
    }

    #[test]
    fn a_layout_says_what_was_touched_and_nothing_that_is_gone() {
        let answer = answer();
        let things = ["d".to_owned()];
        let rail = Rail::of(&answer).place(&things, &To::Into("F")).unwrap();
        assert_eq!(
            rail.layout(&answer["layout"], &things, "now"),
            json!({
                "entries": [
                    { "block": "c" },
                    { "folder": { "folder_id": "F", "name": "Docs", "paint": "pink",
                                  "blocks": ["a", "b", "d"] } },
                    { "block": "e" },
                ],
                "changed": { "c": "first", "look:F": "third", "d": "now" },
            })
        );
    }
}
