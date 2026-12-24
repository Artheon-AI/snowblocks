//! What became of a command: the JSON on standard output and the exit code.
use serde_json::{Map, Value, json};

#[derive(Debug)]
pub(crate) enum Outcome {
    /// The app did it. Holds its answer, or null when it says no more than that.
    Done(Value),
    /// The app refused, and `reason` is what it said.
    Refused {
        reason: String,
        status: u16,
        next: String,
        /// What else is known, by name. Also in a `Problem`.
        more: Map<String, Value>,
    },
    /// The app answers, and something about it is not as it should be.
    Wrong(Problem),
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
    more: Map<String, Value>,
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
            more: Map::new(),
        }
    }
}

impl Outcome {
    pub(crate) const fn exit_code(&self) -> u8 {
        match self {
            Self::Done(_) => 0,
            Self::Refused { .. } | Self::Wrong(_) => 1,
            Self::NotRun(_) | Self::Unknown(_) => 2,
        }
    }

    /// Say one more thing about a failure.
    pub(crate) fn with(mut self, name: &str, value: Value) -> Self {
        match &mut self {
            Self::Done(_) => {}
            Self::Refused { more, .. } => {
                more.insert(name.to_owned(), value);
            }
            Self::Wrong(problem) | Self::NotRun(problem) | Self::Unknown(problem) => {
                problem.more.insert(name.to_owned(), value);
            }
        }
        self
    }

    /// `person` ran `command`, as far as both are known.
    pub(crate) fn output(self, command: Option<&str>, person: Option<&str>) -> Value {
        let (outcome, mut output, more) = match self {
            Self::Done(answer) => return answer,
            Self::Refused {
                reason,
                status,
                next,
                more,
            } => (
                "refused",
                json!({ "error": reason, "status": status, "next": next }),
                more,
            ),
            Self::Wrong(problem) => ("wrong", problem.output(), problem.more),
            Self::NotRun(problem) => ("not_run", problem.output(), problem.more),
            Self::Unknown(problem) => ("unknown", problem.output(), problem.more),
        };
        output["outcome"] = outcome.into();
        output["command"] = command.into();
        output["as"] = person.into();
        for (name, value) in more {
            output[name] = value;
        }
        output
    }
}

impl Problem {
    fn output(&self) -> Value {
        json!({ "error": self.error, "message": self.message, "next": self.next })
    }
}
