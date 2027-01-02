//! How a person reads the history of records, and what an undo did.
use std::fmt::Write;

use serde_json::Value;
use snowblocks_actions::person::called;
use snowblocks_actions::words::time;

use super::{changes, name, or_nothing, reads, records, whose};
use crate::ask::text;
use crate::output::Here;
use crate::text::{Row, Text};

pub(super) fn history(answer: &Value, here: &Here) -> Text {
    let entries = answer["entries"].as_array().map_or(&[][..], Vec::as_slice);
    let mut history = Text::title("History", "the newest first");
    for one in entries {
        let what = match text(&one["entry"]) {
            "change" => {
                // A company tells of its contacts too.
                let it = match &one["record"] {
                    Value::Null => "it",
                    record => which(record),
                };
                let did = match text(&one["what"]) {
                    "restored" => format!("brought {it} back"),
                    what => format!("{} {it}", did(what)),
                };
                format!("{did}, version {}", one["version"])
            }
            "pointer" => {
                let name = text(&one["name"]);
                match text(&one["kind"]) {
                    "note" => format!("wrote a note “{name}”"),
                    "task" => format!("finished “{name}”"),
                    "file" => format!("added {name}"),
                    _ => continue,
                }
            }
            "save" if one["shape"]["fields"].is_array() => changed_fields(&one["shape"]),
            "save" => saved(one),
            "options" => String::new(),
            _ => continue,
        };
        // What it did to a stage says more than how many records went with that.
        let what = match did_to_options(one) {
            did if did.is_empty() => what,
            did => did,
        };
        let agent = one["agent"].as_str();
        let agent = agent.map_or_default(|agent| format!(" with {agent}"));
        let who = if one["person"].is_null() {
            "Snowblocks".to_owned()
        } else {
            called(&one["person"])
        };
        let undo = if one["undoes"].is_null() {
            ""
        } else {
            ", to undo a change"
        };
        let since = match (one["taken_back"] == true, text(&one["stayed"])) {
            (false, _) if gone(one) => ", erased since",
            (false, _) => "",
            (_, "all") => ", undone since, but all of it stayed",
            (_, "some") => ", undone since, but some of it stayed",
            _ => ", undone since",
        };
        let at = time(text(&one["at"]));
        let mut rows = changes(answer, &one["fields"]);
        let label = if one["entry"] == "pointer" {
            "Record ID"
        } else {
            "ID"
        };
        if let Some(handover) = crate::job::handover(&one["of_run"]["job"]) {
            rows.push(Row::new("Handover", &handover));
        }
        rows.push(Row::new(label, text(&one["id"])));
        rows.extend(one["run"].as_str().map(|run| Row::new("Run", run)));
        // Among everything a run has one entry, whatever it did. Its own history has them all.
        if one["run"] != answer["record"]["id"] {
            rows.extend(in_all(&one["of_run"]));
        }
        history = history
            .line(&format!("{at}: {who}{agent} {what}{undo}{since}"))
            .rows(&rows);
    }
    let about = match text(&answer["record"]["id"]) {
        "" => String::new(),
        id => format!(" {id}"),
    };
    match answer["cursor"].as_str() {
        Some(cursor) => {
            let filter = answer["show"]
                .as_str()
                .map_or_default(|kind| format!(" --show {kind}"));
            history.next(&here.command(&format!("record history{about}{filter} --cursor {cursor}")))
        }
        None if entries.iter().any(|entry| entry["entry"] == "pointer") => {
            history.next(&here.command("record show ID"))
        }
        None => history.next(&here.command("record undo ID")),
    }
}

/// What a change did to a record.
fn did(what: &str) -> &str {
    match what {
        "added" => "added",
        "deleted" => "deleted",
        "restored" => "brought back",
        "erased" => "erased",
        _ => "changed",
    }
}

/// Whether nothing is left of a change, because it was erased. What erased it says so itself.
fn gone(one: &Value) -> bool {
    let erasing = match text(&one["entry"]) {
        "change" => {
            one["what"] != "edited" || one["fields"].as_array().is_some_and(|all| !all.is_empty())
        }
        _ => records(one).iter().any(|one| one["what"] == "erased"),
    };
    !erasing && one["count"].as_i64() > Some(0) && one["erased"] == one["count"]
}

