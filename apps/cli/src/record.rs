//! The group `record` in a terminal: its options, and how a person reads its answers. What each
//! command does is in `crates/actions`.
use serde_json::Value;
use snowblocks_actions::person::called;
use snowblocks_actions::record as shared;
use snowblocks_actions::words::time;

use crate::ask::text;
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
            "Example:\n  \
             NAME record add contact --name \"Nora Lind\" --email nora@lind.example",
            &["kind"],
            added,
        ),
        Entry::of(
            &shared::EDIT,
            "Examples:\n  \
             NAME record edit ID --version 3 --name \"Nora Berg\"\n  \
             NAME record edit ID --version 4 --add-email nora@berg.example",
            &["record"],
            edited,
        ),
        Entry::of(&shared::HISTORY, "", &["record"], history),
    ],
};

/// Some records have only an address.
fn name(record: &Value) -> &str {
    let main = || text(&record["main_email"]);
    match text(&record["name"]) {
        "" if main().is_empty() => "Without a name",
        "" => main(),
        name => name,
    }
}

/// What a person calls a field, such as `First name` for `first_name`.
fn label(field: &str) -> String {
    let words = field.replace('_', " ");
    let mut letters = words.chars();
    let first = letters.next().map(|first| first.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

fn listed(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let records = answer["records"].as_array().map_or(&[][..], Vec::as_slice);
    let count = answer["count"].as_i64().unwrap_or_default();
    let title = Text::title(
        &format!(
            "{} in {}",
            label(kind) + "s",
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
            list.next(&here.command(&format!("record add {kind} --name NAME")))
        }
        None => list.next(&here.command("record show ID")),
    }
}

fn shown(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let title = Text::title(name(record), &format!("version {}", record["version"]));
    let fields = record.as_object().into_iter().flatten();
    let mut rows = Vec::new();
    for (field, value) in fields {
        // The title says these, and the ID stands last.
        if ["name", "version", "id"].contains(&&**field) {
            continue;
        }
        match value {
            Value::Array(all) => {
                let all: Vec<_> = all.iter().map(text).collect();
                rows.push(Row::new(&label(field), &all.join(", ")));
            }
            value => rows.push(Row::new(&label(field), text(value))),
        }
    }
    let id = text(&record["id"]);
    rows.push(Row::new("ID", id));
    title
        .rows(&rows)
        .next(&here.command(&format!("record history {id}")))
}

fn added(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let id = text(&record["id"]);
    let workspace = text(&answer["workspace"]["name"]);
    let what = match text(&record["name"]) {
        "" => format!("a {}", text(&record["kind"])),
        name => name.to_owned(),
    };
    Text::done(&format!("Added {what} to {workspace}"))
        .rows(&[Row::new("ID", id)])
        .next(&here.command(&format!("record show {id}")))
}

/// What a field said and what it says now. Of an address that came or went there is only one.
fn changes(fields: &Value) -> Vec<Row> {
    let nothing = |value: &Value| match text(value) {
        "" => "nothing".to_owned(),
        value => value.to_owned(),
    };
    let all = fields.as_array().into_iter().flatten();
    all.map(|one| {
        let change = format!("{} → {}", nothing(&one["before"]), nothing(&one["after"]));
        Row::new(&label(text(&one["field"])), &change)
    })
    .collect()
}

fn edited(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let was = name(&answer["was"]);
    let next = here.command(&format!("record show {}", text(&record["id"])));
    let rows = changes(&answer["replaced"]);
    if rows.is_empty() {
        return Text::done(&format!("{was} said this already")).next(&next);
    }
    Text::done(&format!(
        "Changed {was}, which is version {} now",
        record["version"]
    ))
    .rows(&rows)
    .next(&next)
}

fn history(answer: &Value, here: &Here) -> Text {
    let entries = answer["entries"].as_array().map_or(&[][..], Vec::as_slice);
    let id = text(&answer["record"]["id"]);
    let mut history = Text::title("History", "the newest first");
    for one in entries.iter().filter(|one| one["entry"] == "change") {
        let agent = one["agent"].as_str();
        let agent = agent.map_or_default(|agent| format!(" with {agent}"));
        let did = if one["what"] == "added" {
            "added it"
        } else {
            "changed it"
        };
        let who = called(&one["person"]);
        history = history
            .line(&format!(
                "{}: {who}{agent} {did}, version {}",
                time(text(&one["at"])),
                one["version"]
            ))
            .rows(&changes(&one["fields"]));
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
    let row = |one: &Value| {
        let want = one["want"]
            .as_str()
            .or(one["saw"].as_str())
            .unwrap_or("nothing");
        let says = match text(&one["reason"]) {
            "changed" => format!(
                "you want {}, and it says {} now",
                one["want"].as_str().unwrap_or("nothing"),
                one["saved"].as_str().unwrap_or("nothing")
            ),
            "taken" => {
                let has = &one["has"];
                format!("{want} belongs to {}, {}", name(has), text(&has["id"]))
            }
            _ => match one["want"].as_str() {
                Some(want) => format!("{want} cannot be saved"),
                None => "cannot be saved like this".to_owned(),
            },
        };
        Some(Row::new(&label(one["field"].as_str()?), &says))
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
            "workspace": { "name": "North" }, "was": { "name": "Nora Lind" },
            "record": { "kind": "contact", "id": "c1", "version": 4 },
            "replaced": [
                { "field": "last_name", "before": "Lind", "after": "Berg" },
                { "field": "emails", "before": null, "after": "n@berg.example" },
            ],
        });
        assert_eq!(
            rendered(edited, &answer),
            "
  ✓ Changed Nora Lind, which is version 4 now

  Last name  Lind → Berg
  Emails     nothing → n@berg.example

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
            "record": { "id": "c1" }, "cursor": null,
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
            json!({ "reason": "changed", "field": "last_name", "saw": "Lind", "want": "Holm", "saved": "Berg" }),
            json!({ "reason": "taken", "field": "emails", "want": "n@x.example", "has": { "id": "c2", "name": "Omar" } }),
            json!({ "reason": "missing" }),
        ]);
        assert_eq!(
            Text::default().rows(&rows).render(false),
            "
  Last name  you want Holm, and it says Berg now
  Emails     n@x.example belongs to Omar, c2

"
        );
    }
}
