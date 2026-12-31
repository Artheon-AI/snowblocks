//! Adds and changes records. What is said here in names goes to the API in IDs, all records in one
//! save, so that all of them are saved or none.
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::names::{Names, all, is_nothing, split};
use super::save::save;
use super::{EDITORS, KINDS, find, nowhere, read};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{Place, Work};

/// The most in one save, and in one question about some records.
const MOST: usize = 500;
pub(super) const PART: usize = 100;
/// So many new records come back whole. Of more there is only what tells them apart.
const WHOLE: usize = 20;

/// Say which record a problem is about, where there are several.
fn about(outcome: Outcome, at: usize, given: &[Value]) -> Outcome {
    if given.len() < 2 {
        return outcome;
    }
    outcome.with("at", at.into())
}

pub(super) fn records<'a>(work: &Work<'a>) -> Result<&'a [Value], Problem> {
    let given = all(work.given("records"));
    if given.len() > MOST {
        let message = "These are too many records at once, so nothing was saved.";
        return Err(Problem::new("usage", message, "Give up to 500 at a time."));
    }
    Ok(given)
}

pub(super) async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let given = records(work)?;
    let kind = work.text("kind").unwrap_or_default();
    let place = work.workspace().await?;
    work.changes(&place, EDITORS)?;
    let mut names = Names::new(&place);
    names.describe(work, kind).await?;
    let mut new = Vec::new();
    for (at, record) in given.iter().enumerate() {
        let add = drafted(work, &mut names, kind, record).await;
        let add = add.map_err(|outcome| about(outcome, at, given))?;
        new.push(json!({ "kind": kind, "add": add }));
    }
    work.looks(format!("record list {kind}"));
    let saved = save(work, &place, &mut names, new).await?;
    let ids: Vec<_> = all(&saved["records"])
        .iter()
        .map(|one| &one["id"])
        .collect();
    // All of it is saved by now, so nothing that fails from here on may say anything else.
    let mut similar: HashMap<String, Value> = HashMap::new();
    let also = also(work, &place, &mut names, &saved).await;
    for ids in ids.chunks(PART) {
        names.learn(&read(work, &place, ids, None).await.unwrap_or_default());
    }
    for ids in ids.chunks(PART) {
        let input = json!({ "workspace": place.context, "ids": ids });
        let found = work.call("findSimilar", input).await.unwrap_or_default();
        for one in all(&found["similar"]) {
            let who = |one: &Value| {
                let mut who =
                    json!({ "id": one["id"], "name": one["name"], "because": one["because"] });
                if let since @ Value::String(_) = &one["trashed_at"] {
                    who["trashed_at"] = since.clone();
                }
                who
            };
            let records = all(&one["records"]).iter().map(who).collect();
            similar.insert(text(&one["id"]).to_owned(), records);
        }
    }
    let added = all(&saved["records"]).iter().map(|one| {
        let id = &one["id"];
        let mut added = match names.record_of(id) {
            Some(record) if given.len() <= WHOLE => without_made(&names, record),
            _ => names.name_of(id),
        };
        added["version"] = one["version"].clone();
        if let Some(similar) = similar.remove(text(id)) {
            added["similar"] = similar;
        }
        added
    });
    let added: Vec<_> = added.collect();
    let labels = labels(&names, [&kind.into()].into_iter(), &also);
    Ok(json!({
        "workspace": place.shown, "kind": kind, "change": saved["mark"], "records": added,
        "also": also, "labels": labels,
    }))
}

