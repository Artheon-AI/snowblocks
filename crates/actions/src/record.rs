//! The group `record`: what native blocks keep, such as contacts. One group is for all kinds, so
//! that an agent does not read the same descriptions for each.
//!
//! The API saves a field only if it still says what someone saw. So a change reads the record
//! first, and `version` lets it be decided from what was read before.
mod change;
pub(crate) mod changes;
pub use change::CHANGE;
mod condition;
mod days;
mod fields;
pub(crate) mod find;
pub(crate) mod names;
pub mod note;
mod page;
mod paths;
mod save;
pub mod task;
mod trash;

pub use self::names::called;

use std::collections::BTreeSet;

use serde_json::{Value, json};

use self::changes::{replaced, without_made};
use self::condition::Condition;
use self::names::{Names, all};
use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::native_blocks::pipeline::option::sentence_about;
use crate::outcome::{Outcome, Problem};
use crate::person;
use crate::text;
use crate::work::{MEMBERS, Place, Work};

const EDITORS: &str = "Only the Owner, Admins and Editors of a workspace can change its records.";
const ERASERS: &str = "Only the Owner and Admins of a workspace can erase records for good.";

/// Every kind of record that the API has.
const KINDS: &[&str] = &["contact", "company", "deal", "task", "note", "file"];

pub const GROUP: Group = Group {
    name: "record",
    about: "Work with contacts, companies, deals, tasks, notes and files.",
    actions: &[
        LIST, SHOW, ADD, EDIT, CHANGE, REMOVE, RESTORE, UNDO, ERASE, HISTORY, FIELDS,
    ],
    refusals: &[
        Refusal {
            reason: "count_changed",
            message: "The number of records differs or was missing. Nothing was changed.",
            next: "Check {record list}, then give the exact count.",
        },
        Refusal {
            reason: "records_refused",
            message: "This does not fit what is saved, so nothing was saved.",
            next: "The answer says what is in the way. Look at it, then decide.",
        },
        Refusal {
            reason: "change_unknown",
            message: "This workspace has no change and no run with this ID that can be taken back.",
            next: "{record history} has the id and the run of each change.",
        },
        Refusal {
            reason: "operation_reused",
            message: "This operation ID stands for another change already.",
            next: "Run it again without the ID.",
        },
        Refusal {
            reason: "options_for_admins",
            message: "Only the Owner and Admins can change the options of built-in fields.",
            next: "Ask one of them. Nothing was changed.",
        },
    ],
};

const KIND: Argument =
    Argument::new("kind", "KIND", Kind::Choice(KINDS), "").needed(Need::Required);
pub(crate) const ANY: Argument = Argument::new(
    "any",
    "CONDITION",
    Kind::Texts,
    "Beside where. One of these is enough",
);
const CURSOR: Argument = Argument::text("cursor", "CURSOR", "From the last answer");

