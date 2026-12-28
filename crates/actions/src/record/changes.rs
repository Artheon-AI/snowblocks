//! Adds and changes records. What is said here in names goes to the API in IDs, all records in one
//! save, so that all of them are saved or none.
use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::names::{Names, all, is_nothing, split};
use super::{find, nowhere, read};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{Place, Work};

/// The most in one save, and in one question about some records.
const MOST: usize = 500;
const PART: usize = 100;
/// So many new records come back whole. Of more there is only what tells them apart.
const WHOLE: usize = 20;
/// So many of those that go are named before somebody confirms it.
pub(super) const MOST_NAMED: usize = 5;

/// Say which record a problem is about, where there are several.
fn about(outcome: Outcome, at: usize, given: &[Value]) -> Outcome {
    if given.len() < 2 {
        return outcome;
    }
    outcome.with("at", at.into())
}

fn records<'a>(work: &Work<'a>) -> Result<&'a [Value], Problem> {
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
    let also: Vec<_> = all(&saved["also"]).iter().collect();
    // All of it is saved by now, so nothing that fails from here on may say anything else.
    let mut similar: HashMap<String, Value> = HashMap::new();
    let asked: Vec<_> = also.iter().map(|one| &one["id"]).collect();
    for ids in [&ids[..], &asked[..]]
        .into_iter()
        .flat_map(|ids| ids.chunks(PART))
    {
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
    let also = also.into_iter().map(|one| {
        let mut also = names.name_of(&one["id"]);
        also["kind"] = one["kind"].clone();
        also
    });
    let also: Vec<_> = also.collect();
    Ok(json!({
        "workspace": place.shown, "kind": kind, "change": saved["mark"], "records": added,
        "also": also,
        "labels": names.labels(kind),
    }))
}

/// Without what the same answer or its reader knows anyway: who added it, and when.
pub(super) fn without_made(names: &Names<'_>, record: &Value) -> Value {
    let kind = text(&record["kind"]);
    let mut said = names.record(record);
    if let Some(said) = said.as_object_mut() {
        let made = |key: &str| {
            names
                .field(kind, key)
                .is_some_and(|one| one["made"] == true)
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
        let field = names.known(kind, key)?;
        if field["most"].is_null() {
            let value = names.value(work, &field, given).await?;
            draft.insert(key.clone(), value);
        } else if !given.is_null() {
            let mut values = Vec::new();
            for one in several(given) {
                values.push(names.value(work, &field, one).await?);
            }
            draft.insert(key.clone(), values.into());
        }
    }
    Ok(draft)
}

/// A name before it is split into its parts. Nothing at all empties it.
fn name_in(given: &Value) -> Result<&str, Problem> {
    let name = given.as_str().or_else(|| given.is_null().then_some(""));
    let next = "Write all of it as one text.";
    name.ok_or_else(|| Problem::new("usage", "This name is no text, so nothing was saved.", next))
}

/// The values of a field that can have several. One of them can stand alone.
fn several(given: &Value) -> Vec<&Value> {
    let given = given
        .as_array()
        .map_or(std::slice::from_ref(given), Vec::as_slice);
    given.iter().filter(|one| !is_nothing(one)).collect()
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
    let given = &meant(work, &place, given).await?[..];
    let mut names = Names::new(&place);
    let mut before = decided_from(work, &place, &mut names, given).await?;
    let mut changes = Vec::new();
    for (at, one) in given.iter().enumerate() {
        let before = before.get(text(&one["id"])).ok_or_else(|| nowhere(work));
        let before = before.map_err(|problem| about(problem.into(), at, given))?;
        names.describe(work, text(&before["kind"])).await?;
        let edits = edited(work, &mut names, before, one).await;
        let edits = edits.map_err(|outcome| about(outcome, at, given))?;
        changes.push(json!({ "kind": before["kind"], "id": before["id"], "edit": edits }));
    }
    if let [one] = given {
        work.looks(format!("record show {}", text(&one["id"])));
    }
    let saved = save(work, &place, &mut names, changes).await?;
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
        let now = read(work, &place, ids, None).await.unwrap_or_default();
        for one in all(&now["records"]) {
            before.insert(text(&one["id"]).to_owned(), one.clone());
        }
    }
    let change = &saved["mark"];
    let saved = all(&saved["records"]).iter().map(|one| {
        let (id, kind) = (&one["id"], text(&one["kind"]));
        let before = before.get(text(id)).unwrap_or(&Value::Null);
        json!({
            "kind": kind, "id": id, "version": one["version"],
            "name": name_after(before, &one["replaced"]),
            "replaced": replaced(&names, kind, &one["replaced"]),
        })
    });
    let saved: Vec<_> = saved.collect();
    let kinds: HashSet<_> = saved.iter().map(|one| text(&one["kind"])).collect();
    let labels = kinds.into_iter().flat_map(|kind| {
        let labels = names.labels(kind);
        labels.as_array().cloned().unwrap_or_default()
    });
    let labels: Vec<_> = labels.collect();
    Ok(json!({
        "workspace": place.shown, "change": change, "records": saved, "labels": labels,
    }))
}