/// Who was added with these records, and who changed because of them, with what was replaced there.
/// A link to somebody whom another person added in the meantime gets its name here as well.
async fn also(work: &mut Work<'_>, place: &Place, names: &mut Names<'_>, saved: &Value) -> Value {
    let also = all(&saved["also"]);
    let fields = all(&saved["records"]).iter();
    let fields = fields.flat_map(|one| all(&one["replaced"]));
    let linked = fields.map(|one| &one["after"]["id"]);
    let ids = also.iter().map(|one| &one["id"]).chain(linked);
    let mut ids: Vec<_> = ids
        .filter(|id| id.is_string() && names.record_of(id).is_none())
        .collect();
    ids.sort_unstable_by_key(|id| text(id));
    ids.dedup();
    for ids in ids.chunks(PART) {
        names.learn(&read(work, place, ids, None).await.unwrap_or_default());
    }
    for one in also.iter().filter(|one| has_changed(one)) {
        // All of it is saved by now, and without this the fields have only their keys.
        let _ = names.describe(work, text(&one["kind"])).await;
    }
    let also = also.iter().map(|one| {
        let mut also = names.name_of(&one["id"]);
        also["kind"] = one["kind"].clone();
        if has_changed(one) {
            also["replaced"] = replaced(names, text(&one["kind"]), &one["replaced"]);
        }
        also
    });
    also.collect()
}

fn has_changed(also: &Value) -> bool {
    !all(&also["replaced"]).is_empty()
}

/// What the fields are called of these records and of those that changed because of them.
fn labels<'a>(names: &Names<'_>, kinds: impl Iterator<Item = &'a Value>, also: &'a Value) -> Value {
    let also = all(also).iter().filter(|one| has_changed(one));
    let kinds: BTreeSet<_> = kinds
        .chain(also.map(|one| &one["kind"]))
        .map(text)
        .collect();
    let labels = kinds.into_iter().map(|kind| names.labels(kind));
    labels.flat_map(|labels| all(&labels).to_vec()).collect()
}

/// Without what the same answer or its reader knows anyway: who added it, and when. An amount that
/// was worked out stays, because a list can be sorted and filtered by it.
pub(super) fn without_made(names: &Names<'_>, record: &Value) -> Value {
    let kind = text(&record["kind"]);
    let mut said = names.record(record);
    if let Some(said) = said.as_object_mut() {
        let made = |key: &str| {
            names
                .field(kind, key)
                .is_some_and(|one| one["made"] == true && one["type"] != "money")
        };
        said.retain(|key, _| !made(key));
    }
    said
}

/// A new record as the API takes it.
async fn drafted(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    kind: &str,
    record: &Value,
) -> Result<Map<String, Value>, Outcome> {
    let mut draft = Map::new();
    for (key, given) in record.as_object().into_iter().flatten() {
        if key == "name" && names.splits(kind) {
            let (first, last) = split(name_in(given)?);
            draft.insert("first_name".to_owned(), first.into());
            draft.insert("last_name".to_owned(), last.into());
            continue;
        }
        let new = names.adds(kind, key);
        let is_new = new.is_some();
        let field = new.map_or_else(|| names.known(kind, key), Ok)?;
        let name = text(&field["field"]);
        let single = field["most"].is_null();
        if single && draft.contains_key(name) {
            return Err(both(&field).into());
        }
        if single && !is_new {
            let value = names.value(work, &field, given).await?;
            draft.insert(name.to_owned(), value);
        } else if !given.is_null() {
            let mut values = Vec::new();
            // A new one without a name is refused, and not left out like nothing at all.
            let given = if is_new {
                all_or_one(given).iter().collect()
            } else {
                several(given)
            };
            for one in given {
                values.push(if is_new {
                    names.new_link(work, &field, one).await?
                } else {
                    names.value(work, &field, one).await?
                });
            }
            if single {
                let value = only(&field, values)?;
                draft.insert(name.to_owned(), value);
                continue;
            }
            // Those that are there and the new ones can stand beside each other.
            let there = draft.entry(name.to_owned()).or_insert_with(|| json!([]));
            if let Some(there) = there.as_array_mut() {
                there.extend(values);
            }
        }
    }
    Ok(draft)
}

/// Of a link to one record only one can be new, and then no other one is meant.
fn only(field: &Value, mut new: Vec<Value>) -> Result<Value, Problem> {
    if new.len() > 1 {
        return Err(both(field));
    }
    Ok(new.pop().unwrap_or_default())
}

