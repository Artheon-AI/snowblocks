//! Sends changes to the API, and says with names what is in the way when it refuses them.
use std::collections::{BTreeSet, HashSet};

use serde_json::{Value, json};

use super::changes::PART;
use super::condition::is_day;
use super::names::{Names, all, offered};
use super::read;
use crate::outcome::Outcome;
use crate::person;
use crate::text;
use crate::work::{Place, Work};

pub(super) async fn save(
    work: &mut Work<'_>,
    place: &Place,
    names: &mut Names<'_>,
    records: Vec<Value>,
) -> Result<Value, Outcome> {
    let input = json!({ "workspace": place.context, "records": records });
    let saved = save_with(work, place, names, "saveRecords", input).await?;
    // The change is already saved even if we cannot read the new names.
    let changed = records
        .iter()
        .filter(|record| adds_choice(record))
        .map(|record| text(&record["kind"]))
        .collect::<BTreeSet<_>>();
    for kind in changed {
        let _ = names.read_fields(work, kind, false).await;
    }
    Ok(saved)
}

fn adds_choice(value: &Value) -> bool {
    match value {
        Value::Array(values) => values.iter().any(adds_choice),
        Value::Object(parts) => value["new"].is_string() || parts.values().any(adds_choice),
        _ => false,
    }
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
            let said = said.map(|(message, next)| (message, work.said(&next)));
            if lacks_a_reason(&problems[0]) {
                let reasons = names.field("deal", "lost_because").into_iter();
                let reasons = reasons.flat_map(offered);
                let reasons = reasons.map(|one| json!({ "name": one["name"] }));
                more.insert("choices".to_owned(), reasons.collect());
            }
            if problems[0]["reason"] == "removed" {
                let left = gone_from(names, &problems[0]).into_iter();
                let left = left.flat_map(offered);
                let left = left.map(|one| json!({ "name": one["name"] }));
                more.insert("choices".to_owned(), left.collect());
            }
            if problems[0]["reason"] == "only_reads"
                && let Some(those) = names.who_can_edit()
            {
                more.insert("choices".to_owned(), those);
            }
            let (message, next) = said.unwrap_or((message, next));
            if !problems.is_null() {
                more.insert("problems".to_owned(), with_names(names, &problems));
                let kinds: BTreeSet<_> = all(&problems)
                    .iter()
                    .map(|one| text(&one["kind"]))
                    .collect();
                let labels = kinds
                    .into_iter()
                    .flat_map(|kind| all(&names.labels(kind)).to_vec());
                more.insert("labels".to_owned(), labels.collect());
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
        if said["changed"].is_object() && said["changed"]["person"].is_null() {
            said["changed"]["person"] = person::snowblocks();
        }
        for part in ["saw", "want", "saved"] {
            said[part] = names.said(text(&one["kind"]), text(&one["field"]), &one[part]);
        }
        said
    };
    all(problems).iter().map(translated).collect()
}

/// Such as `EUR, GBP and USD`.
fn currencies(known: &[Value]) -> String {
    let known: Vec<_> = known.iter().map(text).collect();
    match &*known {
        [all @ .., last] if !all.is_empty() => format!("{} and {last}", all.join(", ")),
        all => all.concat(),
    }
}

/// Whether somebody loses a deal and does not say why.
fn lacks_a_reason(problem: &Value) -> bool {
    problem["kind"] == "deal"
        && problem["field"] == "lost_because"
        && problem["reason"] == "invalid"
        && problem["want"].is_null()
}

/// What a deal says only while it is open, or only once it is closed.
fn about_the_end(problem: &Value) -> Option<(&'static str, &'static str)> {
    let is = (text(&problem["kind"]), text(&problem["reason"]));
    if is != ("deal", "invalid") {
        return None;
    }
    // Something that is no day at all is another problem.
    let day = problem["want"].is_null() || is_day(text(&problem["want"]));
    Some(match text(&problem["field"]) {
        "stage" if problem["want"].is_null() => (
            "An open deal always has a stage, so nothing was saved.",
            "Choose the one that it goes to.",
        ),
        "lost_because" if lacks_a_reason(problem) => (
            "A lost deal needs a reason, so nothing was saved.",
            "Give one of these as lost_because.",
        ),
        "lost_because" | "lost_note" => (
            "Only a lost deal says why it was lost, so nothing was saved.",
            "Give it together with the stage LOST, or leave it out.",
        ),
        "try_again_on" if day => (
            "Only a lost deal has a day to try again, so nothing was saved.",
            "Give it together with the stage LOST. An open deal can be paused with paused_until.",
        ),
        "paused_until" if day => (
            "Only an open deal can be paused, and until tomorrow or later, so nothing was saved.",
            "Give a later day, or leave it out for a deal that is closed.",
        ),
        "closed" if day => (
            "Closed is the day on which a deal was won or lost, so nothing was saved.",
            "A closed deal always has one, and it is today or earlier. An open deal has none.",
        ),
        _ => return None,
    })
}

