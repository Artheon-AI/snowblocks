//! The group `record`: what native blocks keep, such as contacts. One group is for all kinds, so
//! that an agent does not read the same descriptions for each.
//!
//! The API saves a field only if it still says what someone saw. So a change reads the record
//! first, and `version` lets it be decided from what was read before.
mod changes;
mod names;
mod page;
mod trash;

use std::collections::BTreeSet;

use serde_json::{Value, json};

use self::changes::{replaced, without_made};
use self::names::{Names, all};
use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{MEMBERS, Place, Work};

const EDITORS: &str = "Only the Owner, Admins and Editors of a workspace can change its records.";
const ERASERS: &str = "Only the Owner and Admins of a workspace can erase records for good.";

/// Every kind of record that the API has.
const KINDS: &[&str] = &["contact", "company"];

pub const GROUP: Group = Group {
    name: "record",
    about: "Lists, adds, changes, deletes and brings back the records of a workspace: contacts and companies.",
    actions: &[
        LIST, SHOW, ADD, EDIT, REMOVE, RESTORE, UNDO, ERASE, HISTORY, FIELDS,
    ],
    refusals: &[
        Refusal {
            reason: "records_refused",
            message: "This does not fit what is saved, so nothing was saved.",
            next: "The answer says what is in the way. Look at it, then decide.",
        },
        Refusal {
            reason: "change_unknown",
            message: "This workspace has no change and no run with this ID.",
            next: "{record history} has the id and the run of each change.",
        },
        Refusal {
            reason: "operation_reused",
            message: "This operation ID stands for another change already.",
            next: "Run it again without the ID.",
        },
    ],
};

const KIND: Argument =
    Argument::new("kind", "KIND", Kind::Choice(KINDS), "Which records").needed(Need::Required);
const CURSOR: Argument = Argument::text("cursor", "CURSOR", "From the last answer");

pub const LIST: Action = Action {
    name: "list",
    about: "Lists the records of one kind by name, 50 at a time, then a cursor.",
    more: "",
    arguments: &[KIND, Argument::flag("trash", "The trash instead"), CURSOR],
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
    arguments: &[
        Argument::text("record", "ID", "Its ID, or the link of its page").needed(Need::Required),
    ],
    in_workspace: true,
    operations: &["readRecords"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(show(work))),
};

pub const ADD: Action = Action {
    name: "add",
    about: "Adds up to 500 records of one kind.",
    more: "{record fields} says what they can have. Options, people and companies go by name. A \
           contact is linked to the company of its email address, and creates it if it is new. \
           similar names records that may be the same.",
    arguments: &[
        KIND,
        Argument::new(
            "records",
            "FIELD=VALUE",
            Kind::Records(&[]),
            "Each with its fields, such as name and emails",
        )
        .needed(Need::Required),
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(changes::add(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes records and says what it replaced.",
    more: "Always give the version that you read. If someone changed the same field since, \
           nothing is saved and you get both values. Changes to other fields stay.",
    arguments: &[Argument::new(
        "records",
        "FIELD=VALUE",
        Kind::Records(&[
            Argument::text("id", "ID", "Its ID").needed(Need::Required),
            Argument::new("version", "NUMBER", Kind::Number, "The one you read"),
            Argument::new(
                "set",
                "",
                Kind::Fields,
                "Fields with one value. Null empties one",
            ),
            Argument::new(
                "add",
                "",
                Kind::Fields,
                "Lists for fields with several values",
            ),
            Argument::new("remove", "", Kind::Fields, "The same, to take away"),
        ]),
        "Up to 500",
    )
    .needed(Need::Required)],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(changes::edit(work))),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Moves up to 500 records to the trash.",
    more: "",
    arguments: &[Argument::new("records", "ID", Kind::Texts, "Their IDs").needed(Need::Required)],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Removes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(changes::moved(work, true))),
};

pub const RESTORE: Action = Action {
    name: "restore",
    about: "Brings up to 500 records back from the trash.",
    more: "",
    arguments: &[Argument::new("records", "ID", Kind::Texts, "Their IDs").needed(Need::Required)],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(trash::restore(work))),
};