fn both(field: &Value) -> Problem {
    let name = text(&field["field"]);
    let message = format!("The field {name} has only one value.");
    let next = format!("Give either {name} or {}, once.", text(&field["adds"]));
    Problem::new("usage", message, next)
}

/// A name before it is split into its parts. Nothing at all empties it.
fn name_in(given: &Value) -> Result<&str, Problem> {
    let name = given.as_str().or_else(|| given.is_null().then_some(""));
    let next = "Write all of it as one text.";
    name.ok_or_else(|| Problem::new("usage", "This name is no text, so nothing was saved.", next))
}

/// The values of a field that can have several. One of them can stand alone.
fn several(given: &Value) -> Vec<&Value> {
    let given = all_or_one(given).iter();
    given.filter(|one| !is_nothing(one)).collect()
}

fn all_or_one(given: &Value) -> &[Value] {
    let several = given.as_array().map(Vec::as_slice);
    several.unwrap_or(std::slice::from_ref(given))
}

pub(super) async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let given = records(work)?;
    for (at, one) in given.iter().enumerate() {
        let parts = ["set", "add", "remove"].into_iter();
        let mut parts = parts.filter_map(|part| one[part].as_object());
        if parts.all(Map::is_empty) {
            let next = "Name each record once, with at least one field.";
            let problem = Problem::new("usage", "It is not clear what to change.", next);
            return Err(about(problem.into(), at, given));
        }
    }
    let place = work.workspace().await?;
    work.changes(&place, EDITORS)?;
    let given = &meant(work, &place, given).await?[..];
    changed(work, &place, given, None).await
}

/// Save these edits, which name each record by its ID. `beside` gives the card of each a place in its
/// column of the board.
pub(crate) async fn changed(
    work: &mut Work<'_>,
    place: &Place,
    given: &[Value],
    beside: Option<&Value>,
) -> Result<Value, Outcome> {
    let mut names = Names::new(place);
    let mut before = decided_from(work, place, &mut names, given).await?;
    let mut changes = Vec::new();
    for (at, one) in given.iter().enumerate() {
        let before = before.get(text(&one["id"])).ok_or_else(|| nowhere(work));
        let before = before.map_err(|problem| about(problem.into(), at, given))?;
        names.describe(work, text(&before["kind"])).await?;
        let edits = edited(work, &mut names, before, one).await;
        let edits = edits.map_err(|outcome| about(outcome, at, given))?;
        let mut change = json!({ "kind": before["kind"], "id": before["id"], "edit": edits });
        if let Some(beside) = beside {
            change["place"] = beside.clone();
        }
        changes.push(change);
    }
    if let [one] = given {
        work.looks(format!("record show {}", text(&one["id"])));
    }
    let saved = save(work, place, &mut names, changes).await?;
    // What somebody else changed since can be the name.
    let newer = all(&saved["records"]).iter().filter(|one| {
        let decided = before.get(text(&one["id"]));
        let decided = decided.and_then(|before| before["version"].as_u64());
        let own = u64::from(!all(&one["replaced"]).is_empty());
        decided.map(|decided| decided + own) != one["version"].as_u64()
    });
    let newer: Vec<_> = newer.map(|one| &one["id"]).collect();
    for ids in newer.chunks(PART) {
        // The change is saved, whether or not this answers.
        let now = read(work, place, ids, None).await.unwrap_or_default();
        for one in all(&now["records"]) {
            before.insert(text(&one["id"]).to_owned(), one.clone());
        }
    }
    let also = also(work, place, &mut names, &saved).await;
    let change = &saved["mark"];
    let saved = all(&saved["records"]).iter().map(|one| {
        let (id, kind) = (&one["id"], text(&one["kind"]));
        let before = before.get(text(id)).unwrap_or(&Value::Null);
        let mut said = json!({
            "kind": kind, "id": id, "version": one["version"],
            "name": name_after(before, &one["replaced"]),
            "replaced": replaced(&names, kind, &one["replaced"]),
        });
        if one["stood"].is_object() {
            said["stood"] = one["stood"].clone();
        }
        said
    });
    let saved: Vec<_> = saved.collect();
    let labels = labels(&names, saved.iter().map(|one| &one["kind"]), &also);
    Ok(json!({
        "workspace": place.shown, "change": change, "records": saved, "also": also,
        "labels": labels,
    }))
}