pub const LIST: Action = Action {
    name: "list",
    about: "Lists 50 records per page.",
    more: "Operators in {record fields}. Use company.status or company.Tier on contacts and deals, \
           contacts.location on deals. One matching contact is enough, is not and is empty require none. \
           They cannot sort or group. Full notes in {record show}.",
    arguments: &[
        KIND,
        Argument::text(
            "search",
            "WORDS",
            "Names, addresses, phones, websites, links and note text",
        ),
        Argument::new(
            "where",
            "CONDITION",
            Kind::Texts,
            "All must fit. E.g. owner is not nora (or has none), stage is Won or Lost, \
             phones is empty, value more than 18k, due before today, created_at in the last 30 days",
        ),
        ANY,
        Argument::text("sort", "FIELD", "Such as status, created_at desc"),
        Argument::text("group", "FIELD", "List groups with counts"),
        Argument::new("sum", "FIELD", Kind::Texts, "Fields to total per group"),
        Argument::text(
            "within",
            "VALUE",
            "List rows of this group, empty text for none",
        ),
        Argument::flag("trash", "The trash instead"),
        CURSOR,
    ],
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
        Argument::text(
            "record",
            "ID",
            "Its ID, link, name, email address, domain or number",
        )
        .needed(Need::Required),
        Argument::new("version", "NUMBER", Kind::Number, "From history"),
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
    more: "See {record fields}. Use names or new_company and new_contact. Add a choice with new:NAME. Email can add a company. \
           also lists additions, similar possible duplicates. Deals need a company or contact and \
           can take its name. E.g. 1,500 + 600/month for 24 months. Tasks take title, due, owner \
           (no Viewers), about. Notes take title, text, about. In text @[contact:ID] mentions one. Days take YYYY-MM-DD, today, tomorrow or a weekday.",
    arguments: &[
        KIND,
        Argument::new(
            "records",
            "FIELD=VALUE",
            Kind::Records(&[]),
            "Such as name and emails",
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
    about: "Edits records, returning old values.",
    more: "Give version read (required for note text). Disputed lines stay saved (conflicts). \
           Other conflicts refuse all. Put new_company and new_contact under set. Add a choice with new:NAME. Stage wins, loses \
           (needs lost_because) or reopens. Wins can make customers.",
    arguments: &[Argument::new(
        "records",
        "FIELD=VALUE",
        Kind::Records(&[
            Argument::text("id", "ID", "Its ID, name or address").needed(Need::Required),
            Argument::new("version", "NUMBER", Kind::Number, "The one you read"),
            Argument::new("set", "", Kind::Fields, "Single values. Null clears"),
            Argument::new("add", "", Kind::Fields, "Lists of values to add"),
            Argument::new("remove", "", Kind::Fields, "Lists to remove"),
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
    about: "Moves up to 500 records to the trash for 30 days.",
    more: "",
    arguments: &[Argument::new("records", "ID", Kind::Texts, "Their IDs").needed(Need::Required)],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Removes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(trash::moved(work, true))),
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
    more: "{record history} has the ID of each change. stayed is \
           what others changed since or still holds. An undo can be undone.",
    arguments: &[
        Argument::text(
            "id",
            "ID",
            "Of a change or run. Without it, your latest change",
        ),
        Argument::text("record", "ID", "Only this record of a run"),
        Argument::text("field", "FIELD", "Only this field there"),
        Argument::text("undo", "UNDO", "From the last answer, until left is 0"),
    ],
    in_workspace: true,
    operations: &["undoRecords"],
    effect: Effect::Changes,
    who: "Only the Owner, Admins and Editors of a workspace can take changes back. Only the Owner \
          and Admins can take back what was handed over when somebody left.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(trash::undo(work))),
};

pub const ERASE: Action = Action {
    name: "erase",
    about: "Erases up to 500 records in the trash for good.",
    more: "Everything that the history says about them goes as well. The server does this by itself \
           after 30 days. Before confirming, check the separate list of full names, email addresses, \
           phone numbers and profile links in tasks, notes, \
           file names, deals and their losses, company names and descriptions, and job titles. \
           What you leave there stays.",
    arguments: &[Argument::new("records", "ID", Kind::Texts, "Their IDs").needed(Need::Required)],
    in_workspace: true,
    operations: &["findMentions", "eraseRecords"],
    effect: Effect::CannotBeUndone,
    who: ERASERS,
    look: None,
    run: Run::ByAPerson(
        |work| Box::pin(trash::erase(work)),
        "the Trash",
        "What an agent reads can mislead it, and nobody could take this back. What is in the trash \
         goes by itself after 30 days.",
    ),
};

pub const HISTORY: Action = Action {
    name: "history",
    about: "Activity and past values, newest first.",
    more: "25 per page. A company includes its contacts and deals. Runs group agent changes less than 10 minutes apart.",
    arguments: &[
        Argument::text("record", "ID", "Record, change or run. Else all"),
        Argument::new(
            "show",
            "KIND",
            Kind::Choice(&["change", "note", "task", "file"]),
            "One kind on a record",
        ),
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
    about: "Lists fields, including your team's.",
    more: "",
    arguments: &[
        KIND,
        Argument::flag("trash", "Only fields in the trash"),
        Argument::flag(
            "counts",
            "Count records with a value in each team field, excluding trash",
        ),
    ],
    in_workspace: true,
    operations: &["describeFields"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(fields::fields(work))),
};

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let kind = work.text("kind").unwrap_or_default();
    let trash = work.given("trash") == &json!(true);
    let mut names = Names::new(&place);
    names.only_asks = true;
    names.describe(work, kind).await?;
    let mut input = asked(work, &mut names, kind).await?;
    input["workspace"] = place.context.clone();
    input["trash"] = trash.into();
    input["worth"] = true.into();
    paths::group(work, &mut names, kind, &mut input).await?;
    let mut list = work.call("listRecords", input).await?;
    names.learn(&list);
    let records = all(&list["records"]).iter();
    let records: Vec<_> = records.map(|one| without_made(&names, one)).collect();
    let mut answer = json!({
        "workspace": place.shown,
        "kind": kind,
        "trash": trash,
        "search": work.text("search"),
        "conditions": work.texts("where"),
        "any": work.texts("any"),
        "sort": work.text("sort"),
        "count": list["count"],
        "records": records,
        "cursor": list["next"].take(),
        "labels": names.labels(kind),
    });
    if let Some(group) = work.text("group") {
        answer["group"] = group.into();
        answer["within"] = work.given("within").clone();
        answer["sum"] = work.texts("sum").into();
        if list["groups"].is_array() {
            answer["groups"] = list["groups"].take();
        }
    }
    names.dated(&list, &mut answer);
    // Not every kind is worth something.
    if list["sums"].is_object() {
        answer["sums"] = list["sums"].take();
    }
    Ok(answer)
}

/// Which records somebody asked for, as the API takes it. Nothing is sent if a part of it cannot be
/// read, so that nobody takes a longer list for the answer.
pub(crate) async fn asked(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    kind: &str,
) -> Result<Value, Outcome> {
    let search = work.text("search");
    let (conditions, any) = (work.texts("where"), work.texts("any"));
    let too_many = |what: &str, most: usize| {
        let message = format!("These are too many {what}.");
        Problem::new("usage", message, format!("Give up to {most}."))
    };
    if conditions.len() + any.len() > condition::MOST {
        return Err(too_many("conditions", condition::MOST).into());
    }
    if search.is_some_and(|search| search.chars().count() > condition::LONGEST) {
        return Err(too_many("letters to search for", condition::LONGEST).into());
    }
    let fields = names.query_fields(work, kind).await?;
    let mut read = Vec::new();
    for given in conditions.iter().chain(&any).copied() {
        let Condition {
            field,
            is,
            value,
            or_empty,
        } = Condition::read(kind, &fields, given)?;
        let about = |outcome: Outcome| outcome.with("condition", given.into());
        // One can be called "Research or Teaching" itself.
        let whole = compared(work, names, &field, &value).await;
        let parts = condition::several(&value).filter(|_| ["is", "is_not"].contains(&is));
        let value = match (whole, parts) {
            (Err(_), Some(parts)) => {
                let mut all = Vec::new();
                for part in &parts {
                    all.push(compared(work, names, &field, part).await.map_err(about)?);
                }
                Value::Array(all)
            }
            (whole, _) => whole.map_err(about)?,
        };
        read.push(
            json!({ "field": field["field"], "is": is, "value": value, "or_empty": or_empty }),
        );
    }
    let any = read.split_off(conditions.len());
    let sort = work.text("sort");
    let sort = sort.map(|given| condition::sort(kind, &fields, given));
    Ok(json!({
        "kind": kind, "cursor": work.text("cursor"), "search": search, "where": read,
        "any": any,
        "sort": sort.transpose()?.unwrap_or_else(|| json!([])),
    }))
}

/// What a condition compares with, as the API takes it.
async fn compared(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    field: &Value,
    value: &Value,
) -> Result<Value, Outcome> {
    if matches!(text(&field["type"]), "date" | "moment")
        && let Some(day) = value.as_str()
        && (!condition::is_period(day) || matches!(day, "today" | "tomorrow"))
    {
        return Ok(names.day(field, value)?);
    }
    // It was read with its operator.
    if field["type"] == "money" {
        return Ok(value.clone());
    }
    let mut value = names.value(work, field, value).await?;
    // A link is another record with what the link says.
    Ok(if value.is_object() {
        value["id"].take()
    } else {
        value
    })
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let given = work.text("record").unwrap_or_default();
    let (id, kind) = find::found(work, &place, KINDS, given).await?;
    let version = work.given("version").as_u64();
    let found = read(work, &place, &[&id.into()], version).await?;
    let record = all(&found["records"]).first();
    if let Some(version) = version
        && record.and_then(|r| r["version"].as_u64()) != Some(version)
    {
        return Err(Problem::new(
            "no_version",
            "This version is unavailable.",
            work.said("Choose a version from {record history}."),
        )
        .into());
    }
    let record = record.filter(|one| kind.is_none_or(|kind| one["kind"] == *kind));
    let record = record.ok_or_else(|| nowhere(work))?;
    let mut names = Names::new(&place);
    names.learn(&found);
    names.describe(work, text(&record["kind"])).await?;
    let mut shown = names.record(record);
    if record["kind"] == "task" && record["added_by"].is_null() {
        shown["added_by"] = person::snowblocks();
    }
    Ok(json!({
        "workspace": place.shown,
        "record": shown,
        "labels": names.labels(text(&record["kind"])),
    }))
}

/// These records as they are now or were at a version, with the names of those that they name.
pub(crate) async fn read(
    work: &mut Work<'_>,
    place: &Place,
    ids: &[&Value],
    version: Option<u64>,
) -> Result<Value, Outcome> {
    let input =
        json!({ "workspace": place.context, "ids": ids, "version": version, "worth": true });
    work.look("readRecords", input).await
}

fn nowhere(work: &Work<'_>) -> Problem {
    let message = "This workspace has no record with this ID.";
    let next = work.said("{record list} shows those that there are.");
    Problem::new("no_record", message, next)
}

async fn history(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let id = match work.text("record") {
        Some(given) => find::found(work, &place, KINDS, given).await?.0.into(),
        None => Value::Null,
    };
    let input = json!({
        "workspace": place.context, "id": id, "cursor": work.text("cursor"), "show":work.text("show"),
    });
    let mut told = work.call("recordHistory", input).await?;
    if all(&told["entries"]).is_empty()
        && told["kind"].is_null()
        && !id.is_null()
        && work.text("cursor").is_none()
    {
        return Err(nowhere(work).into());
    }
    let mut names = Names::new(&place);
    names.learn(&told);
    let mut entries = told["entries"].take();
    let kinds = all(&entries).iter().map(|entry| text(&entry["kind"]));
    let lists = all(&entries)
        .iter()
        .flat_map(|entry| all(&entry["options"]))
        .filter_map(|one| text(&one["list"]).split_once(".own.").map(|(kind, _)| kind));
    let kinds: BTreeSet<_> = kinds
        .chain(lists)
        .filter(|kind| !kind.is_empty())
        .map(String::from)
        .collect();
    for kind in &kinds {
        names.describe(work, kind).await?;
    }
    let mut own_kind = told["kind"].take();
    for entry in entries.as_array_mut().into_iter().flatten() {
        if entry["source"] == "server" && entry["person"].is_null() {
            entry["person"] = person::snowblocks();
        }
        if entry["entry"] == "pointer" {
            entry["name"] = names.name_of(&entry["id"])["name"].take();
            continue;
        }
        if entry["entry"] == "change" {
            entry["fields"] = replaced(&names, text(&entry["kind"]), &entry["fields"]);
            // Most entries are about the record that was asked for.
            let (kind, about) = (entry["kind"].take(), entry["record_id"].take());
            if about == id {
                own_kind = kind;
            } else {
                entry["record"] = names.name_of(&about);
                entry["record"]["kind"] = kind;
            }
        }
        for one in entry["records"].as_array_mut().into_iter().flatten() {
            one["name"] = names.name_of(&one["id"])["name"].take();
        }
        let count = entry["count"].as_i64();
        if let Some(options) = entry["options"].as_array() {
            entry["options"] = options
                .iter()
                .map(|one| {
                    let field = text(&one["list"])
                        .split_once('.')
                        .and_then(|(kind, key)| names.field(kind, key))
                        .and_then(|of| of["name"].as_str());
                    sentence_about(one, count, field)
                })
                .collect();
        }
        // Only the few that were taken back say so.
        let Some(entry) = entry.as_object_mut() else {
            continue;
        };
        let few = ["kind", "record_id", "stayed", "of_run"];
        entry.retain(|key, value| !value.is_null() || !few.contains(&&**key));
        if entry.remove("in_force") == Some(false.into()) {
            entry.insert("taken_back".to_owned(), true.into());
        }
    }
    Ok(json!({
        "workspace": place.shown,
        "record": { "id": id, "kind": own_kind },
        "entries": entries,
        "cursor": told["next"].take(),
        "older":told["older"].take(), "available":told["available"].take(), "show":work.text("show"),
        "labels": kinds.iter().flat_map(|kind| all(&names.labels(kind)).to_vec()).collect::<Vec<_>>(),
    }))
}
