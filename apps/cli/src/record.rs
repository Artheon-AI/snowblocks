//! The group `record` in a terminal: how somebody writes a record, and how they read the answers.
//! What each command does is in `crates/actions`.
use std::io::{self, IsTerminal};

use clap::Arg;
use serde_json::{Map, Value, json};
use snowblocks_actions::person::called;
use snowblocks_actions::record as shared;
use snowblocks_actions::words::time;

use crate::ask::{INPUT, input, text};
use crate::operations::Values;
use crate::outcome::Problem;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(
            &shared::LIST,
            "Example:\n  NAME record list contact",
            &["kind"],
            listed,
        ),
        Entry::of(&shared::SHOW, "", &["record"], shown),
        Entry::of(
            &shared::ADD,
            "Write a field again for each of its values. With - instead of them it reads a\n\
             list of records as JSON from standard input.\n\n\
             Examples:\n  \
             NAME record add contact name=\"Nora Lind\" emails=nora@lind.example\n  \
             NAME record add company name=Lind domains=lind.example status=Customer\n  \
             echo '[{\"name\":\"Nora\",\"companies\":[{\"company\":\"Lind\",\"job_title\":\"CEO\"}]}]' |\n    \
             NAME record add contact -",
            &["kind", "records"],
            added,
        ),
        Entry::of(
            &shared::EDIT,
            "= sets a field, and with nothing behind it empties it. Where a field has several\n\
             values, += adds one and -= removes one. With - instead of the ID it reads a list\n\
             as JSON from standard input, each with id, version, set, add and remove.\n\n\
             Examples:\n  \
             NAME record edit ID --version 3 name=\"Nora Berg\" owner=felix\n  \
             NAME record edit ID --version 4 emails+=nora@berg.example phones-=\"777 123 456\"",
            &["records"],
            edited,
        )
        .with(one_or_many),
        Entry::of(
            &shared::REMOVE,
            "Example:\n  NAME record remove ID",
            &["records"],
            removed,
        ),
        Entry::of(&shared::HISTORY, "", &["record"], history),
        Entry::of(
            &shared::FIELDS,
            "Example:\n  NAME record fields company",
            &["kind"],
            fields,
        ),
    ],
};

/// The record that a terminal edits, and the version that it was decided from.
const RECORD: &str = "record";
const VERSION: &str = "version";

/// A terminal edits one record, so its ID stands before its fields.
fn one_or_many(options: Vec<Arg>) -> Vec<Arg> {
    let record = Arg::new(RECORD)
        .value_name("ID")
        .help("Its ID, or - for JSON");
    let version = Arg::new(VERSION)
        .long(VERSION)
        .value_name("NUMBER")
        .help("The version from which you decided this")
        .value_parser(clap::value_parser!(u64).range(1..));
    let options = options.into_iter().map(|option| match option.get_id() {
        fields if fields == "records" => option
            .required(false)
            .num_args(0..)
            .help("What to change, unless it is JSON"),
        _ => option,
    });
    [record.required(true)]
        .into_iter()
        .chain(options)
        .chain([version])
        .collect()
}

/// The records that somebody wrote, as the shared actions take them. `edits` is whether they are
/// there already. Takes what only a terminal has out of the values.
pub(crate) fn typed(values: &mut Values, name: &str, edits: bool) -> Result<Value, Problem> {
    let words = values.remove(name).unwrap_or_default();
    let words: Vec<_> = words.as_array().into_iter().flatten().map(text).collect();
    let record = values.remove(RECORD);
    let version = values.remove(VERSION);
    let first = record.as_ref().map(text).or(words.first().copied());
    if first == Some(INPUT) {
        return from_input();
    }
    if !edits {
        return Ok(json!([written(&words, &["="])?.remove("=")]));
    }
    let mut parts = written(&words, &["+=", "-=", "="])?;
    let mut one = Map::new();
    one.insert("id".to_owned(), record.unwrap_or_default());
    if let Some(version) = version
        .as_ref()
        .and_then(|typed| text(typed).parse::<u64>().ok())
    {
        one.insert(VERSION.to_owned(), version.into());
    }
    for (sign, part) in [("=", "set"), ("+=", "add"), ("-=", "remove")] {
        if let Some(fields) = parts.remove(sign) {
            one.insert(part.to_owned(), fields);
        }
    }
    Ok(json!([one]))
}

