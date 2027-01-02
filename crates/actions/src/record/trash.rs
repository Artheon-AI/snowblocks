//! Takes changes back, moves records to the trash and back, and erases them for good.
use std::collections::HashSet;

use serde_json::{Value, json};

use super::changes::{PART, records};
use super::names::{Names, all, called};
use super::save::{save, save_with};
use super::{nowhere, read};
use crate::client::Risk;
use crate::lookup::is_id;
use crate::native_blocks::pipeline::option::{sentence, stayed};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::Work;

/// So many of those that go are named before somebody confirms it.
const MOST_NAMED: usize = 5;

fn reason(said: &mut Value, one: &Value) {
    said["because"] = one["because"].clone();
    if let Some(why) = one["why"].as_str() {
        said["why"] = why.into();
    }
    if one["because"] == "holds" {
        said["why"] = STILL_WON.into();
    }
}

async fn requested(work: &mut Work<'_>, place: &crate::work::Place) -> Result<Value, Outcome> {
    let latest;
    let id = if work.given("id").is_null()
        && ["undo", "record", "field"]
            .iter()
            .all(|key| work.text(key).is_none())
    {
        latest = work
            .call(
                "recordHistory",
                json!({"workspace":place.context,"mine":true}),
            )
            .await?;
        let first = &latest["entries"][0];
        if first.is_null() {
            return Err(Problem::new(
                "change_unknown",
                "You have no changes to undo here.",
                "Check the workspace.",
            )
            .into());
        }
        if first["run"].is_string() {
            &first["run"]
        } else {
            &first["id"]
        }
    } else {
        work.given("id")
    };
    if !is_id(text(id)) {
        let message = format!(
            "This takes the ID of a change, and \"{}\" is none.",
            text(id)
        );
        let next = work.said("{record history} says the ID of each change of a record.");
        return Err(Problem::new("usage", message, next).into());
    }
    let mut input = json!({ "workspace": place.context, "id": id });
    if let Some(record) = work.text("record") {
        if !is_id(record) {
            let message = format!("This takes the ID of a record, and \"{record}\" is none.");
            let next = work.said("{record history} with the run says the ID of each record.");
            return Err(Problem::new("usage", message, next).into());
        }
        input["record"] = record.into();
    }
    if let Some(field) = work.text("field").map(str::to_owned) {
        if input["record"].is_null() {
            let message = "A field alone does not say of which record.";
            let next = "Name the record as well.";
            return Err(Problem::new("usage", message, next).into());
        }
        let mut names = Names::new(place);
        let about = names.read(work, &[&input["record"]]).await?;
        let kind = text(&about[0]["kind"]);
        names.describe(work, kind).await?;
        input["field"] = names.known(kind, &field)?["field"].take();
    }
    if let Some(undo) = work.text("undo") {
        input["operation_id"] = undo.into();
    }
    Ok(input)
}