/// The same with the ID of each record that somebody gave by its name, its address or its link.
async fn meant(work: &mut Work<'_>, place: &Place, given: &[Value]) -> Result<Vec<Value>, Outcome> {
    let mut seen = HashSet::new();
    let mut meant = Vec::new();
    let mut names = Names::new(place);
    for (at, one) in given.iter().enumerate() {
        let wanted = text(&one["id"]);
        let mut id = find::found(work, place, KINDS, wanted).await;
        // A deal without a name is called like its company, and only one of them has a stage.
        if let Err(Outcome::NotRun(problem)) = &id
            && problem.error == "ambiguous_name"
        {
            let kinds = saying(work, &mut names, one).await?;
            if !kinds.is_empty() && kinds.len() < KINDS.len() {
                id = find::found(work, place, &kinds, wanted).await;
            }
        }
        let (id, _) = id.map_err(|outcome| about(outcome, at, given))?;
        if !seen.insert(id.clone()) {
            return Err(about(twice().into(), at, given));
        }
        let mut one = one.clone();
        one["id"] = id.into();
        meant.push(one);
    }
    Ok(meant)
}

/// The kinds that have all fields of this edit.
async fn saying(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    edit: &Value,
) -> Result<Vec<&'static str>, Outcome> {
    let parts = ["set", "add", "remove"].into_iter();
    let parts = parts.filter_map(|part| edit[part].as_object());
    let fields: Vec<_> = parts.flat_map(Map::keys).collect();
    let mut kinds = Vec::new();
    for kind in KINDS {
        names.describe(work, kind).await?;
        let has = |key: &&String| {
            *key == "name" || names.adds(kind, key).is_some() || names.known(kind, key).is_ok()
        };
        if fields.iter().all(has) {
            kinds.push(*kind);
        }
    }
    Ok(kinds)
}

fn twice() -> Problem {
    let next = "Name each record once, with at least one field.";
    Problem::new("usage", "The same record is there twice.", next)
}

/// Each record as it was when somebody decided to change it.
async fn decided_from(
    work: &mut Work<'_>,
    place: &Place,
    names: &mut Names<'_>,
    given: &[Value],
) -> Result<HashMap<String, Value>, Outcome> {
    let mut versions: BTreeMap<Option<u64>, Vec<&Value>> = BTreeMap::new();
    for one in given {
        let version = one["version"].as_u64();
        versions.entry(version).or_default().push(&one["id"]);
    }
    let mut before = HashMap::new();
    for (version, ids) in versions {
        for ids in ids.chunks(PART) {
            let found = read(work, place, ids, version).await?;
            names.learn(&found);
            for one in all(&found["records"]) {
                // The instance gives the last one before it, and nobody can have read this one.
                if version.is_some_and(|version| one["version"].as_u64() < Some(version)) {
                    let message = "This record has no such version, so nothing was saved.";
                    let next = work.said("Look at it with {record show}, which has its version.");
                    let problem = Problem::new("no_version", message, next);
                    return Err(problem.with("id", one["id"].clone()).into());
                }
                before.insert(text(&one["id"]).to_owned(), one.clone());
            }
        }
    }
    Ok(before)
}

/// Which field to change, what it said and what it should say.
fn change(field: &str, saw: &Value, want: &Value) -> Value {
    json!({ "field": field, "saw": saw, "want": want })
}

