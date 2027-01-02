//! Records that somebody names in a link before anybody has them, such as the company of a contact:
//! `new` with its name in the place of its `id`. They are found or added before the save reads
//! anything, so that every step after this one meets only records that it knows by their ID.
//!
//! Two people can name the same one in the same moment. A save that names one waits for all that add
//! a record in this workspace, and they for it. Whoever comes second then finds the record of the
//! first one and links to it. `lone` is that lock, and it is taken before any record is.
use std::collections::{BTreeMap, HashMap};

use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::found::holding;
use super::read::{added, new_id};
use super::request::{Problem, SaveRecord};
use super::{Actor, Asked, identities};
use crate::platform::{Failure, Write, id as known_id};
use crate::records::field::{Description, Link, Type, find as described, id_in};
use crate::records::kind::{Around, Fields, Kind, Kinds, Loaded, find};
use crate::records::shape::Shape;

/// What stands in the place of `id`.
const NEW: &str = "new";

/// The records of a request, with an ID for each name, and behind them those that nobody had.
pub(super) struct Newcomers {
    pub(super) records: Vec<SaveRecord>,
    /// By the ID that a name got.
    named: HashMap<Uuid, Wish>,
}

/// The first place where a name stands.
#[derive(Clone)]
struct Wish {
    at: usize,
    field: String,
    /// As somebody typed it.
    text: String,
}

/// Give every new name of a request an ID. None if it has none.
pub(super) async fn newcomers(
    write: &mut Write,
    kinds: Kinds,
    shape: &Shape,
    actor: &Actor,
    records: &[SaveRecord],
) -> Result<Option<Newcomers>, Failure> {
    let mut all = records.to_vec();
    // One kind after the other, because a new contact joins the company that is new with them.
    let mut wanted: HashMap<&'static str, BTreeMap<String, Wish>> = HashMap::new();
    each(&mut all, kinds, shape, |at, field, link, value| {
        if let (Some((key, text)), Some(target)) = (new_in(value), link.target(value)) {
            let field = field.to_owned();
            let wishes = wanted.entry(target).or_default();
            wishes.entry(key).or_insert(Wish { at, field, text });
        }
    });
    if wanted.is_empty() {
        if records.iter().any(|one| one.add.is_some()) {
            lone(write, actor.workspace, false).await?;
        }
        return Ok(None);
    }
    lone(write, actor.workspace, true).await?;
    let there = edited(write, kinds, actor.workspace, records, &wanted).await?;
    let mut named = HashMap::new();
    for kind in kinds {
        let mut wishes = Vec::new();
        for (key, wish) in wanted.remove(kind.name()).unwrap_or_default() {
            let by = says(kinds, shape, &all[wish.at], &there);
            if let Some(mut add) = kind.called(&wish.text, &by.1) {
                join(shape.of(*kind), &mut add, by.0, &by.1);
                wishes.push((key, wish, add));
            }
        }
        let known = known(write, *kind, shape, actor.workspace, &wishes).await?;
        let mut ids = HashMap::new();
        for ((key, wish, add), known) in wishes.into_iter().zip(known) {
            let id = match known {
                Some(id) => id,
                None => new_id().ok_or(Failure::Unavailable)?,
            };
            if known.is_none() {
                all.push(SaveRecord {
                    place: None,
                    upload: None,
                    finish: None,
                    append: None,
                    version: None,
                    kind: kind.name().to_owned(),
                    id: Some(id.to_string()),
                    add: Some(add),
                    edit: None,
                    trash: None,
                });
            }
            ids.insert(key, id);
            named.insert(id, wish);
        }
        each(&mut all, kinds, shape, |_, _, link, value| {
            let id = new_in(value).filter(|_| link.target(value) == Some(kind.name()));
            let id = id.and_then(|(key, _)| ids.get(&key));
            if let (Some(id), Some(said)) = (id, value.as_object_mut()) {
                said.remove(NEW);
                said.insert("id".to_owned(), id.to_string().into());
            }
        });
    }
    Ok(Some(Newcomers {
        records: all,
        named,
    }))
}

