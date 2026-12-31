//! A single record in a terminal, with the lines of the document kept intact.
use super::{name, said_as};
use crate::ask::text;
use crate::output::Here;
use crate::text::{Row, Text};
use serde_json::Value;
use snowblocks_actions::words::time;

pub(super) fn shown(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let title = Text::title(name(record), &format!("version {}", record["version"]));
    let labels = answer["labels"].as_array().into_iter().flatten();
    let mut rows = Vec::new();
    for one in labels {
        let field = text(&one[0]);
        // The title says it.
        if matches!(field, "name" | "title") || (field == "text" && record["kind"] == "note") {
            continue;
        }
        let value = match text(&record[field]) {
            at if field == "created_at" => time(at),
            _ => said_as(&record[field], &one[2]),
        };
        // It says nothing there, or only somebody in the trash, whom nobody is shown.
        if value.is_empty() {
            continue;
        }
        rows.push(Row::new(text(&one[1]), &value));
    }
    for who in record["mentions"].as_array().into_iter().flatten() {
        let trash = if who["trashed_at"].is_null() {
            ""
        } else {
            ", in the trash"
        };
        rows.push(Row::new(
            text(&who["name"]),
            &format!("{} {}{trash}", text(&who["kind"]), text(&who["id"])),
        ));
    }
    if let Some(since) = record["trashed_at"].as_str() {
        rows.push(Row::new("In the trash since", &time(since)));
    }
    let id = text(&record["id"]);
    rows.push(Row::new("ID", id));
    let mut shown = title.rows(&rows);
    if record["kind"] == "note"
        && let Some(words) = record["text"].as_str()
    {
        shown = shown.lines(words.lines());
    }
    shown.next(&here.command(&format!("record history {id}")))
}
