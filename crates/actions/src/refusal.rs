//! What an answer of the instance means, in plain words, and what to do then.
use serde_json::{Map, Value};

use crate::action::{Refusal, said};
use crate::client::Voice;
use crate::meaning::left_out;
use crate::operations::{Operation, option};
use crate::outcome::{Outcome, Problem};

/// What means the same for every operation.
pub const EVERYWHERE: &[Refusal] = &[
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
pub const ENDED: &str = "This sign-in does not work any more.";

/// The server waits for its database, and goes on by itself once it is there.
pub const STARTING: &str = "starting";
/// Its database cannot be used, and no waiting changes that.
pub const NEEDS_ATTENTION: &str = "needs_attention";
/// It is being updated, and goes on by itself with this version or another.
pub const UPDATING: &str = "updating";

/// One operation that was sent, and what is known about whoever sent it.
pub struct Asked<'a> {
    pub operation: &'a Operation,
    pub voice: &'a dyn Voice,
    /// What its group knows about refusals, and who may do it. None if nothing in the table is
    /// about this operation.
    pub about: Option<(&'static [Refusal], &'static str)>,
    /// Whether it was sent with a session.
    pub signed_in: bool,
    /// Whether whoever reads the outcome gets a command that sends exactly the same again.
    pub repeats: bool,
}

impl Asked<'_> {
    /// Only a reason from the instance is a refusal. A server error or an answer that this
    /// operation never gives says nothing about what was done.
    pub fn answered(&self, status: u16, body: &str) -> Outcome {
        let json = serde_json::from_str::<Value>(body).ok();
        if (200..300).contains(&status) {
            let expected = self.operation.answers.get(&status);
            return match (expected.map(|answer| answer.has_body), json) {
                (Some(true), Some(answer)) => Outcome::Done(answer),
                (Some(false), _) if body.is_empty() => Outcome::Done(Value::Null),
                _ => self.lost("Something other than Snowblocks answered."),
            };
        }
        if status == 503
            && self.operation.id == "getReadiness"
            && let Some(problem) = json.as_ref().and_then(not_ready)
        {
            return Outcome::NotRun(problem);
        }
        let reason = json.as_ref().and_then(|answer| answer["error"].as_str());
        match reason {
            // It says so before it looks at anything else, so this try did nothing.
            Some(UPDATING) if status == 503 => Outcome::NotRun(updating()),
            Some(reason)
                if (400..500).contains(&status)
                    || (status == 503
                        && matches!(reason, "no_file_folder" | "no_room")
                        && matches!(self.operation.id.as_str(), "uploadFile" | "downloadFile")) =>
            {
                let (message, next) = self.explained(reason, status);
                Outcome::Refused {
                    reason: reason.to_owned(),
                    status,
                    message,
                    next,
                    more: json.as_ref().map_or_default(beside),
                }
            }
            _ => {
                let said = reason.map(|reason| format!(", with the reason {reason}"));
                let said = said.unwrap_or_default();
                self.lost(&format!("The answer was HTTP {status}{said}."))
            }
        }
    }

    /// Nobody can tell whether it was done.
    pub fn lost(&self, message: &str) -> Outcome {
        let operation = self.operation;
        let next = if operation.reads() {
            "Run it again. It changes nothing.".to_owned()
        } else if operation.repeatable() && self.repeats {
            let secrets = operation.fields.iter().map(|field| field.name.as_str());
            let secrets: Vec<_> = secrets.filter(|name| left_out(name)).map(option).collect();
            let first = if secrets.is_empty() {
                "Run the command in repeat.".to_owned()
            } else {
                let secrets = secrets.join(" and ");
                format!("Run the command in repeat, with the same {secrets} as before.")
            };
            format!(
                "{first} It sends exactly the same again, which is never done twice, and the \
                 answer says what became of it."
            )
        } else {
            "It may have been done. Read the current state before you run it again.".to_owned()
        };
        Outcome::Unknown(Problem::new("no_answer", message, next))
    }

    /// A message and the next step.
    fn explained(&self, reason: &str, status: u16) -> (String, String) {
        let advice = self.voice.advice();
        let own = self.about.map_or(&[][..], |(refusals, _)| refusals);
        let known = own
            .iter()
            .chain(EVERYWHERE)
            .find(|one| one.reason == reason);
        let (message, next) = match reason {
            "unauthorized" if self.signed_in => (ENDED, advice.session_ended),
            "unauthorized" => ("Nobody is signed in.", advice.nobody_acts),
            "forbidden" => (
                self.about
                    .map_or("This person may not do it.", |(_, who)| who),
                advice.someone_else,
            ),
            _ => {
                if let Some(known) = known {
                    (known.message, known.next)
                } else {
                    let described = self.operation.answers.get(&status);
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
        (said(message, self.voice), said(next, self.voice))
    }
}

/// What a refusal says beside its reason, such as what is in the way.
fn beside(answer: &Value) -> Map<String, Value> {
    let mut more = answer.as_object().cloned().unwrap_or_default();
    more.remove("error");
    more
}

/// Why the instance cannot do anything now, as it says itself. Commands ask this before they send
/// anything.
fn not_ready(readiness: &Value) -> Option<Problem> {
    match readiness["status"].as_str()? {
        STARTING => Some(Problem::new(
            STARTING,
            "Snowblocks is starting. It waits for its database, so nothing was done.",
            "Try again in a moment. It goes on by itself once PostgreSQL answers. If it stays like \
             this, check on the server that PostgreSQL runs.",
        )),
        UPDATING => Some(updating()),
        NEEDS_ATTENTION => Some(Problem::new(
            NEEDS_ATTENTION,
            "Snowblocks needs attention. It cannot use its database, so nothing was done.",
            "Waiting does not help. The log of the server says why and what to do. Ask the person \
             who runs the instance.",
        )),
        _ => None,
    }
}

/// Nothing was done, because the instance is being updated.
pub fn updating() -> Problem {
    Problem::new(
        UPDATING,
        "Snowblocks is being updated, so nothing was done.",
        "Try again in a minute. It goes on by itself.",
    )
}
