//! The group `agent` in a terminal: its options, and how a person reads its answers. What each
//! command does is in `crates/actions`.
use serde_json::Value;
use snowblocks_actions::agent as shared;
use snowblocks_actions::agent::about;
use snowblocks_actions::lookup::short;

use crate::ask::text;
use crate::client::options;
use crate::output::Here;
use crate::table::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    name: shared::GROUP.name,
    about: shared::GROUP.about,
    commands: &[
        Entry::of(
            &shared::LIST,
            "Settings in the app has the command that connects one, under You and Agents.",
            Vec::new,
            |work| (shared::LIST.run)(work.shared()),
            listed,
        ),
        Entry::of(
            &shared::DISCONNECT,
            "Example:\n  NAME agent disconnect Codex",
            || options(&shared::DISCONNECT, &["agent"]),
            |work| (shared::DISCONNECT.run)(work.shared()),
            disconnected,
        ),
    ],
    refusals: shared::GROUP.refusals,
};

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["agents"].as_array().map_or(&[][..], Vec::as_slice);
    if all.is_empty() {
        return Text::title("Your agents", "none is connected")
            .line("Settings in the app has the command that connects one, under You and Agents.");
    }
    let rows: Vec<_> = all
        .iter()
        .map(|agent| {
            let same = |one: &&Value| one["name"] == agent["name"];
            let about = about(agent);
            // What to type, where the name is not enough.
            let about = if all.iter().filter(same).count() > 1 {
                format!("{}, {about}", short(&agent["id"]))
            } else {
                about
            };
            Row::new(text(&agent["name"]), &about)
        })
        .collect();
    Text::title("Your agents", &format!("{} connected", all.len()))
        .rows(&rows)
        .next(&here.command("agent disconnect AGENT"))
}

fn disconnected(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["disconnected"]["name"]);
    Text::done(&format!("Disconnected {name}"))
        .line("It can do nothing here until you connect it again.")
        .next(&here.command("agent list"))
}