pub(super) async fn undo(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let mut input = requested(work, &place).await?;
    let target = input["id"].clone();
    let id = &target;
    work.looks(format!("record history {}", text(id)));
    let mut undone = work.call("undoRecords", input.clone()).await?;
    if undone["job"].is_object() {
        let mut job = undone["job"].take();
        job["workspace"] = place.shown;
        return Ok(job);
    }
    // A terminal waits for all of it. An agent asks for each part, so that it can stop.
    while !work.is_agent() && undone["left"] != 0 {
        input["operation_id"] = undone["undo"].clone();
        work.looks(format!(
            "record undo {} --undo {}",
            text(id),
            text(&undone["undo"])
        ));
        undone = work.call("undoRecords", input.clone()).await?;
    }
    let mut names = Names::new(&place);
    names.learn(&undone);
    let kinds: HashSet<_> = all(&undone["stayed"])
        .iter()
        .map(|one| text(&one["kind"]))
        .filter(|kind| *kind != OPTION && *kind != "field")
        .collect();
    let mut labels = Vec::new();
    for kind in kinds {
        // The changes are taken back by now, so this may not say that nothing happened. Without it
        // the fields have only their keys.
        let _ = names.describe(work, kind).await;
        labels.extend_from_slice(all(&names.labels(kind)));
    }
    let stayed = all(&undone["stayed"]).iter().map(|one| {
        let (kind, field) = (text(&one["kind"]), text(&one["field"]));
        if kind == "field" {
            return one.clone();
        }
        if kind == OPTION {
            return stayed(one);
        }
        let mut said = names.name_of(&one["id"]);
        said["kind"] = one["kind"].clone();
        said["field"] = one["field"].clone();
        // What people call it, because one answer is about several kinds.
        said["label"] = names
            .field(kind, field)
            .map_or(Value::Null, |of| of["name"].clone());
        for part in ["want", "now"] {
            said[part] = names.said(kind, field, &one[part]);
        }
        reason(&mut said, one);
        said["has"] = one["has"].clone();
        said
    });
    let stayed: Vec<_> = stayed.collect();
    // Of several changes nobody knows which records went with which option.
    let records = undone["records"]
        .as_i64()
        .filter(|_| undone["changes"] == 1);
    let options = all(&undone["options"]).iter();
    let options: Vec<_> = options.map(|one| sentence(one, records)).collect();
    let next = (undone["left"] != 0)
        .then_some("Call it again with the same id and this undo, until left is 0.");
    let mut said = json!({
        "workspace": place.shown, "id": id, "undo": undone["undo"], "changes": undone["changes"],
        "records": undone["records"], "options": options, "left": undone["left"], "stayed": stayed,
        "stayed_count": undone["stayed_count"], "next": next, "labels": labels,
    });
    if undone["shapes"].is_array() {
        said["shapes"] = undone["shapes"].take();
    }
    if undone["not_returned"].is_array() {
        said["not_returned"] = undone["not_returned"].clone();
    }
    if undone["stretch"].is_string() {
        said["stretch"] = undone["stretch"].clone();
    }
    // How many more changes there were of which nothing is left.
    if undone["erased"].as_i64() > Some(0) {
        said["erased"] = undone["erased"].clone();
    }
    // A part of a run goes back in a change of its own, and that is what somebody undoes.
    if !undone["change"].is_null() {
        said["change"] = undone["change"].clone();
    }
    Ok(said)
}

/// Why a company stays a customer although a win of it was taken back.
const STILL_WON: &str = "another deal of this company is won";

/// What the API calls an option of the team in what stayed.
const OPTION: &str = "option";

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

pub(super) async fn restore(work: &mut Work<'_>) -> Result<Value, Outcome> {
    moved(work, false).await
}

pub(super) async fn erase(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let ids = given_ids(work)?;
    let place = work.workspace().await?;
    let mut names = Names::new(&place);
    let these = names.read(work, &ids).await?;
    let mut input = json!({ "workspace": place.context, "ids": ids });
    // One is confirmed by its name, and many by how many they are.
    let name = match &these[..] {
        [one] => match text(&one["name"]) {
            "" => text(&one["id"]).to_owned(),
            name => name.to_owned(),
        },
        all => format!("{} records", all.len()),
    };
    if !work.confirms(&name) {
        work.only(&["owner", "admin"], &place, super::ERASERS)?;
        let whom = match &these[..] {
            [_] => String::new(),
            all => {
                let first = all.iter().take(MOST_NAMED).map(|one| text(&one["name"]));
                let more = if all.len() > MOST_NAMED {
                    " and others"
                } else {
                    ""
                };
                format!(": {}{more}", first.collect::<Vec<_>>().join(", "))
            }
        };
        let mentions = work.call("findMentions", input.clone()).await?;
        let ids: Vec<_> = ids.iter().map(|id| text(id)).collect();
        let mut happens = vec![format!(
            "This erases {name} for good{whom}. Everything that the history says about it goes \
             as well. Only when it was here and who changed it stays."
        )];
        happens.extend(mentioned(&mentions));
        work.ask(&Risk {
            happens,
            name: &name,
            command: "record erase",
            what: &ids,
        })?;
        // They confirmed this list and no other one.
        input["saw"] = mentions["goes"].clone();
    }
    save_with(work, &place, &mut names, "eraseRecords", input).await?;
    Ok(json!({ "workspace": place.shown, "records": these }))
}