impl Newcomers {
    /// Say what does not fit about what somebody sent, who knows no ID of a new one.
    pub(super) fn told(&self, problems: Vec<Problem>, asked: &[Asked<'_>]) -> Vec<Problem> {
        let mut told: Vec<_> = problems
            .into_iter()
            .map(|one| self.said(one, asked))
            .collect();
        told.sort_by_key(|one| one.at);
        // A name that is too long is also no name at all.
        told.dedup();
        told
    }

    fn said(&self, mut problem: Problem, asked: &[Asked<'_>]) -> Problem {
        let own = problem.id.as_deref().and_then(known_id);
        let own = own.filter(|_| problem.at >= asked.len());
        if let Some(wish) = own.and_then(|id| self.named.get(&id)) {
            return Problem {
                field: Some(wish.field.clone()),
                want: Some(json!({ NEW: wish.text })),
                has: problem.has,
                ..asked[wish.at].problem(problem.reason)
            };
        }
        if let Some(want) = &mut problem.want
            && let Some(wish) = id_in(want).and_then(|id| self.named.get(&id))
        {
            let mut said = want.as_object().cloned().unwrap_or_default();
            said.remove("id");
            said.insert(NEW.to_owned(), wish.text.clone().into());
            *want = said.into();
        }
        problem
    }
}

/// Wait for every other save that adds a record here, or with `alone` false only for one that looks
/// for a name.
async fn lone(write: &mut Write, workspace: Uuid, alone: bool) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT CASE WHEN $2 THEN
                pg_advisory_xact_lock(hashtextextended($1, 0))::text
            ELSE pg_advisory_xact_lock_shared(hashtextextended($1, 0))::text END",
        format!("{workspace}/names"),
        alone,
    )
    .fetch_one(write.db())
    .await?;
    Ok(())
}

/// The name of a new record in a link, by what two spellings have in common and as it was typed.
fn new_in(value: &Value) -> Option<(String, String)> {
    let text = value.as_object().filter(|said| !said.contains_key("id"))?;
    let text = text.get(NEW)?.as_str()?.trim();
    (!text.is_empty()).then(|| (text.to_lowercase(), text.to_owned()))
}

/// Let each name of a draft stand for a record that nobody is linked to.
pub(in crate::records) fn nowhere_yet(all: &[Description], add: &mut Map<String, Value>) {
    for (field, value) in add {
        let Some(link) = link_of(all, field) else {
            continue;
        };
        let several = match value {
            Value::Array(several) => &mut several[..],
            one => std::slice::from_mut(one),
        };
        for one in several.iter_mut().filter(|one| new_in(one).is_some()) {
            let target = link.target(one);
            *one = json!({ "id": Uuid::nil() });
            if link.only().is_none() {
                one["kind"] = target.into();
            }
        }
    }
}

/// The link that a value of this field stands for, also of one that says which is the main one.
fn link_of<'a>(all: &'a [Description], field: &str) -> Option<&'a Link> {
    let of = described(all, field)?;
    match of.is {
        Type::MainOf(of) => described(all, of)?.link(),
        _ => of.link(),
    }
}

/// Everything that these records want to say in a link that can add somebody.
fn each(
    records: &mut [SaveRecord],
    kinds: Kinds,
    shape: &Shape,
    mut meet: impl FnMut(usize, &str, &Link, &mut Value),
) {
    for (at, record) in records.iter_mut().enumerate() {
        let Some(kind) = find(kinds, &record.kind) else {
            continue;
        };
        let added = record.add.iter_mut().flatten();
        let edits = record.edit.iter_mut().flatten();
        let edits = edits.filter_map(|edit| Some((&edit.field, edit.want.as_mut()?)));
        for (field, value) in added.chain(edits) {
            let link = link_of(shape.of(kind), field).filter(|link| link.adds.is_some());
            let Some(link) = link else { continue };
            match value {
                Value::Array(all) => all.iter_mut().for_each(|one| meet(at, field, link, one)),
                one => meet(at, field, link, one),
            }
        }
    }
}

/// What the records say now that are edited and name a new one.
async fn edited(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    records: &[SaveRecord],
    wanted: &HashMap<&'static str, BTreeMap<String, Wish>>,
) -> Result<HashMap<String, Fields>, Failure> {
    let mut there = HashMap::new();
    let of = wanted.values().flat_map(BTreeMap::values);
    let of: Vec<_> = of.map(|wish| &records[wish.at]).collect();
    for kind in kinds {
        let own = of.iter().filter(|one| one.kind == kind.name());
        let ids = own.filter_map(|one| known_id(one.id.as_ref()?));
        let ids: Vec<_> = ids.collect();
        if !ids.is_empty() {
            let loaded = kind.load(write.db(), workspace, &ids).await?.into_iter();
            there.extend(loaded.map(|one| (one.id.to_string(), one.fields)));
        }
    }
    Ok(there)
}

