//! What became of a command: the JSON on standard output and the exit code.
use serde_json::{Map, Value, json};

/// Where a command acted and why, in every answer.
pub const PLACE: &str = "where";

#[derive(Debug)]
pub enum Outcome {
    /// The app did it. Holds its answer, or null when it says no more than that.
    Done(Value),
    /// The app refused, and `reason` is what it said.
    Refused {
        reason: String,
        status: u16,
        message: String,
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
pub struct Problem {
    /// A short name for programs.
    pub error: &'static str,
    pub message: String,
    /// What to do about it.
    pub next: String,
    more: Map<String, Value>,
}

impl Problem {
    pub fn new(error: &'static str, message: impl Into<String>, next: impl Into<String>) -> Self {
        Self {
            error,
            message: message.into(),
            next: next.into(),
            more: Map::new(),
        }
    }

    /// Whether something more is said about it under this name.
    pub(crate) fn has(&self, name: &str) -> bool {
        self.more.contains_key(name)
    }

    /// Say one more thing about it.
    #[must_use]
    pub fn with(mut self, name: &str, value: Value) -> Self {
        self.more.insert(name.to_owned(), value);
        self
    }
}

/// A problem comes before anything was sent.
impl From<Problem> for Outcome {
    fn from(problem: Problem) -> Self {
        Self::NotRun(problem)
    }
}

impl Outcome {
    pub const fn exit_code(&self) -> u8 {
        match self {
            Self::Done(_) => 0,
            Self::Refused { .. } | Self::Wrong(_) => 1,
            Self::NotRun(_) | Self::Unknown(_) => 2,
        }
    }

    /// Say one more thing about a failure.
    #[must_use]
    pub fn with(mut self, name: &str, value: Value) -> Self {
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

    /// Say where it acted, except in an answer that is no object, such as those of `api`.
    #[must_use]
    pub fn at(self, place: Value) -> Self {
        match self {
            Self::Done(Value::Object(mut answer)) => {
                answer.insert(PLACE.to_owned(), place);
                Self::Done(Value::Object(answer))
            }
            failed => failed.with(PLACE, place),
        }
    }

    /// What to print after `command`, as far as it is known.
    pub fn output(self, command: Option<&str>) -> Value {
        let (outcome, mut output, more) = match self {
            Self::Done(answer) => return answer,
            Self::Refused {
                reason,
                status,
                message,
                next,
                more,
            } => (
                "refused",
                json!({ "error": reason, "status": status, "message": message, "next": next }),
                more,
            ),
            Self::Wrong(problem) => ("wrong", problem.output(), problem.more),
            Self::NotRun(problem) => ("not_run", problem.output(), problem.more),
            Self::Unknown(problem) => ("unknown", problem.output(), problem.more),
        };
        output["outcome"] = outcome.into();
        output["command"] = command.into();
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