fn from_input() -> Result<Value, Problem> {
    let wrong = |message: &str| {
        let next = "Write a list of records to standard input as JSON.";
        Problem::new("no_input", message, next)
    };
    if io::stdin().is_terminal() {
        return Err(wrong("There is nothing on standard input."));
    }
    let read = input().map_err(wrong)?;
    let read: Value = serde_json::from_str(&read)
        .map_err(|error| wrong(&format!("Standard input is no JSON: {error}.")))?;
    Ok(if read.is_object() {
        json!([read])
    } else {
        read
    })
}

/// Fields with their values, under the sign between them. One that is there again has several.
fn written(words: &[&str], signs: &[&'static str]) -> Result<Map<String, Value>, Problem> {
    let mut all = Map::new();
    for word in words {
        let parts = word.split_once('=').and_then(|(field, value)| {
            let sign = *signs.iter().find(|sign| {
                let before = sign.trim_end_matches('=');
                field.ends_with(before)
            })?;
            let field = field.strip_suffix(sign.trim_end_matches('='))?.trim();
            (!field.is_empty()).then_some((sign, field, value))
        });
        let Some((sign, field, value)) = parts else {
            let message = format!("{word} is no field with a value.");
            return Err(Problem::new("usage", message, "Write FIELD=VALUE."));
        };
        // A company with a job title, for example.
        let object = serde_json::from_str(value).ok().filter(Value::is_object);
        let value = object.unwrap_or_else(|| value.into());
        let fields = all.entry(sign).or_insert_with(|| json!({}));
        fields[field] = match fields[field].take() {
            Value::Null => value,
            Value::Array(mut all) => {
                all.push(value);
                all.into()
            }
            first => json!([first, value]),
        };
    }
    Ok(all)
}

/// Some records have only an address.
fn name(record: &Value) -> &str {
    let main = || text(&record["main_email"]);
    match text(&record["name"]) {
        "" if main().is_empty() => "Without a name",
        "" => main(),
        name => name,
    }
}

/// A value as a person reads it: also somebody, or a record with what somebody is there.
fn said(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        Value::Array(all) => all.iter().map(said).collect::<Vec<_>>().join(", "),
        Value::Object(one) if one.contains_key("username") => {
            let left = if one.get("left") == Some(&true.into()) {
                ", who left"
            } else {
                ""
            };
            called(value) + left
        }
        Value::Object(_) => {
            let name = match text(&value["name"]) {
                "" => text(&value["id"]),
                name => name,
            };
            match text(&value["job_title"]) {
                "" => name.to_owned(),
                title => format!("{title} at {name}"),
            }
        }
        other => other.to_string(),
    }
}

/// What people call a field.
fn label<'a>(answer: &'a Value, field: &'a str) -> &'a str {
    let mut all = answer["labels"].as_array().into_iter().flatten();
    let found = all.find(|one| one[0] == field);
    found.map_or(field, |one| text(&one[1]))
}