/// The same with the ID of each record that somebody gave by its name, its address or its link.
async fn meant(work: &mut Work<'_>, place: &Place, given: &[Value]) -> Result<Vec<Value>, Outcome> {
    let mut seen = HashSet::new();
    let mut meant = Vec::new();
    for (at, one) in given.iter().enumerate() {
        let id = find::found(work, place, text(&one["id"])).await;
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

fn twice() -> Problem {
    let next = "Name each record once, with at least one field.";
    Problem::new("usage", "The same record is there twice.", next)
}

/// The IDs that were given, each once.
pub(super) fn given_ids<'a>(work: &Work<'a>) -> Result<Vec<&'a Value>, Problem> {
    let mut seen = HashSet::new();
    let ids = records(work)?.iter();
    Ok(ids.filter(|id| seen.insert(text(id))).collect())
}

impl Names<'_> {
    /// The kind and the name of each of these, which all have to be there.
    pub(super) async fn read(
        &mut self,
        work: &mut Work<'_>,
        ids: &[&Value],
    ) -> Result<Vec<Value>, Outcome> {
        for ids in ids.chunks(PART) {
            self.learn(&read(work, self.place, ids, None).await?);
        }
        let mut named = Vec::new();
        for id in ids {
            let record = self.record_of(id).ok_or_else(|| {
                let problem = nowhere(work);
                if ids.len() < 2 {
                    problem
                } else {
                    problem.with("id", (*id).clone())
                }
            })?;
            named.push(
                json!({ "kind": record["kind"], "id": record["id"], "name": record["name"] }),
            );
        }
        Ok(named)
    }
}