/// How much a run did, if that was more than the one change that stands for it.
fn in_all(run: &Value) -> Option<Row> {
    let all = run["changes"].as_u64().filter(|all| *all > 1)?;
    // The parts of a large change are nothing that anybody did one by one.
    if run["job"].is_object() {
        let says = format!(
            "{} of {} changed",
            run["job"]["changed"],
            count(&run["job"]["total"], "record")
        );
        return Some(Row::new("In all", &says));
    }
    let mut says = format!("{} in this run", count(&run["changes"], "change"));
    let undone = all.saturating_sub(run["in_force"].as_u64().unwrap_or(all));
    if undone > 0 {
        let _ = write!(says, ", {undone} undone since");
    }
    if let Some(erased) = run["erased"].as_u64() {
        let _ = write!(says, ", {erased} erased since");
    }
    if let Some(partly) = run["partly_erased"].as_u64() {
        let _ = write!(says, ", a part of {partly} erased since");
    }
    if run["stayed"].as_u64().is_some_and(|stayed| stayed > 0) {
        let _ = write!(says, ", something stayed in {}", run["stayed"]);
    }
    Some(Row::new("In all", &says))
}

/// What a change or an undo did to stages and reasons.
fn did_to_options(one: &Value) -> String {
    let all = one["options"].as_array().into_iter().flatten().map(text);
    all.collect::<Vec<_>>().join(", ")
}