async fn edited(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    before: &Value,
    given: &Value,
) -> Result<Vec<Value>, Outcome> {
    let kind = text(&before["kind"]);
    let mut edits = Vec::new();
    let fields = |part: &str| given[part].as_object().into_iter().flatten();
    for (key, given) in fields("set") {
        if key == "name" && names.splits(kind) {
            edits.extend(renamed(before, name_in(given)?));
            continue;
        }
        if let Some(field) = names.adds(kind, key) {
            edits.extend(newly(work, names, before, &field, given).await?);
            continue;
        }
        let field = names.known(kind, key)?;
        if !field["most"].is_null() {
            return Err(which_of_them(work, key).into());
        }
        let company = &before["main_company"];
        if key == "status" && !company.is_null() && !names.is_trashed(company) {
            let message = "A contact has the status of its main company, so nothing was saved.";
            let next = work.said("Change it there with {record edit}.");
            let problem = Problem::new("status_of_company", message, next);
            return Err(problem.with("company", names.name_of(company)).into());
        }
        let want = in_its_currency(&before[key], names.value(work, &field, given).await?);
        edits.push(change(key, &before[key], &want));
    }
    for part in ["add", "remove"] {
        for (key, given) in fields(part) {
            let new = names.adds(kind, key).filter(|_| part == "add");
            if let Some(field) = new {
                edits.extend(newly(work, names, before, &field, given).await?);
                continue;
            }
            let field = names.known(kind, key)?;
            if field["most"].is_null() {
                let next = if work.is_agent() {
                    "Give it under set.".to_owned()
                } else {
                    format!("Write {key}=VALUE.")
                };
                let message = format!("The field {key} has only one value.");
                return Err(Problem::new("usage", message, next).into());
            }
            for one in several(given) {
                let has = all(&before[key]);
                edits.push(if part == "add" {
                    let want = names.value(work, &field, one).await?;
                    joined(&field, has, one, want)
                } else {
                    change(key, one_of(names, &field, has, one)?, &Value::Null)
                });
            }
        }
    }
    let mut single = HashSet::new();
    for edit in &edits {
        let field = names.known(kind, text(&edit["field"]))?;
        let link = field["most"].is_null() && !field["adds"].is_null();
        if link && !single.insert(text(&edit["field"])) {
            return Err(both(&field).into());
        }
    }
    Ok(edits)
}

/// An amount without a currency is in that of the amount that it replaces, and not in that of the
/// workspace.
fn in_its_currency(saw: &Value, mut want: Value) -> Value {
    let is_money = want.get("once").or(want.get("monthly")).is_some();
    if is_money && want["currency"].is_null() && saw["currency"].is_string() {
        want["currency"] = saw["currency"].clone();
    }
    want
}

/// One more value of a field that has several.
fn joined(field: &Value, has: &[Value], given: &Value, want: Value) -> Value {
    let same = |has: &&Value| same_as(field, has) == same_as(field, &want);
    let saw = has.iter().find(same).unwrap_or(&Value::Null);
    // Whoever names a record again does not mean to take away what the link says.
    let want = match saw {
        saw if !saw.is_null() && given.is_string() && saw.is_object() => saw.clone(),
        _ => want,
    };
    change(text(&field["field"]), saw, &want)
}

/// Link to somebody whom nobody has yet, beside those that a field with several has.
async fn newly(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    before: &Value,
    field: &Value,
    given: &Value,
) -> Result<Vec<Value>, Outcome> {
    let name = text(&field["field"]);
    let mut edits = Vec::new();
    for one in all_or_one(given) {
        let want = names.new_link(work, field, one).await?;
        edits.push(if field["most"].is_null() {
            change(name, &before[name], &want)
        } else {
            joined(field, all(&before[name]), one, want)
        });
    }
    Ok(edits)
}

/// Of a field with several values nobody can tell which one another value replaces.
fn which_of_them(work: &Work<'_>, key: &str) -> Problem {
    let next = if work.is_agent() {
        "Give those to add under add and those to remove under remove.".to_owned()
    } else {
        format!("Write {key}+=VALUE to add one, and {key}-=VALUE to remove one.")
    };
    let message =
        format!("The field {key} has several values, so it is not clear which one to change.");
    Problem::new("usage", message, next)
}

