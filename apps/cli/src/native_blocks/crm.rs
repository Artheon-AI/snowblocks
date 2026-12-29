//! The group `crm` in a terminal.
use serde_json::Value;
use snowblocks_actions::native_blocks::crm as shared;

use crate::ask::text;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME record has its contacts.",
    commands: &[
        Entry::of(&shared::SHOW, "", &[], shown),
        Entry::of(
            &shared::EDIT,
            "Example:\n  NAME crm edit --create-companies off",
            &[],
            edited,
        ),
    ],
};

fn shown(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    let creates = text(&answer["crm"]["create_companies"]);
    Text::title(&format!("CRM in {name}"), "")
        .rows(&[Row::new("Create the company of a new contact", creates)])
        .next(&here.command("record list contact"))
}

fn edited(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    let does = match text(&answer["crm"]["create_companies"]) {
        "on" => "creates its company",
        _ => "creates no company",
    };
    Text::done(&format!("A new contact in {name} {does} now")).next(&here.command("crm show"))
}
