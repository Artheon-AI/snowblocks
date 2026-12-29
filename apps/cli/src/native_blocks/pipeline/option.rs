//! The group `option` in a terminal.
use serde_json::Value;
use snowblocks_actions::native_blocks::pipeline::option as shared;

use crate::ask::text;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME record fields deal lists the stages and reasons that there are.",
    commands: &[
        Entry::of(
            &shared::ADD,
            "Examples:\n  \
             NAME option add stage Demo\n  \
             NAME option add stage Demo --before Proposal --chance 40 --days 10\n  \
             NAME option add reason \"No budget\"",
            &["kind", "name"],
            changed,
        ),
        Entry::of(
            &shared::EDIT,
            "Examples:\n  \
             NAME option edit stage Demo --name Trial\n  \
             NAME option edit stage Demo --after Proposal --chance 60 --days none\n  \
             NAME option edit reason Price --colour red",
            &["kind", "option"],
            changed,
        ),
        Entry::of(
            &shared::REMOVE,
            "Examples:\n  \
             NAME option remove stage Demo --to Proposal\n  \
             NAME option remove reason Price --to Timing",
            &["kind", "option"],
            changed,
        ),
    ],
};

fn changed(answer: &Value, here: &Here) -> Text {
    let done = match text(&answer["did"]) {
        "" => "It is like this already".to_owned(),
        did => {
            let mut letters = did.chars();
            let first = letters.next().map(|first| first.to_ascii_uppercase());
            first.into_iter().chain(letters).collect()
        }
    };
    let options = answer["options"].as_array().into_iter().flatten();
    let rows = options.map(|one| {
        let chance = one["chance"].as_i64().map(|chance| format!("{chance}%"));
        let days = one["most_days"].as_i64().map(|days| format!("{days} days"));
        let says: Vec<_> = chance.into_iter().chain(days).collect();
        let says = if says.is_empty() {
            text(&one["colour"]).to_owned()
        } else {
            says.join(", ")
        };
        Row::new(text(&one["name"]), &says)
    });
    let done = Text::done(&done).rows(&rows.collect::<Vec<_>>());
    match answer["change"].as_str() {
        Some(change) => done.next(&here.command(&format!("record undo {change}"))),
        None => done.next(&here.command("record fields deal")),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_change_says_what_it_did_and_how_the_list_is_now() {
        let answer = json!({ "change": "m1",
            "did": "removed the stage Demo and moved its 34 deals to Proposal", "options": [
                { "name": "Proposal", "colour": "violet", "chance": 50, "most_days": 21 },
                { "name": "Won", "colour": "green", "chance": 100 } ] });
        let text = changed(&answer, &Here::named("snowblocks")).render(false);
        assert_eq!(
            text,
            "
  ✓ Removed the stage Demo and moved its 34 deals to Proposal

  Proposal  50%, 21 days
  Won       100%

  Next: snowblocks record undo m1

"
        );
    }
}