/// The field or the part of a link that wants an option which is gone.
fn gone_from<'a>(names: &'a Names<'_>, problem: &Value) -> Option<&'a Value> {
    let field = names.field(text(&problem["kind"]), text(&problem["field"]))?;
    let mut parts = all(&field["parts"]).iter();
    let wants = |part: &&Value| {
        let want = &problem["want"][text(&part["called"])];
        let mut options = all(&part["options"]).iter();
        options.any(|one| one["id"] == *want && one["removed"] == true)
    };
    Some(parts.find(wants).unwrap_or(field))
}

/// Name Lost as the team does, which can call it something else.
fn with_lost(names: &Names<'_>, (message, next): (&str, &str)) -> (String, String) {
    let options = names.field("deal", "stage").into_iter().flat_map(offered);
    let mut lost = options.filter(|one| one["means"] == "lost");
    let lost = lost.next().map_or("Lost", |one| text(&one["name"]));
    (message.to_owned(), next.replace("LOST", lost))
}

fn unknown_currency(field: Option<&Value>, problem: &Value) -> Option<(String, String)> {
    let currency = &problem["want"]["currency"];
    if field.is_some_and(|one| one["own_type"] == "money")
        && currency.is_string()
        && problem["reason"] == "invalid"
    {
        return Some((
            "This amount cannot change currency.".to_owned(),
            "Leave the currency out. A new amount uses the workspace currency.".to_owned(),
        ));
    }
    let known = field.map_or(&[][..], |field| all(&field["currencies"]));
    if currency.is_string() && !known.contains(currency) {
        return Some((
            format!(
                "This workspace has amounts in {} only, so nothing was saved.",
                currencies(known)
            ),
            "Write the amount in one of its currencies. The Owner and Admins add another one with \
             {crm edit}."
                .to_owned(),
        ));
    }
    None
}

/// A list that is longer than its field takes.
fn too_many(problem: &Value, field: &Value) -> (String, String) {
    let (kind, what) = (text(&problem["kind"]), text(&field["name"]).to_lowercase());
    (
        format!(
            "A {kind} has up to {} {what}, so nothing was saved.",
            field["most"]
        ),
        "Leave some of them out.".to_owned(),
    )
}

/// Say what is in the way. The first problem says it best, and all of them are in the answer.
fn said_about(names: &Names<'_>, problem: &Value) -> Option<(String, String)> {
    if let Some(message) = problem["message"].as_str() {
        return Some((
            message.to_owned(),
            "Shorten the text and try again.".to_owned(),
        ));
    }
    let field = names.field(text(&problem["kind"]), text(&problem["field"]));
    let is = field.map_or("", |field| text(&field["type"]));
    if (text(&problem["reason"]), is) == ("missing", "link") {
        let kind = field.map_or("", |field| text(&field["kind"]));
        return Some((
            format!(
                "The {kind} that a field names is not here or in the trash, so nothing was saved."
            ),
            "The answer says which field. Name another one there.".to_owned(),
        ));
    }
    if text(&problem["reason"]) == "removed" {
        let of = gone_from(names, problem)?;
        let what = match text(&of["field"]) {
            "lost_because" => "reason".to_owned(),
            _ => text(&of["name"]).to_lowercase(),
        };
        return Some((
            format!("This {what} was removed, so nothing was saved."),
            "Choose another one.".to_owned(),
        ));
    }
    if text(&problem["reason"]) == "too_many" {
        return Some(too_many(problem, field?));
    }
    if is == "money"
        && let Some(said) = unknown_currency(field, problem)
    {
        return Some(said);
    }
    if let Some(said) = about_the_end(problem) {
        return Some(with_lost(names, said));
    }
    let (message, next) = match (text(&problem["reason"]), is) {
        // No save leaves out the field that changed.
        ("changed", "") if problem["field"].is_null() || problem["field"] == "" => (
            "Something else would go by now than you were shown, so nothing was erased.",
            "Run this again to see what goes.",
        ),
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
        ("only_reads", _) => (
            "A Viewer cannot be given this, so nothing was saved.",
            "Choose somebody who can edit. The Owner and Admins can also give them that role with \
             {member role}.",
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
        ("invalid", "money") => (
            "Not an amount, so nothing was saved.",
            "The answer says which. {record fields} says how to write it.",
        ),
        ("invalid", "") if problem["kind"] == "contact" && problem["field"] == "name" => (
            "This contact cannot be saved, so nothing was saved.",
            "It needs a name or an email address, and a name has up to 200 characters.",
        ),
        ("invalid", "link") if problem["kind"] == "deal" && problem["want"].is_null() => (
            "A deal is about somebody, so nothing was saved.",
            "Choose a company or a contact.",
        ),
        ("invalid", _) => (
            "One of these values cannot be saved, so nothing was saved.",
            "The answer says which. {record fields} says what each field takes.",
        ),
        _ => return None,
    };
    Some((message.to_owned(), next.to_owned()))
}
