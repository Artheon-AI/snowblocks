//! What a terminal says about a field of the team.
use crate::ask::text;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};
use serde_json::Value;
use snowblocks_actions::field as shared;

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME record fields company lists names, keys, types and options.",
    commands: &[
        Entry::of(
            &shared::ADD,
            "Examples:\n  NAME field add company Tier choice --options \"Gold, Silver\" --ask\n  NAME field add contact Markets several --options \"North, South\"",
            &["kind", "name", "type"],
            changed,
        ),
        Entry::of(
            &shared::EDIT,
            "Example:\n  NAME field edit company Tier --name Segment",
            &["kind", "field"],
            changed,
        ),
        Entry::of(
            &shared::REMOVE,
            "Examples:\n  NAME field remove company Segment\n  NAME field remove company Segment --count 2",
            &["kind", "field"],
            changed,
        ),
        Entry::of(
            &shared::RESTORE,
            "Example:\n  NAME field restore company Segment",
            &["kind", "field"],
            changed,
        ),
        Entry::of(
            &shared::ERASE,
            "Example:\n  NAME field erase company Segment",
            &["kind", "field"],
            changed,
        ),
    ],
};

fn changed(answer: &Value, here: &Here) -> Text {
    let field = &answer["field"];
    let what = match text(&field["what"]) {
        "added" => "Added",
        "edited" => "Changed",
        "removed" => "Removed",
        "restored" => "Restored",
        "erased" => "Erased",
        _ => "Kept",
    };
    let done = Text::done(&format!("{what} the field {}", text(&field["name"]))).rows(&[
        Row::new("Key", text(&field["key"])),
        Row::new("Type", text(&field["type"])),
    ]);
    if field["what"] == "erased" {
        return done;
    }
    match answer["change"].as_str() {
        Some(mark) => done.next(&here.command(&format!("record undo {mark}"))),
        None => done.next(&here.command(&format!("record fields {}", text(&field["kind"])))),
    }
}
