//! The group `record`: what native blocks keep, such as contacts. One group is for all kinds, so
//! that an agent does not read the same descriptions for each.
//!
//! The API saves a field only if it still says what someone saw. So a change reads the record
//! first, and `version` lets it be decided from what was read before.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{MEMBERS, Place, Work};

const EDITORS: &str = "Only the Owner, Admins and Editors of a workspace can change its records.";

/// Every kind of record that the API has.
const KINDS: &[&str] = &["contact"];

pub const GROUP: Group = Group {
    name: "record",
    about: "Lists, adds and changes the records of a workspace, such as contacts.",
    actions: &[LIST, SHOW, ADD, EDIT, HISTORY],
    refusals: &[
        Refusal {
            reason: "records_refused",
            message: "This does not fit what is saved, so nothing was saved.",
            next: "The answer says what is in the way. Look at it, then decide.",
        },
        Refusal {
            reason: "operation_reused",
            message: "This operation ID stands for another change already.",
            next: "Run it again without the ID.",
        },
    ],
};

const RECORD: Argument = Argument::text("record", "ID", "Its ID").needed(Need::Required);
const KIND: Argument = Argument::new("kind", "KIND", Kind::Choice(KINDS), "Which kind of record")
    .needed(Need::Required);
const CURSOR: Argument = Argument::text(
    "cursor",
    "CURSOR",
    "Where to go on, as the answer before said it",
);