fn capital(word: &str) -> String {
    let mut letters = word.chars();
    let first = letters.next().map(|first| first.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

fn several(kind: &str) -> String {
    match kind.strip_suffix('y') {
        Some(start) => format!("{start}ies"),
        None => format!("{kind}s"),
    }
}

fn records(answer: &Value) -> &[Value] {
    answer["records"].as_array().map_or(&[], Vec::as_slice)
}

fn listed(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let records = records(answer);
    let count = answer["count"].as_i64().unwrap_or_default();
    let title = Text::title(
        &format!(
            "{} in {}",
            capital(&several(kind)),
            text(&answer["workspace"]["name"])
        ),
        &count.to_string(),
    );
    let rows: Vec<_> = records
        .iter()
        .map(|record| Row::new(name(record), text(&record["id"])))
        .collect();
    let list = title.rows(&rows);
    match answer["cursor"].as_str() {
        Some(cursor) => list.next(&here.command(&format!("record list {kind} --cursor {cursor}"))),
        None if rows.is_empty() => {
            list.next(&here.command(&format!("record add {kind} name=NAME")))
        }
        None => list.next(&here.command("record show ID")),
    }
}

fn shown(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let title = Text::title(name(record), &format!("version {}", record["version"]));
    let labels = answer["labels"].as_array().into_iter().flatten();
    let mut rows = Vec::new();
    for one in labels {
        let field = text(&one[0]);
        // The title says it.
        if field == "name" || record[field].is_null() {
            continue;
        }
        let value = match text(&record[field]) {
            at if field == "created_at" => time(at),
            _ => said(&record[field]),
        };
        rows.push(Row::new(text(&one[1]), &value));
    }
    if let Some(since) = record["trashed_at"].as_str() {
        rows.push(Row::new("In the trash since", &time(since)));
    }
    let id = text(&record["id"]);
    rows.push(Row::new("ID", id));
    title
        .rows(&rows)
        .next(&here.command(&format!("record history {id}")))
}

/// What two records have in common.
fn because(all: &Value) -> String {
    let words = all
        .as_array()
        .into_iter()
        .flatten()
        .map(|one| match text(one) {
            "email" => "same email address",
            "profile" => "same profile",
            "domain" => "same domain",
            "phone" => "same phone",
            _ => "similar name",
        });
    words.collect::<Vec<_>>().join(", ")
}

fn added(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let workspace = text(&answer["workspace"]["name"]);
    let records = records(answer);
    let (what, next) = match records {
        [record] => {
            let what = match text(&record["name"]) {
                "" => format!("a {kind}"),
                name => name.to_owned(),
            };
            (what, format!("record show {}", text(&record["id"])))
        }
        _ => (
            format!("{} {}", records.len(), several(kind)),
            format!("record list {kind}"),
        ),
    };
    let mut rows: Vec<_> = records
        .iter()
        .take(if records.len() > 20 { 0 } else { 20 })
        .map(|one| {
            Row::new(
                if records.len() == 1 { "ID" } else { name(one) },
                text(&one["id"]),
            )
        })
        .collect();
    let also = answer["also"].as_array().into_iter().flatten();
    rows.extend(also.map(|one| {
        let label = format!("Also added {}", text(&one["name"]));
        Row::new(&label, text(&one["id"]))
    }));
    let mut done = Text::done(&format!("Added {what} to {workspace}")).rows(&rows);
    for record in records {
        let similar = record["similar"].as_array().into_iter().flatten();
        let similar = similar.map(|one| {
            let says = format!("{}, {}", because(&one["because"]), text(&one["id"]));
            Row::new(name(one), &says)
        });
        let similar: Vec<_> = similar.collect();
        if !similar.is_empty() {
            let line = format!("{} may be the same as:", name(record));
            done = done.line(&line).rows(&similar);
        }
    }
    done.next(&here.command(&next))
}

/// What a field said and what it says now. Of an address that came or went there is only one.
fn changes(answer: &Value, fields: &Value) -> Vec<Row> {
    let nothing = |value: &Value| match said(value) {
        value if value.is_empty() => "nothing".to_owned(),
        value => value,
    };
    let all = fields.as_array().into_iter().flatten();
    all.map(|one| {
        let change = format!("{} → {}", nothing(&one["before"]), nothing(&one["after"]));
        Row::new(label(answer, text(&one["field"])), &change)
    })
    .collect()
}

fn edited(answer: &Value, here: &Here) -> Text {
    let records = records(answer);
    let next = match records {
        [record] => format!("record show {}", text(&record["id"])),
        _ => "record show ID".to_owned(),
    };
    let says = |record: &Value| {
        if changes(answer, &record["replaced"]).is_empty() {
            format!("{} said this already", name(record))
        } else {
            let version = &record["version"];
            format!("Changed {}, which is version {version} now", name(record))
        }
    };
    let changes = |record: &Value| changes(answer, &record["replaced"]);
    let done = if let [record] = records {
        Text::done(&says(record)).rows(&changes(record))
    } else {
        let many = Text::done(&format!("Saved {} records", records.len()));
        let all = records.iter();
        all.fold(many, |text, one| text.line(&says(one)).rows(&changes(one)))
    };
    done.next(&here.command(&next))
}

fn removed(answer: &Value, here: &Here) -> Text {
    match records(answer) {
        [record] => Text::done(&format!("Moved {} to the trash", name(record)))
            .next(&here.command(&format!("record show {}", text(&record["id"])))),
        all => Text::done(&format!("Moved {} records to the trash", all.len()))
            .next(&here.command("record show ID")),
    }
}

fn fields(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let mut list = Text::title(&format!("What a {kind} can say"), "");
    let all = answer["fields"].as_array().into_iter().flatten();
    let rows: Vec<_> = all
        .filter(|one| one["made"] != true)
        .map(|one| {
            let options = one["options"].as_array().into_iter().flatten().map(text);
            let options = options.collect::<Vec<_>>().join(", ");
            let most = one["most"].as_u64();
            let parts = [
                text(&one["name"]).to_owned(),
                options,
                text(&one["about"]).to_owned(),
                most.map_or_default(|most| format!("Up to {most}")),
            ];
            let parts: Vec<_> = parts.into_iter().filter(|part| !part.is_empty()).collect();
            Row::new(text(&one["field"]), &parts.join(". "))
        })
        .collect();
    list = list.rows(&rows);
    list.next(&here.command(&format!("record list {kind}")))
}

fn history(answer: &Value, here: &Here) -> Text {
    let entries = answer["entries"].as_array().map_or(&[][..], Vec::as_slice);
    let id = text(&answer["record"]["id"]);
    let mut history = Text::title("History", "the newest first");
    for one in entries.iter().filter(|one| one["entry"] == "change") {
        let agent = one["agent"].as_str();
        let agent = agent.map_or_default(|agent| format!(" with {agent}"));
        let did = match text(&one["what"]) {
            "added" => "added it",
            "deleted" => "moved it to the trash",
            _ => "changed it",
        };
        let who = called(&one["person"]);
        history = history
            .line(&format!(
                "{}: {who}{agent} {did}, version {}",
                time(text(&one["at"])),
                one["version"]
            ))
            .rows(&changes(answer, &one["fields"]));
    }
    match answer["cursor"].as_str() {
        Some(cursor) => {
            history.next(&here.command(&format!("record history {id} --cursor {cursor}")))
        }
        None => history.next(&here.command(&format!("record show {id}"))),
    }
}

/// What is in the way of a change that was refused.
pub(crate) fn problems(all: &[Value]) -> Vec<Row> {
    let several = all.iter().any(|one| one["at"] != 0);
    let row = |one: &Value| {
        let or_nothing = |value: &Value| match said(value) {
            value if value.is_empty() => "nothing".to_owned(),
            value => value,
        };
        let want = match &one["want"] {
            Value::Null => or_nothing(&one["saw"]),
            want => said(want),
        };
        let says = match text(&one["reason"]) {
            "changed" => format!(
                "you want {}, and it says {} now",
                or_nothing(&one["want"]),
                or_nothing(&one["saved"])
            ),
            "taken" => {
                let has = &one["has"];
                format!("{want} belongs to {}, {}", name(has), text(&has["id"]))
            }
            "missing" => format!("{want} is not in this workspace"),
            _ if one["want"].is_null() => "cannot be saved like this".to_owned(),
            _ => format!("{want} cannot be saved"),
        };
        let field = one["field"].as_str()?;
        let field = capital(&field.trim_start_matches("own.").replace('_', " "));
        let at = one["at"].as_u64().unwrap_or_default() + 1;
        // Where there are many, somebody has to find the one it is about.
        let label = if several {
            format!("{at}. {field}")
        } else {
            field
        };
        Some(Row::new(&label, &says))
    };
    all.iter().filter_map(row).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn rendered(text: fn(&Value, &Here) -> Text, answer: &Value) -> String {
        text(answer, &Here::named("snowblocks")).render(false)
    }

    #[test]
    fn a_change_says_what_was_there_before() {
        let answer = json!({
            "workspace": { "name": "North" },
            "labels": [["last_name", "Last name"], ["owner", "Owner"], ["companies", "Companies"]],
            "records": [{
                "kind": "contact", "id": "c1", "version": 4, "name": "Nora Berg",
                "replaced": [
                    { "field": "last_name", "before": "Lind", "after": "Berg" },
                    { "field": "owner", "before": { "username": "mia", "name": "Mia Lee", "left": true }, "after": null },
                    { "field": "companies", "before": null, "after": { "id": "k1", "name": "Berg", "job_title": "Adviser" } },
                ],
            }],
        });
        assert_eq!(
            rendered(edited, &answer),
            "
  ✓ Changed Nora Berg, which is version 4 now

  Last name  Lind → Berg
  Owner      Mia Lee (mia), who left → nothing
  Companies  nothing → Adviser at Berg

  Next: snowblocks record show c1

"
        );
    }

    #[test]
    fn a_history_names_the_person_and_their_agent() {
        let change = |agent: Value, what: &str, version: i64, fields: Value| {
            json!({
                "entry": "change", "at": "2030-01-31T09:30:00.000Z", "agent": agent, "what": what,
                "person": { "username": "nora", "name": "Nora Berg" }, "version": version,
                "fields": fields,
            })
        };
        let answer = json!({
            "record": { "id": "c1" }, "cursor": null, "labels": [["first_name", "First name"]],
            "entries": [
                change("Helper".into(), "edited", 2, json!([
                    { "field": "first_name", "before": "Eva", "after": "Ewa" },
                ])),
                // Something that this version does not know.
                { "entry": "note" },
                change(Value::Null, "added", 1, json!([])),
            ],
        });
        assert_eq!(
            rendered(history, &answer),
            "
  History  the newest first

  2030-01-31 09:30 UTC: Nora Berg (nora) with Helper changed it, version 2

  First name  Eva → Ewa

  2030-01-31 09:30 UTC: Nora Berg (nora) added it, version 1

  Next: snowblocks record show c1

"
        );
    }

    #[test]
    fn a_refusal_names_both_values_and_who_has_an_address() {
        let rows = problems(&[
            json!({ "at": 0, "reason": "changed", "field": "last_name", "saw": "Lind", "want": "Holm", "saved": "Berg" }),
            json!({ "at": 0, "reason": "taken", "field": "emails", "want": "n@x.example", "has": { "id": "c2", "name": "Omar" } }),
            json!({ "at": 0, "reason": "missing" }),
        ]);
        assert_eq!(
            Text::default().rows(&rows).render(false),
            "
  Last name  you want Holm, and it says Berg now
  Emails     n@x.example belongs to Omar, c2

"
        );
    }

    #[test]
    fn a_record_is_written_as_fields_with_their_values() {
        let read = |line: &[&str], edits: bool| {
            let mut values = Values::new();
            let mut words = line.iter();
            if edits {
                values.insert(RECORD.to_owned(), json!(words.next()));
                values.insert(VERSION.to_owned(), json!("3"));
            }
            values.insert("records".to_owned(), words.copied().collect());
            typed(&mut values, "records", edits)
        };
        let new = [
            "name=Nora Lind",
            "emails=a@x.example",
            "emails=b@x.example",
            "owner=",
        ];
        assert_eq!(
            read(&new, false).unwrap(),
            json!([{ "name": "Nora Lind", "emails": ["a@x.example", "b@x.example"], "owner": "" }])
        );
        let edit = [
            "c1",
            "status=Customer",
            "emails+=a=b@x.example",
            "phones-=+420 777",
            "own.a-b=2",
        ];
        assert_eq!(
            read(&edit, true).unwrap(),
            json!([{
                "id": "c1", "version": 3, "set": { "status": "Customer", "own.a-b": "2" },
                "add": { "emails": "a=b@x.example" }, "remove": { "phones": "+420 777" },
            }])
        );
        for wrong in ["Nora", "=Nora"] {
            assert_eq!(read(&[wrong], false).unwrap_err().error, "usage");
        }
    }
}