/// The first and the last name. Whoever writes the whole name again means only what is different,
/// or that it stays.
fn renamed(before: &Value, name: &str) -> Vec<Value> {
    let (first, last) = split(name);
    let parts = [("first_name", first), ("last_name", last)];
    let same = |field: &str, want: &str| text(&before[field]) == want;
    let all_same = parts.iter().all(|(field, want)| same(field, want));
    let parts = parts.into_iter();
    let parts = parts.filter(|(field, want)| all_same || !same(field, want));
    parts
        .map(|(field, want)| change(field, &before[field], &want.into()))
        .collect()
}

/// By what a value is the same as another one that is written differently. The instance decides it
/// for certain.
fn same_as(field: &Value, value: &Value) -> String {
    match text(&field["type"]) {
        "link" => text(&value["id"]).to_owned(),
        "phone" => {
            let digits: String = text(value).chars().filter(char::is_ascii_digit).collect();
            digits.strip_prefix("00").unwrap_or(&digits).to_owned()
        }
        "domain" => {
            let page = text(value).trim().to_lowercase();
            let page = page.split_once("://").map_or(&*page, |(_, page)| page);
            page.trim_start_matches("www.")
                .trim_end_matches('/')
                .to_owned()
        }
        _ => text(value).trim().to_lowercase(),
    }
}

/// The value that somebody wants to remove. A record can also be named, and of a phone the last
/// digits are enough if no other one ends with them.
fn one_of<'a>(
    names: &Names<'_>,
    field: &Value,
    has: &'a [Value],
    wanted: &Value,
) -> Result<&'a Value, Problem> {
    let is = text(&field["type"]);
    let fits: Vec<_> = if is == "link" {
        let kind = wanted.get("kind").filter(|_| field["kinds"].is_array());
        let wanted = super::names::wanted(text(&field["kind"]), wanted).to_lowercase();
        let called = |one: &&Value| {
            let name = names.name_of(one);
            kind.is_none_or(|kind| one["kind"] == *kind)
                && (text(&one["id"]) == wanted || text(&name["name"]).to_lowercase() == wanted)
        };
        has.iter().filter(called).collect()
    } else {
        let wanted = same_as(field, wanted);
        let same: Vec<_> = has
            .iter()
            .filter(|one| same_as(field, one) == wanted)
            .collect();
        let ends = |one: &&Value| wanted.len() >= 4 && same_as(field, one).ends_with(&wanted);
        if same.is_empty() && is == "phone" {
            has.iter().filter(ends).collect()
        } else {
            same
        }
    };
    if let [only] = fits[..] {
        return Ok(only);
    }
    let (error, message) = if fits.is_empty() {
        (
            "no_value",
            "The record does not have what should be removed, so nothing was saved.",
        )
    } else {
        (
            "ambiguous_name",
            "More than one value fits, so nothing was saved.",
        )
    };
    let choices = if fits.is_empty() {
        has.iter().collect()
    } else {
        fits
    };
    let choice = |one: &&Value| match is {
        "link" => names.name_of(one),
        _ => json!({ "name": one }),
    };
    let next = "Give one of these, or look at the record again.";
    Err(Problem::new(error, message, next)
        .with("field", field["field"].clone())
        .with("choices", choices.iter().map(choice).collect()))
}

/// What the record is called after this change.
fn name_after(before: &Value, replaced: &Value) -> String {
    let after = |field: &str| {
        let mut replaced = all(replaced).iter();
        let one = replaced.find(|one| one["field"] == field);
        text(one.map_or(&before[field], |one| &one["after"]))
    };
    if matches!(text(&before["kind"]), "task" | "note") {
        return match after("title") {
            "" => "Untitled",
            title => title,
        }
        .to_owned();
    }
    let whole = [after("first_name"), after("last_name")].join(" ");
    match whole.trim() {
        "" => after("name").to_owned(),
        whole => whole.to_owned(),
    }
}

pub(super) fn replaced(names: &Names<'_>, kind: &str, replaced: &Value) -> Value {
    let said = |one: &Value| {
        let key = text(&one["field"]);
        let [before, after] = ["before", "after"].map(|part| names.said(kind, key, &one[part]));
        json!({ "field": key, "before": before, "after": after })
    };
    all(replaced).iter().map(said).collect()
}