/// Move records to the trash, or back.
pub(super) async fn moved(work: &mut Work<'_>, trash: bool) -> Result<Value, Outcome> {
    let ids = given_ids(work)?;
    let place = work.workspace().await?;
    let mut names = Names::new(&place);
    let these = names.read(work, &ids).await?;
    let changes = these
        .iter()
        .map(|one| json!({ "kind": one["kind"], "id": one["id"], "trash": trash }));
    let changes = changes.collect();
    if let [one] = ids[..] {
        work.looks(format!("record show {}", text(one)));
    }
    let saved = save(work, &place, &mut names, changes).await?;
    let moved = all(&saved["records"]).iter().map(|one| {
        let mut said = names.name_of(&one["id"]);
        said["kind"] = one["kind"].clone();
        if !all(&one["taken"]).is_empty() {
            said["taken"] = one["taken"].clone();
        }
        said
    });
    let moved: Vec<_> = moved.collect();
    Ok(json!({ "workspace": place.shown, "change": saved["mark"], "records": moved }))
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
        let want = names.value(work, &field, given).await?;
        edits.push(change(key, &before[key], &want));
    }
    for part in ["add", "remove"] {
        for (key, given) in fields(part) {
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
                    let same = |has: &&Value| same_as(&field, has) == same_as(&field, &want);
                    let saw = has.iter().find(same).unwrap_or(&Value::Null);
                    // Whoever names a company again does not mean to take the job title away.
                    let want = match saw {
                        saw if !saw.is_null() && one.is_string() && saw.is_object() => saw.clone(),
                        _ => want,
                    };
                    change(key, saw, &want)
                } else {
                    change(key, one_of(names, &field, has, one)?, &Value::Null)
                });
            }
        }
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
        let parts = [
            &wanted["id"],
            &wanted[text(&field["kind"])],
            &wanted["name"],
        ];
        let wanted = wanted
            .as_str()
            .or_else(|| parts.into_iter().find_map(Value::as_str));
        let wanted = wanted.unwrap_or_default().trim().to_lowercase();
        let called = |one: &&Value| {
            let name = names.name_of(&one["id"]);
            text(&one["id"]) == wanted || text(&name["name"]).to_lowercase() == wanted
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
        "link" => names.name_of(&one["id"]),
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

async fn save(
    work: &mut Work<'_>,
    place: &Place,
    names: &mut Names<'_>,
    records: Vec<Value>,
) -> Result<Value, Outcome> {
    let input = json!({ "workspace": place.context, "records": records });
    save_with(work, place, names, "saveRecords", input).await
}

/// Run this operation, and say what is in the way if it is refused.
pub(super) async fn save_with(
    work: &mut Work<'_>,
    place: &Place,
    names: &mut Names<'_>,
    operation: &str,
    input: Value,
) -> Result<Value, Outcome> {
    match work.call(operation, input).await {
        Ok(saved) => Ok(saved),
        Err(Outcome::Refused {
            reason,
            status,
            message,
            next,
            mut more,
        }) => {
            let problems = more.remove("problems").unwrap_or_default();
            // Whoever changed it may have named somebody that nobody here knows by name.
            let changed = all(&problems)
                .iter()
                .filter(|one| one["reason"] == "changed");
            let changed: HashSet<_> = changed.map(|one| &one["id"]).collect();
            let changed: Vec<_> = changed.into_iter().take(PART).collect();
            if !changed.is_empty() {
                names.learn(&read(work, place, &changed, None).await.unwrap_or_default());
            }
            let said = said_about(names, &problems[0]);
            let said = said.map(|(message, next)| (message.to_owned(), work.said(next)));
            let (message, next) = said.unwrap_or((message, next));
            if !problems.is_null() {
                more.insert("problems".to_owned(), with_names(names, &problems));
            }
            Err(Outcome::Refused {
                reason,
                status,
                message,
                next,
                more,
            })
        }
        Err(other) => Err(other),
    }
}

/// The problems with names in place of the IDs.
fn with_names(names: &Names<'_>, problems: &Value) -> Value {
    let translated = |one: &Value| {
        let mut said = one.clone();
        for part in ["saw", "want", "saved"] {
            said[part] = names.said(text(&one["kind"]), text(&one["field"]), &one[part]);
        }
        said
    };
    all(problems).iter().map(translated).collect()
}

/// Say what is in the way. The first problem says it best, and all of them are in the answer.
fn said_about(names: &Names<'_>, problem: &Value) -> Option<(&'static str, &'static str)> {
    let field = names.field(text(&problem["kind"]), text(&problem["field"]));
    let is = field.map_or("", |field| text(&field["type"]));
    Some(match (text(&problem["reason"]), is) {
        ("changed", _) => (
            "Someone changed this meanwhile, so nothing was saved.",
            "The answer has both values. Look at the record again with {record show}, then decide.",
        ),
        ("taken", _) => (
            "Another record has this already, so nothing was saved.",
            "The answer names that record. Look at it with {record show}, because it may be the \
             same one.",
        ),
        ("missing", "") => (
            "This record is not there any more.",
            "{record list} shows those that there are.",
        ),
        ("missing", _) => (
            "Somebody that a field names is not in this workspace, so nothing was saved.",
            "The answer says which field. Name somebody else there.",
        ),
        ("trashed", _) => (
            "This record is in the trash, so nothing was saved.",
            "Bring it back first with {record restore}.",
        ),
        ("not_trashed", _) => (
            "Only what is in the trash can be erased, so nothing was erased.",
            "Put it there first with {record remove}.",
        ),
        ("invalid", "domain") => (
            "This domain cannot be saved, so nothing was saved.",
            "One that many share, such as that of a mail service, stands for no company. Leave it \
             out.",
        ),
        ("invalid", "") if problem["kind"] == "contact" && problem["field"] == "name" => (
            "This contact cannot be saved, so nothing was saved.",
            "It needs a name or an email address, and a name has up to 200 characters.",
        ),
        ("invalid", _) => (
            "One of these values cannot be saved, so nothing was saved.",
            "The answer says which. {record fields} says what each field takes.",
        ),
        _ => return None,
    })
}
