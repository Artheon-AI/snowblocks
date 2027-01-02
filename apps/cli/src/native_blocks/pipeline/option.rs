//! The group `option` in a terminal.
use clap::Arg;
use serde_json::Value;
use snowblocks_actions::native_blocks::pipeline::option as shared;

use crate::ask::text;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "Use NAME record fields KIND for the choices. Give the field name or key.",
    commands: &[
        Entry::of(
            &shared::ADD,
            "Examples:\n  \
             NAME option add industry \"Logistics\"\n  NAME option add stage Demo\n  \
             NAME option add stage Demo --before Proposal --chance 40 --days 10\n  \
             NAME option add reason \"No budget\"\n\n\
             A new stage goes behind the open ones, with a chance halfway between the last one and Won.",
            &["kind", "name"],
            changed,
        )
        .with(in_words),
        Entry::of(
            &shared::EDIT,
            "Examples:\n  \
             NAME option edit stage Demo --name Trial\n  \
             NAME option edit stage Demo --before last --chance 60 --days none\n  \
             NAME option edit reason Price --colour red",
            &["kind", "option"],
            changed,
        )
        .with(in_words),
        Entry::of(
            &shared::REMOVE,
            "Examples:\n  \
             NAME option remove company.Tier Silver --to Gold\n  NAME option remove stage Demo --to Proposal\n  \
             NAME option remove reason Price --to Timing",
            &["kind", "option"],
            changed,
        )
        .with(|args|crate::job::options(in_words(args)))
        .by(|work|Box::pin(crate::job::follow(work))),
    ],
};

/// What an agent reads in fewer words, or only once something is refused.
fn in_words(options: Vec<Arg>) -> Vec<Arg> {
    let options = options.into_iter().map(|option| {
        let help = match option.get_id().as_str() {
            "option" => "Its name or ID",
            "before" => "Which one it stands before, or last for the end",
            "colour" => return option.help(format!("One of {}", shared::COLOURS.join(", "))),
            "chance" => "How many deals of a stage are won in the end, 0 to 100",
            "days" => "After so many days in a stage a deal stands out, or none",
            "to" => "What its records get, or none for an optional field",
            _ => return option,
        };
        option.help(help)
    });
    options.collect()
}

fn changed(answer: &Value, here: &Here) -> Text {
    if answer["state"].is_string() {
        return crate::job::shown(answer, here);
    }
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
        let says = match numbers_of(one) {
            says if says.is_empty() => text(&one["colour"]).to_owned(),
            says => says,
        };
        Row::new(text(&one["name"]), &says)
    });
    let done = Text::done(&done).rows(&rows.collect::<Vec<_>>());
    match answer["change"].as_str() {
        Some(change) => done.next(&here.command(&format!("record undo {change}"))),
        None => done.next(&here.command("record fields deal")),
    }
}

/// The numbers of a stage, such as "30%, 14 days". Nothing for an option that has none.
pub(crate) fn numbers_of(one: &Value) -> String {
    let chance = one["chance"].as_i64().map(|chance| format!("{chance}%"));
    let days = one["most_days"].as_i64().map(|days| match days {
        1 => "1 day".to_owned(),
        _ => format!("{days} days"),
    });
    let says: Vec<_> = chance.into_iter().chain(days).collect();
    says.join(", ")
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_change_says_what_it_did_and_how_the_list_is_now() {
        let answer = json!({ "change": "m1",
            "did": "removed the stage Demo and moved its 34 deals to Proposal", "options": [
                { "name": "Proposal", "colour": "violet", "chance": 50, "most_days": 1 },
                { "name": "Won", "colour": "green", "chance": 100 } ] });
        let text = changed(&answer, &Here::named("snowblocks")).render(false);
        assert_eq!(
            text,
            "
  ✓ Removed the stage Demo and moved its 34 deals to Proposal

  Proposal  50%, 1 day
  Won       100%

  Next: snowblocks record undo m1

"
        );
    }
}