/// What a record will say, as far as it can be read by now, and what its fields are.
fn says<'a>(
    kinds: Kinds,
    shape: &'a Shape,
    record: &SaveRecord,
    there: &HashMap<String, Fields>,
) -> (&'a [Description], Fields) {
    let all = find(kinds, &record.kind).map_or(&[][..], |kind| shape.of(kind));
    if let Some(add) = &record.add {
        return (all, added(all, add, &mut Vec::new()));
    }
    let id = record.id.as_deref().and_then(known_id);
    let now = id.and_then(|id| there.get(&id.to_string()));
    let mut now = now.cloned().unwrap_or_default();
    for edit in record.edit.iter().flatten() {
        let Some(of) = described(all, &edit.field) else {
            continue;
        };
        let read = |value: &Option<Value>| of.read(all, value.as_ref()?).ok();
        if let Some((field, _)) = read(&edit.saw) {
            now.remove(&field);
        }
        if let Some((field, Some(value))) = read(&edit.want) {
            now.insert(field, value);
        }
    }
    (all, now)
}

/// Link a new record to those that both can link to, such as a new contact to the company
/// that is named beside them.
fn join(own: &[Description], add: &mut Map<String, Value>, all: &[Description], by: &Fields) {
    for of in own {
        let Some(link) = of.link().filter(|_| !add.contains_key(&*of.key)) else {
            continue;
        };
        let same = by.iter().filter_map(|(field, value)| {
            let target = described(all, &field.name)?.link()?.target(value)?;
            if !link.kinds().any(|kind| kind == target) {
                return None;
            }
            let mut reference = json!({ "id": value["id"] });
            if link.only().is_none() {
                reference["kind"] = target.into();
            }
            Some(reference)
        });
        let mut same: Vec<_> = same.collect();
        if same.is_empty() {
            continue;
        }
        let value = if of.most.is_some() {
            same.into()
        } else {
            same.swap_remove(0)
        };
        add.insert(of.key.to_string(), value);
    }
}

/// Which of these are there already: whoever has an address of theirs, or their very name.
async fn known(
    write: &mut Write,
    kind: &'static dyn Kind,
    shape: &Shape,
    workspace: Uuid,
    wishes: &[(String, Wish, Map<String, Value>)],
) -> Result<Vec<Option<Uuid>>, Failure> {
    let mut known = vec![None; wishes.len()];
    let drafts = wishes.iter().map(|(.., add)| {
        let mut fields = added(shape.of(kind), add, &mut Vec::new());
        let around = Around::alone(shape.of(kind));
        kind.settle(&around, &Fields::new(), &mut fields);
        Loaded {
            id: Uuid::nil(),
            version: 0,
            trashed_at: None,
            fields,
        }
    });
    let drafts: Vec<_> = drafts.collect();
    if drafts.is_empty() {
        return Ok(known);
    }
    let alike = kind.alike(write.db(), workspace, &drafts, 1).await?;
    let ids: Vec<_> = alike.iter().map(|(_, id)| *id).collect();
    let loaded = kind.load(write.db(), workspace, &ids).await?;
    for (at, id) in alike {
        let there = loaded
            .iter()
            .find(|one| one.id == id && one.trashed_at.is_none());
        let is_it = |one: &&Loaded| kind.title(&one.fields).to_lowercase() == wishes[at].0;
        known[at] = there.filter(is_it).map(|one| one.id);
    }
    let mut keys = HashMap::new();
    for (at, draft) in drafts.iter().enumerate() {
        keys.extend(identities(kind, &draft.fields).map(|(identity, ..)| (identity, at)));
    }
    if !keys.is_empty() {
        for (identity, of, id) in holding(write, workspace, keys.keys().cloned()).await? {
            if of == kind.name() {
                known[keys[&identity]] = Some(id);
            }
        }
    }
    Ok(known)
}