pub const LIST: Action = Action {
    name: "list",
    about: "Lists the records of one kind by name, 50 at a time.",
    more: "If there are more, the answer has a cursor.",
    arguments: &[KIND, CURSOR],
    in_workspace: true,
    operations: &["listRecords"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows one record with its version.",
    more: "",
    arguments: &[RECORD],
    in_workspace: true,
    operations: &["readRecords"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(show(work))),
};

pub const ADD: Action = Action {
    name: "add",
    about: "Adds a record.",
    more: "An email address belongs to one contact. If it is taken, the answer names that one.",
    arguments: &[
        KIND,
        Argument::text("name", "NAME", "The first word is the first name")
            .needed(Need::Without("email")),
        Argument::new(
            "email",
            "ADDRESS",
            Kind::Texts,
            "Email addresses. The first one is the main one",
        ),
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: Some("record list contact"),
    run: Run::Everywhere(|work| Box::pin(add(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes a record and says what it replaced.",
    more: "Always give the {version} that you read. If someone changed the same field since, \
           nothing is saved and you get both values. Changes to other fields stay.",
    arguments: &[
        RECORD,
        Argument::new(
            "version",
            "NUMBER",
            Kind::Number,
            "The version from which you decided this",
        ),
        Argument::text("name", "NAME", "The first word is the first name"),
        Argument::new("add_email", "ADDRESS", Kind::Texts, "Addresses to add"),
        Argument::new(
            "remove_email",
            "ADDRESS",
            Kind::Texts,
            "Addresses to remove",
        ),
        Argument::text(
            "main_email",
            "ADDRESS",
            "Which of its addresses to write to",
        ),
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: Some("record list contact"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

pub const HISTORY: Action = Action {
    name: "history",
    about: "Lists who changed a record, when and what was there before.",
    more: "The newest come first, 50 at a time. If there are more, the answer has a cursor. What \
           an agent did in one go has the same run.",
    arguments: &[RECORD, CURSOR],
    in_workspace: true,
    operations: &["recordHistory"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(history(work))),
};

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let input = json!({
        "workspace": place.context, "kind": work.text("kind"), "cursor": work.text("cursor"),
    });
    let mut list = work.call("listRecords", input).await?;
    Ok(json!({
        "workspace": place.shown,
        "kind": work.text("kind"),
        "count": list["count"],
        "records": list["records"].take(),
        "cursor": list["next"].take(),
    }))
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let record = read(work, &place, None).await?;
    Ok(json!({ "workspace": place.shown, "record": record }))
}

/// The record that was named, as it is now or was at a version.
async fn read(work: &mut Work<'_>, place: &Place, version: Option<u64>) -> Result<Value, Outcome> {
    let input = json!({
        "workspace": place.context, "ids": [work.text("record")], "version": version,
    });
    let mut found = work.look("readRecords", input).await?;
    let record = found["records"].get_mut(0).map(Value::take);
    record.ok_or_else(|| nowhere(work).into())
}

fn nowhere(work: &Work<'_>) -> Problem {
    let message = "This workspace has no record with this ID.";
    let next = work.said("{record list} shows those that there are.");
    Problem::new("no_record", message, next)
}

/// The first name and what comes behind it.
fn split(name: &str) -> (&str, &str) {
    let name = name.trim();
    let (first, last) = name.split_once(char::is_whitespace).unwrap_or((name, ""));
    (first, last.trim())
}

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let (first, last) = split(work.text("name").unwrap_or_default());
    let emails = work.texts("email");
    let record = json!({
        "kind": work.text("kind"),
        "add": {
            "first_name": first, "last_name": last, "emails": emails, "main_email": emails.first(),
        },
    });
    let place = work.workspace().await?;
    let saved = save(work, &place, &record).await?;
    let mut answer = json!({ "workspace": place.shown, "record": saved });
    answer["record"]["name"] = format!("{first} {last}").trim().into();
    // A new record replaces nothing.
    if let Some(record) = answer["record"].as_object_mut() {
        record.remove("replaced");
    }
    Ok(answer)
}

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let given = |name: &str| work.text(name).is_some() || !work.texts(name).is_empty();
    if !["name", "add_email", "remove_email", "main_email"]
        .into_iter()
        .any(given)
    {
        let next = "Add {name}, {add_email}, {remove_email} or {main_email} with its new value.";
        let message = "It is not clear what to change.";
        return Err(Problem::new("usage", message, work.said(next)).into());
    }
    let place = work.workspace().await?;
    let before = read(work, &place, work.number("version")).await?;
    let record = json!({
        "kind": before["kind"], "id": before["id"], "edit": edits(work, &before),
    });
    let mut saved = save(work, &place, &record).await?;
    let replaced = saved["replaced"].take();
    if let Some(saved) = saved.as_object_mut() {
        saved.remove("replaced");
    }
    Ok(json!({
        "workspace": place.shown,
        "record": saved,
        // What it was called when this was decided.
        "was": { "name": before["name"] },
        "replaced": replaced,
    }))
}

/// Each field with what it said and what it should say.
fn edits(work: &Work<'_>, before: &Value) -> Vec<Value> {
    let mut edits = Vec::new();
    let mut change = |field: &str, saw: &Value, want: Value| {
        edits.push(json!({ "field": field, "saw": saw, "want": want }));
    };
    if let Some(name) = work.text("name") {
        let (first, last) = split(name);
        let parts = [("first_name", first), ("last_name", last)];
        let same = |field: &str, want: &str| text(&before[field]) == want;
        let all_same = parts.iter().all(|(field, want)| same(field, want));
        for (field, want) in parts {
            // Whoever writes the whole name again means only what is different, or that it stays.
            if all_same || !same(field, want) {
                change(field, &before[field], want.into());
            }
        }
    }
    // The same address can be typed in other letters.
    let has = |wanted: &str| {
        let mut all = before["emails"].as_array().into_iter().flatten();
        let same = |one: &&Value| text(one).eq_ignore_ascii_case(wanted.trim());
        all.find(same).cloned().unwrap_or_default()
    };
    for email in work.texts("add_email") {
        change("emails", &has(email), email.into());
    }
    for email in work.texts("remove_email") {
        let saw = has(email);
        let saw = if saw.is_null() { email.into() } else { saw };
        change("emails", &saw, Value::Null);
    }
    if let Some(email) = work.text("main_email") {
        change("main_email", &before["main_email"], email.into());
    }
    edits
}

/// Save one record. Gives its ID, its version and what was replaced.
async fn save(work: &mut Work<'_>, place: &Place, record: &Value) -> Result<Value, Outcome> {
    let input = json!({ "workspace": place.context, "records": [record] });
    match work.call("saveRecords", input).await {
        Ok(mut saved) => Ok(saved["records"][0].take()),
        Err(refused) => Err(explained(work, refused)),
    }
}

/// Say what is in the way. It is only about one record, so the first problem says it best, and all
/// of them are in the answer.
fn explained(work: &Work<'_>, outcome: Outcome) -> Outcome {
    let Outcome::Refused {
        reason,
        status,
        message,
        next,
        more,
    } = outcome
    else {
        return outcome;
    };
    let problem = more.get("problems").and_then(|all| all.get(0));
    let said = problem.and_then(|problem| {
        Some(match text(&problem["reason"]) {
            "changed" => (
                "Someone changed this meanwhile, so nothing was saved.",
                "The answer has both values. Look at the record again with {record show}, then \
                 decide.",
            ),
            "taken" => (
                "Another record has this address, so nothing was saved.",
                "The answer names that record. Look at it with {record show}, because it may be the \
                 same one.",
            ),
            "missing" => (
                "This record is not there any more.",
                "{record list} shows those that there are.",
            ),
            "invalid" => (
                "One of these values cannot be saved, so nothing was saved.",
                "The answer says which. A name has up to 200 characters, a contact up to 20 \
                 addresses, and its main address is one of them.",
            ),
            _ => return None,
        })
    });
    let said = said.map(|(message, next)| (message.to_owned(), work.said(next)));
    let (message, next) = said.unwrap_or((message, next));
    Outcome::Refused {
        reason,
        status,
        message,
        next,
        more,
    }
}

async fn history(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let input = json!({
        "workspace": place.context, "id": work.text("record"), "cursor": work.text("cursor"),
    });
    let mut told = work.call("recordHistory", input).await?;
    if told["entries"].as_array().is_none_or(Vec::is_empty) && work.text("cursor").is_none() {
        return Err(nowhere(work).into());
    }
    Ok(json!({
        "workspace": place.shown,
        "record": { "id": work.text("record") },
        "entries": told["entries"].take(),
        "cursor": told["next"].take(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_has_its_first_word_first() {
        for (name, parts) in [
            ("Nora Lind", ("Nora", "Lind")),
            (" Nora  van der Berg ", ("Nora", "van der Berg")),
            ("Nora", ("Nora", "")),
            ("", ("", "")),
        ] {
            assert_eq!(split(name), parts);
        }
    }
}
