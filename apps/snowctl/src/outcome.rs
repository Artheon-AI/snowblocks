//! What became of a command: the JSON on standard output and the exit code.
use serde_json::{Value, json};

#[derive(Debug)]
pub(crate) enum Outcome {
    /// The app did it. Holds its answer, or null when it says no more than that.
    Done(Value),
    /// The app refused, and `reason` is what it said.
    Refused {
        reason: String,
        status: u16,
        next: String,
    },
    /// Nothing reached the app.
    NotRun(Problem),
    /// It was sent, and nobody can tell whether it was done.
    Unknown(Problem),
}

#[derive(Debug)]
pub(crate) struct Problem {
    /// A short name for programs.
    pub(crate) error: &'static str,
    pub(crate) message: String,
    /// What to do about it.
    pub(crate) next: String,
}

impl Problem {
    pub(crate) fn new(
        error: &'static str,
        message: impl Into<String>,
        next: impl Into<String>,
    ) -> Self {
        Self {
            error,
            message: message.into(),
            next: next.into(),
        }
    }
}

impl Outcome {
    pub(crate) const fn exit_code(&self) -> u8 {
        match self {
            Self::Done(_) => 0,
            Self::Refused { .. } => 1,
            Self::NotRun(_) | Self::Unknown(_) => 2,
        }
    }

    /// `person` ran `command`, as far as both are known.
    pub(crate) fn output(self, command: Option<&str>, person: Option<&str>) -> Value {
        let (outcome, mut output) = match self {
            Self::Done(answer) => return answer,
            Self::Refused {
                reason,
                status,
                next,
            } => (
                "refused",
                json!({ "error": reason, "status": status, "next": next }),
            ),
            Self::NotRun(problem) => ("not_run", problem.output()),
            Self::Unknown(problem) => ("unknown", problem.output()),
        };
        output["outcome"] = outcome.into();
        output["command"] = command.into();
        output["as"] = person.into();
        output
    }
}

impl Problem {
    fn output(self) -> Value {
        json!({ "error": self.error, "message": self.message, "next": self.next })
    }
}