fn changed_fields(shape: &Value) -> String {
    shape["fields"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|one| {
            format!(
                "{} the field {} of {}",
                text(&one["what"]),
                text(&one["name"]),
                super::several(text(&one["kind"]))
            )
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// A change with all of its records.
fn saved(one: &Value) -> String {
    let first = records(one);
    match first {
        [] => "found nothing to put back".to_owned(),
        [only] if one["count"] == 1 => format!("{} {}", did(text(&only["what"])), which(only)),
        all => {
            let names: Vec<_> = all.iter().map(which).collect();
            let all = count(&one["count"], "record");
            format!("changed {all}, such as {}", names.join(", "))
        }
    }
}

pub(super) fn undone(answer: &Value, here: &Here) -> Text {
    if answer["state"].is_string() {
        return crate::job::shown(answer, here);
    }
    let stayed = answer["stayed"].as_array().map_or(&[][..], Vec::as_slice);
    let mut done = Text::done(&format!(
        "Took back {}",
        count(&answer["changes"], "change")
    ));
    if let Some(stretch) = answer["stretch"].as_str() {
        done = done.line(stretch);
    }
    if !answer["erased"].is_null() {
        let what = count(&answer["erased"], "more change");
        done = done.line(&format!("What {what} did was erased since"));
    }
    if let did @ 1.. = answer["options"].as_array().map_or(0, Vec::len) {
        let what = if did == 1 { "It" } else { "They" };
        done = done.line(&format!("{what} {}", did_to_options(answer)));
    }
    for shape in answer["shapes"].as_array().into_iter().flatten() {
        done = done.line(&format!("It {}", changed_fields(shape)));
    }
    for person in answer["not_returned"].as_array().into_iter().flatten() {
        done = done.line(&format!(
            "{} did not go back to {} because they had left",
            count(&person["count"], "record"),
            called(person)
        ));
    }
    if !stayed.is_empty() {
        let rows: Vec<_> = stayed.iter().map(|one| stays(answer, one)).collect();
        done = done.line("This stays as it is:").rows(&rows);
    }
    let all = answer["stayed_count"].as_u64().unwrap_or_default();
    let more = all.saturating_sub(u64::try_from(stayed.len()).unwrap_or(all));
    if more > 0 {
        done = done.line(&format!("And {more} more"));
    }
    done.next(&here.command(&format!("record undo {}", text(&answer["undo"]))))
}

/// What an undo left as it is, and why.
fn stays(answer: &Value, one: &Value) -> Row {
    if one["because"] == "about" {
        let name = text(&one["name"]);
        let why = text(&one["why"]);
        return Row::new(name, why.strip_prefix(name).unwrap_or(why).trim_start());
    }
    // An option says why itself.
    if one["because"] != "holds"
        && let Some(why) = one["why"].as_str()
    {
        let label = one["label"].as_str().map(|label| format!(", {label}"));
        let label = label.unwrap_or_default();
        return Row::new(&format!("{}{label}", text(&one["name"])), why);
    }
    let reads = reads(answer, text(&one["field"]));
    let or_nothing = |value: &Value| or_nothing(value, reads);
    let want = or_nothing(&one["want"]);
    let whole = one["field"].is_null();
    let says = match text(&one["because"]) {
        "changed" if whole => "changed since".to_owned(),
        "changed" => format!("says {} now, and said {want}", or_nothing(&one["now"])),
        "taken" => format!("{want} {}", whose(&one["has"])),
        "missing" => match want.strip_suffix(", who left") {
            Some(person) => format!("{person} is not in the team any more"),
            None => format!("{want} is not here any more"),
        },
        "only_reads" => format!("cannot go back to {want}, who is a Viewer now"),
        "trashed" => "is in the trash".to_owned(),
        "erased" => "was erased".to_owned(),
        "holds" => format!(
            "stays {}, because {}",
            or_nothing(&one["now"]),
            text(&one["why"])
        ),
        "linked" => "others are linked to it since".to_owned(),
        _ => format!("cannot be {want} any more"),
    };
    let who = which(one);
    let label = match text(&one["label"]) {
        "" => who.to_owned(),
        label => format!("{who}, {label}"),
    };
    Row::new(&label, &says)
}

/// How many of something, such as `1 change`.
fn count(of: &Value, what: &str) -> String {
    let of = of.as_i64().unwrap_or_default();
    let more = if of == 1 { "" } else { "s" };
    format!("{of} {what}{more}")
}

/// What a record is called. One that was erased has only its ID.
fn which(record: &Value) -> &str {
    if record["name"].is_null() {
        text(&record["id"])
    } else {
        name(record)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn rendered(text: fn(&Value, &Here) -> Text, answer: &Value) -> String {
        text(answer, &Here::named("snowblocks")).render(false)
    }

    #[test]
    fn a_history_names_the_person_and_their_agent() {
        let change = |agent: Value, what: &str, version: i64, fields: Value| {
            json!({
                "entry": "change", "id": format!("m{version}"), "at": "2030-01-31T09:30:00.000Z",
                "agent": agent, "what": what,
                "person": { "username": "nora", "name": "Nora Berg" }, "version": version,
                "fields": fields,
            })
        };
        let mut about_ina = change(Value::Null, "restored", 3, json!([]));
        about_ina["record"] = json!({ "id": "c2", "kind": "contact", "name": "Ina" });
        let answer = json!({
            "record": { "id": "c1" }, "cursor": null, "labels": [["first_name", "First name"]],
            "entries": [
                change("Helper".into(), "edited", 2, json!([
                    { "field": "first_name", "before": "Eva", "after": "Ewa" },
                ])),
                // Something that this version does not know.
                { "entry": "note" },
                about_ina,
                change(Value::Null, "added", 1, json!([])),
            ],
        });
        assert_eq!(
            rendered(history, &answer),
            "
  History  the newest first

  2030-01-31 09:30 UTC: Nora Berg (nora) with Helper changed it, version 2

  First name  Eva → Ewa
  ID          m2

  2030-01-31 09:30 UTC: Nora Berg (nora) brought Ina back, version 3

  ID  m3

  2030-01-31 09:30 UTC: Nora Berg (nora) added it, version 1

  ID  m1

  Next: snowblocks record undo ID

"
        );
    }

    #[test]
    fn a_history_of_everything_says_what_was_taken_back() {
        let save = |id: &str, more: Value| {
            let mut one = json!({ "entry": "save", "id": id, "at": "2030-01-31T09:30:00.000Z",
                "person": { "username": "nora", "name": "Nora Berg" } });
            let all = more.as_object().cloned().unwrap_or_default();
            one.as_object_mut().unwrap().extend(all);
            one
        };
        let answer = json!({ "cursor": "next", "entries": [
            save("m4", json!({ "person": null, "count": 1,
                "records": [{ "id": "c9", "name": null, "what": "erased" }] })),
            save("m3", json!({ "count": 0, "records": [], "undoes": "m1", "run": "r1" })),
            save("m2", json!({ "count": 40, "taken_back": true, "records": [
                { "id": "c1", "name": "Ina", "what": "added" },
                { "id": "c2", "name": "", "main_email": "o@x.example", "what": "added" } ] })),
        ] });
        assert_eq!(
            rendered(history, &answer),
            "
  History  the newest first

  2030-01-31 09:30 UTC: Snowblocks erased c9

  ID  m4

  2030-01-31 09:30 UTC: Nora Berg (nora) found nothing to put back, to undo a
  change

  ID   m3
  Run  r1

  2030-01-31 09:30 UTC: Nora Berg (nora) changed 40 records, such as Ina,
  o@x.example, undone since

  ID  m2

  Next: snowblocks record history --cursor next

"
        );
    }

    #[test]
    fn a_history_says_what_was_erased_since() {
        let of = |id: &str, more: Value| {
            let mut one = json!({ "entry": "save", "id": id, "at": "2030-01-31T09:30:00.000Z",
                "person": { "username": "nora", "name": "Nora Berg" }, "count": 1, "erased": 1 });
            let all = more.as_object().cloned().unwrap_or_default();
            one.as_object_mut().unwrap().extend(all);
            one
        };
        let gone = json!([{ "id": "c1", "name": null, "what": "edited" }]);
        let erasing = json!([{ "id": "c1", "name": null, "what": "erased" }]);
        let answer = json!({ "cursor": "next", "entries": [
            of("m3", json!({ "records": erasing })),
            of("m2", json!({ "records": gone, "run": "r1", "of_run": { "changes": 5,
                "in_force": 5, "stayed": 0, "erased": 2, "partly_erased": 1 } })),
            of("m0", json!({ "records": gone, "run": "r2", "erased": 0, "of_run": { "changes": 4,
                "in_force": 4, "stayed": 0, "job": { "changed": 980, "total": 1000 } } })),
            of("m1", json!({ "entry": "change", "record": { "id": "d1", "name": "Pilot" },
                "what": "edited", "version": 2, "fields": [] })),
        ] });
        let says = rendered(history, &answer);
        for line in [
            "Nora Berg (nora) erased c1\n",
            "Nora Berg (nora) changed c1, erased since\n",
            "In all  5 changes in this run, 2 erased since, a part of 1 erased since\n",
            "Nora Berg (nora) changed Pilot, version 2, erased since\n",
            "In all  980 of 1000 records changed\n",
        ] {
            assert!(says.contains(line), "{line}{says}");
        }
    }

    #[test]
    fn an_undo_says_what_was_erased_since() {
        let answer = json!({ "changes": 3, "erased": 1, "stayed": [], "undo": "u1" });
        let says = rendered(undone, &answer);
        assert!(
            says.contains("What 1 more change did was erased since"),
            "{says}"
        );
    }

    #[test]
    fn a_history_says_how_much_a_run_did_and_what_stayed() {
        let entries = json!([{
            "entry": "change", "id": "m5", "at": "2030-01-31T09:30:00.000Z", "agent": "Helper",
            "person": { "username": "nora", "name": "Nora Berg" }, "what": "edited", "version": 4,
            "record": { "id": "c1", "kind": "contact", "name": "Ina" }, "fields": [],
            "taken_back": true, "stayed": "all",
            "run": "r1", "of_run": { "changes": 5, "in_force": 2, "stayed": 1 },
        }]);
        assert_eq!(
            rendered(history, &json!({ "cursor": "next", "entries": entries })),
            "
  History  the newest first

  2030-01-31 09:30 UTC: Nora Berg (nora) with Helper changed Ina, version 4,
  undone since, but all of it stayed

  ID      m5
  Run     r1
  In all  5 changes in this run, 3 undone since, something stayed in 1

  Next: snowblocks record history --cursor next

"
        );
        // The run itself lists them all.
        let run = json!({ "record": { "id": "r1" }, "cursor": null, "entries": entries });
        assert!(!rendered(history, &run).contains("In all"));
    }

    #[test]
    fn an_undo_says_what_stayed_and_why() {
        let one = |because: &str, more: Value| {
            let mut one = json!({ "id": "c1", "name": "Ina", "because": because });
            let all = more.as_object().cloned().unwrap_or_default();
            one.as_object_mut().unwrap().extend(all);
            one
        };
        let answer = json!({ "undo": "u1", "changes": 1200, "stayed_count": 10, "stayed": [
            one("changed", json!({ "field": "last_name", "label": "Last name", "want": "Lind", "now": "Holm" })),
            one("taken", json!({ "field": "emails", "label": "Email addresses", "want": "i@x.example",
                "has": { "id": "c2", "name": "Omar" } })),
            one("holds", json!({ "field": "status", "label": "Status", "want": "Prospect",
                "now": "Customer", "why": "another deal of this company is won" })),
            one("linked", json!({})),
            one("about",json!({"why":"Ina stayed. A note, a task or a file is about them since."})),
            one("erased", json!({ "name": null })),
            one("only_reads", json!({ "field": "owner", "label": "Owner",
                "want": { "username": "mia", "name": "Mia" },
                "now": { "username": "nora", "name": "Nora" } })),
        ] });
        assert_eq!(
            rendered(undone, &answer),
            "
  ✓ Took back 1200 changes

  This stays as it is:

  Ina, Last name        says Holm now, and said Lind
  Ina, Email addresses  i@x.example belongs to Omar, c2
  Ina, Status           stays Customer, because another deal of this company is
                        won
  Ina                   others are linked to it since
  Ina                   stayed. A note, a task or a file is about them since.
  c1                    was erased
  Ina, Owner            cannot go back to mia, who is a Viewer now

  And 3 more

  Next: snowblocks record undo u1

"
        );
    }
}
