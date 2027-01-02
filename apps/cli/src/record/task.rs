use crate::terminal::{Entry, Group};
use crate::text::Text;
use serde_json::Value;
use snowblocks_actions::{record::task as shared, text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(
            &shared::FINISH,
            "Example:\n  NAME task finish \"Send proposal\"",
            &["tasks"],
            |answer, _| changed(answer, "Finished"),
        ),
        Entry::of(
            &shared::REOPEN,
            "Example:\n  NAME task reopen \"Send proposal\"",
            &["tasks"],
            |answer, _| changed(answer, "Reopened"),
        ),
    ],
};

fn changed(answer: &Value, verb: &str) -> Text {
    let mut reply = Text::done(if answer["change"].is_null() {
        "Nothing changed."
    } else {
        verb
    });
    for task in answer["records"].as_array().into_iter().flatten() {
        let name = text(&task["name"]);
        reply = if task["changed"] == true {
            reply.line(name)
        } else {
            reply.line(&format!("{name} (unchanged)"))
        };
    }
    for deal in answer["without_next_step"].as_array().into_iter().flatten() {
        let name = deal["name"].as_str().unwrap_or_else(|| text(&deal["id"]));
        reply = reply.line(&format!("{name} has no next step now."));
    }
    reply
}
