//! What it means when the instance refuses something, in plain words, and what to do then.
use crate::operations::Operation;
use crate::program::Words;
use crate::table::{self, Refusal};

/// The same for every operation.
const EVERYWHERE: &[Refusal] = &[
    Refusal {
        reason: "invalid_credentials",
        message: "The name or the password is wrong.",
        next: "Check both and run it again.",
    },
    Refusal {
        reason: "invalid_request",
        message: "Snowblocks could not use these values.",
        next: "Check the form of each, and whether they fit together.",
    },
    Refusal {
        reason: "invalid_name",
        message: "This name does not work.",
        next: "Use 1 to 100 characters.",
    },
    Refusal {
        reason: "restored",
        message: "The workspace went back to an earlier state meanwhile, so nothing was saved.",
        next: "Look at it again, then decide.",
    },
    Refusal {
        reason: "rate_limited",
        message: "There were too many tries in a short time.",
        next: "Wait a minute and run it again.",
    },
    Refusal {
        reason: "busy",
        message: "Snowblocks is busy with the same work for others.",
        next: "Wait a minute and run it again.",
    },
    Refusal {
        reason: "too_many_today",
        message: "There were too many tries today.",
        next: "Wait until tomorrow.",
    },
];

/// For whoever has a session that the instance does not take any more.
pub(crate) const ENDED: &str = "This sign-in does not work any more.";

/// A message and the next step.
pub(crate) fn explained(
    words: &Words,
    operation: &Operation,
    reason: &str,
    status: u16,
    signed_in: bool,
) -> (String, String) {
    let about = table::about(&operation.id);
    let own = about.map_or(&[][..], |(group, _)| group.refusals);
    let known = own
        .iter()
        .chain(EVERYWHERE)
        .find(|one| one.reason == reason);
    let (message, next) = match reason {
        "unauthorized" if signed_in => (ENDED, words.session_ended),
        "unauthorized" => ("Nobody is signed in.", words.nobody_acts),
        "forbidden" => (
            about.map_or("This person may not do it.", |(_, entry)| entry.who),
            words.someone_else,
        ),
        _ => {
            if let Some(known) = known {
                (known.message, known.next)
            } else {
                let described = operation.answers.get(&status);
                let described = described.map_or("", |answer| answer.description.as_str());
                let advice = if status == 409 {
                    "Read the current state and decide again from there."
                } else {
                    "Check the values."
                };
                return (
                    format!("Snowblocks refused it with the reason {reason}."),
                    format!("{described} {advice}").trim_start().to_owned(),
                );
            }
        }
    };
    (message.to_owned(), next.to_owned())
}