/// What goes with the record and what a person should look at themselves.
fn mentioned(found: &Value) -> Vec<String> {
    let mut says = Vec::new();
    if let Some(along) = found["along"].as_object() {
        for (kind, number) in along {
            let count = number.as_u64().unwrap_or_default();
            if count != 0 {
                let (plural, verb) = if count == 1 {
                    ("", "goes")
                } else {
                    ("s", "go")
                };
                says.push(format!("{count} {kind}{plural} {verb} with it."));
            }
        }
    }
    let shared = all(&found["shared"]);
    if !shared.is_empty() {
        let names = shared
            .iter()
            .map(|one| text(&one["name"]))
            .collect::<Vec<_>>()
            .join(", ");
        let count = shared.len();
        let what = if count == 1 {
            "file is also about others and stays. Look into it."
        } else {
            "files are also about others and stay. Look into them."
        };
        says.push(format!("{count} {what} {names}"));
    }
    for (group, heading, whole) in [
        (
            found,
            "A first or a last name alone stays, so look at these before:",
            false,
        ),
        (
            &found["elsewhere"],
            "Full names, email addresses, phone numbers and profile links in records that were never about them stay as they are:",
            true,
        ),
    ] {
        let listed = all(&group["mentions"]);
        if listed.is_empty() {
            continue;
        }
        says.push(heading.to_owned());
        for one in listed {
            let (kind, field) = (text(&one["kind"]), text(&one["field"]));
            let (name, id) = (text(&one["name"]), text(&one["id"]));
            let passage = text(&one["text"]);
            // The passage may also name another person being erased from this very text.
            let which = if whole {
                let chars: Vec<_> = passage.chars().collect();
                let names = all(&one["marks"])
                    .iter()
                    .filter_map(|mark| {
                        let from = usize::try_from(mark["from"].as_u64()?).ok()?;
                        let to = usize::try_from(mark["to"].as_u64()?).ok()?;
                        let name: String = chars.get(from..to)?.iter().collect();
                        Some(format!("“{name}”"))
                    })
                    .collect::<Vec<_>>();
                format!("{} in ", names.join(", "))
            } else {
                String::new()
            };
            says.push(format!(
                "{which}the {field} of the {kind} \"{name}\" ({id}) — {passage}"
            ));
        }
        let count = group["count"].as_u64().unwrap_or_default();
        let more = count.saturating_sub(listed.len() as u64);
        if more > 0 {
            says.push(format!("{more} more"));
        }
    }
    says
}

/// The IDs that were given, each once. Whatever moves here is meant by nothing else, because a name
/// can fit another one tomorrow.
fn given_ids<'a>(work: &Work<'a>) -> Result<Vec<&'a Value>, Problem> {
    let mut seen = HashSet::new();
    let ids = records(work)?.iter();
    if let Some(other) = ids.clone().find(|id| !is_id(text(id))) {
        let message = format!(
            "This takes the ID of a record, and \"{}\" is none.",
            text(other)
        );
        let next = work.said("{record show} finds a record by its name and says its ID.");
        return Err(Problem::new("no_record", message, next));
    }
    Ok(ids.filter(|id| seen.insert(text(id))).collect())
}

impl Names<'_> {
    /// The kind and the name of each of these, which all have to be there.
    async fn read(&mut self, work: &mut Work<'_>, ids: &[&Value]) -> Result<Vec<Value>, Outcome> {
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
                json!({ "kind": record["kind"], "id": record["id"], "name": called(record) }),
            );
        }
        Ok(named)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_question_separates_contact_details_elsewhere_from_parts_that_stay() {
        let says = mentioned(&json!({
            "count":1,"mentions":[{"kind":"task","name":"Call Petra","id":"a","field":"title","text":"Call Petra"}],
            "elsewhere":{"count":3,"mentions":[{"kind":"note","name":"Visit","id":"b","field":"text","text":"🕘 Petra Holm called","marks":[{"from":2,"to":12}]}]}
        })).join("\n");
        assert!(
            says.contains(
                "Call Petra\nFull names, email addresses, phone numbers and profile links"
            ),
            "{says}"
        );
        assert!(says.contains("stay as they are"), "{says}");
        assert!(
            says.ends_with(
                "“Petra Holm” in the text of the note \"Visit\" (b) — 🕘 Petra Holm called\n2 more"
            ),
            "{says}"
        );
    }
}