pub const UNDO: Action = Action {
    name: "undo",
    about: "Takes back a change or a run.",
    more: "{record history} has the IDs. stayed is what others changed since. An undo can be \
           undone.",
    arguments: &[
        Argument::text("id", "ID", "Of a change or run").needed(Need::Required),
        Argument::text("undo", "UNDO", "To go on with one"),
    ],
    in_workspace: true,
    operations: &["undoRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(trash::undo(work))),
};

pub const ERASE: Action = Action {
    name: "erase",
    about: "Erases up to 500 records in the trash for good.",
    more: "Everything that the history says about them goes as well. The server does this by itself \
           after 30 days.",
    arguments: &[Argument::new("records", "ID", Kind::Texts, "Their IDs").needed(Need::Required)],
    in_workspace: true,
    operations: &["eraseRecords"],
    effect: Effect::CannotBeUndone,
    who: ERASERS,
    look: None,
    run: Run::ByAPerson(
        |work| Box::pin(trash::erase(work)),
        "What an agent reads can mislead it, and nobody could take this back. What is in the trash \
         goes by itself after 30 days.",
    ),
};

pub const HISTORY: Action = Action {
    name: "history",
    about: "Lists who changed something, when and what was there before.",
    more: "The newest first, 25 at a time, then a cursor. What an agent did in one go has one \
           run. A company has what happened to its contacts as well.",
    arguments: &[
        Argument::text("record", "ID", "Of a record or run. Else all changes"),
        CURSOR,
    ],
    in_workspace: true,
    operations: &["recordHistory"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(history(work))),
};

pub const FIELDS: Action = Action {
    name: "fields",
    about: "Lists the fields of one kind, also those that your team added.",
    more: "",
    arguments: &[KIND],
    in_workspace: true,
    operations: &["describeFields"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(fields(work))),
};

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let kind = work.text("kind").unwrap_or_default();
    let trash = work.given("trash") == &json!(true);
    let input = json!({
        "workspace": place.context, "kind": kind, "cursor": work.text("cursor"), "trash": trash,
    });
    let mut list = work.call("listRecords", input).await?;
    let mut names = Names::new(&place);
    names.learn(&list);
    names.describe(work, kind).await?;
    let records = all(&list["records"]).iter();
    let records: Vec<_> = records.map(|one| without_made(&names, one)).collect();
    Ok(json!({
        "workspace": place.shown,
        "kind": kind,
        "trash": trash,
        "count": list["count"],
        "records": records,
        "cursor": list["next"].take(),
    }))
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let given = work.text("record").unwrap_or_default();
    let (id, kind) = page::meant(work, &place, given)?;
    let found = read(work, &place, &[&id.into()], None).await?;
    let record = all(&found["records"]).first();
    let record = record.filter(|one| kind.is_none_or(|kind| one["kind"] == kind));
    let record = record.ok_or_else(|| nowhere(work))?;
    let mut names = Names::new(&place);
    names.learn(&found);
    names.describe(work, text(&record["kind"])).await?;
    Ok(json!({
        "workspace": place.shown,
        "record": names.record(record),
        "labels": names.labels(text(&record["kind"])),
    }))
}

/// These records as they are now or were at a version, with the names of those that they name.
async fn read(
    work: &mut Work<'_>,
    place: &Place,
    ids: &[&Value],
    version: Option<u64>,
) -> Result<Value, Outcome> {
    let input = json!({ "workspace": place.context, "ids": ids, "version": version });
    work.look("readRecords", input).await
}

fn nowhere(work: &Work<'_>) -> Problem {
    let message = "This workspace has no record with this ID.";
    let next = work.said("{record list} shows those that there are.");
    Problem::new("no_record", message, next)
}

async fn history(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let id = work.given("record");
    let input = json!({
        "workspace": place.context, "id": id, "cursor": work.text("cursor"),
    });
    let mut told = work.call("recordHistory", input).await?;
    if all(&told["entries"]).is_empty() && !id.is_null() && work.text("cursor").is_none() {
        return Err(nowhere(work).into());
    }
    let mut names = Names::new(&place);
    names.learn(&told);
    let mut entries = told["entries"].take();
    let kinds = all(&entries).iter().map(|entry| text(&entry["kind"]));
    let kinds: BTreeSet<_> = kinds
        .filter(|kind| !kind.is_empty())
        .map(String::from)
        .collect();
    for kind in &kinds {
        names.describe(work, kind).await?;
    }
    for entry in entries.as_array_mut().into_iter().flatten() {
        if entry["entry"] == "change" {
            entry["fields"] = replaced(&names, text(&entry["kind"]), &entry["fields"]);
            // Most entries are about the record that was asked for.
            let (kind, about) = (entry["kind"].take(), entry["record_id"].take());
            if about != *id {
                entry["record"] = names.name_of(&about);
                entry["record"]["kind"] = kind;
            }
        }
        for one in entry["records"].as_array_mut().into_iter().flatten() {
            one["name"] = names.name_of(&one["id"])["name"].take();
        }
        // Only the few that were taken back say so.
        let Some(entry) = entry.as_object_mut() else {
            continue;
        };
        entry.retain(|key, value| !value.is_null() || !["kind", "record_id"].contains(&&**key));
        if entry.remove("in_force") == Some(false.into()) {
            entry.insert("taken_back".to_owned(), true.into());
        }
    }
    Ok(json!({
        "workspace": place.shown,
        "record": { "id": id },
        "entries": entries,
        "cursor": told["next"].take(),
        "labels": kinds.iter().flat_map(|kind| all(&names.labels(kind)).to_vec()).collect::<Vec<_>>(),
    }))
}

async fn fields(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let kind = work.text("kind").unwrap_or_default();
    let mut names = Names::new(&place);
    names.describe(work, kind).await?;
    let mut fields: Vec<_> = names
        .fields(kind)
        .iter()
        .map(|one| told(work, one))
        .collect();
    if names.splits(kind) {
        let about = "The first word is the first name, and the rest is the last name";
        fields.insert(
            0,
            json!({ "field": "name", "name": "Name", "type": "text", "about": about }),
        );
    }
    Ok(json!({ "workspace": place.shown, "kind": kind, "fields": fields }))
}

/// A field with what somebody has to know who writes it.
fn told(work: &Work<'_>, field: &Value) -> Value {
    let mut said = field.clone();
    let about = match text(&field["type"]) {
        "choice" => {
            let options = all(&field["options"]).iter().map(|one| one["name"].clone());
            said["options"] = options.collect();
            ""
        }
        _ if field["made"] == true => "",
        "date" => "Such as 2026-12-27",
        "person" => "A username. {member list} has them",
        "link" => "A name or an ID, or JSON with company and job_title",
        "domain" => "Such as berg.example, but none that many share",
        _ => "",
    };
    if !about.is_empty() {
        said["about"] = work.said(about).into();
    }
    said
}
