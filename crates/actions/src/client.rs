//! What whoever runs an action provides: the way to the API, the choice of a workspace when nobody
//! names one, and how to speak to whoever reads the answer.
use std::pin::Pin;

use serde_json::{Map, Value};

use crate::lookup::choices;
use crate::operations::{Operation, Values};
use crate::outcome::{Outcome, Problem};

/// It can be sent to another thread, because a server answers on several.
pub type Pending<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// With whose session something is asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Who {
    /// The person who acts.
    Me,
    /// One of the `others` of a client, by its place there.
    Other(usize),
    /// Nobody, for what the instance tells everyone.
    Nobody,
}

/// A workspace that was chosen by its name or ID, and why.
pub struct Chosen {
    pub what: String,
    /// What an answer says about the choice, for a client that says so.
    pub because: Map<String, Value>,
    /// Where the name comes from, unless someone just gave it. Said when nothing has this name.
    pub from: Option<String>,
}

impl Chosen {
    /// Someone named it for this action, or there is no other.
    pub fn named(what: &str) -> Self {
        Self {
            what: what.to_owned(),
            because: Map::new(),
            from: None,
        }
    }
}

/// Something that nobody can take back.
pub struct Risk<'a> {
    /// What happens, and to whom. Each line stands alone, even when a name contains a line break.
    pub happens: Vec<String>,
    /// The name of what goes, which confirms it.
    pub name: &'a str,
    /// The action that does it, such as `block share`.
    pub command: &'a str,
    /// What was given for the thing itself, or for each of several. Empty if the workspace is all
    /// it needs.
    pub what: &'a [&'a str],
}

/// Something that an action lacks and a person may know.
pub struct Question {
    /// What it is about. Can be empty.
    pub about: String,
    pub ask: String,
}

/// What someone can do about it, in the words of the client.
#[derive(Clone, Copy)]
pub struct Advice {
    pub nobody_acts: &'static str,
    pub session_ended: &'static str,
    pub someone_else: &'static str,
}

/// How a client calls things, so that one text fits a command line and the tools of an agent.
pub trait Voice: Sync {
    /// An argument of the action that runs, such as `--part`.
    fn argument(&self, name: &str) -> String;

    /// An action with this whole name, such as `block list`.
    fn action(&self, name: &str) -> String;

    fn advice(&self) -> Advice;

    /// Whether an answer has the whole next step in `next_command`, ready to run. Otherwise its
    /// advice names the action.
    fn has_next_command(&self) -> bool {
        true
    }

    /// A text that someone wrote, such as the name of a block, in a sentence of ours. A client
    /// whose reader could follow it as an instruction says `ours` in its place, and shows the text
    /// only in the fields of an answer.
    fn written<'a>(&self, text: &'a str, _ours: &'a str) -> &'a str {
        text
    }

    /// Whether whoever calls is an agent and not the person it acts for.
    fn is_agent(&self) -> bool {
        false
    }
}

pub trait Client: Sync {
    fn voice(&self) -> &dyn Voice;

    /// # Errors
    /// Fails if the description of the API has no operation with this name.
    fn operation(&self, id: &str) -> Result<&Operation, Problem>;

    /// Send exactly these values.
    fn send<'a>(
        &'a self,
        operation: &'a Operation,
        values: &'a Values,
        who: Who,
    ) -> Pending<'a, Outcome>;

    /// Send what the action itself is about, always as the person who acts. A client can add what
    /// it knows about the outcome.
    fn call<'a>(&'a self, operation: &'a Operation, values: &'a Values) -> Pending<'a, Outcome> {
        self.send(operation, values, Who::Me)
    }

    /// Whether there is someone who acts.
    fn signed_in(&self) -> bool {
        true
    }

    /// How many others can be asked for an ID that the person is not told.
    fn others(&self) -> usize {
        0
    }

    /// The agent that works in this terminal for the person, as it calls itself. None for a person,
    /// and where the instance knows the agent by its access.
    fn agent(&self) -> Option<&str> {
        None
    }

    /// The IDs of a workspace come from someone else, because the person has none with this name.
    fn borrowed(&self, _workspace: &str, _from: usize) {}

    /// The workspace that an action is about. `wanted` is what was given for it, `instance` the ID
    /// of the instance and `mine` the workspaces of the person.
    ///
    /// # Errors
    /// Says that it is not clear which one is meant. Nobody takes the first of several.
    fn choose(
        &self,
        wanted: Option<&str>,
        _instance: Option<&str>,
        mine: &[Value],
    ) -> Result<Chosen, Problem> {
        match (wanted, mine) {
            (Some(wanted), _) => Ok(Chosen::named(wanted)),
            (None, [only]) => Ok(Chosen::named(crate::text(&only["workspace_id"]))),
            (None, []) => Err(Problem::new(
                "no_workspace",
                "You belong to no workspace yet.",
                "Ask someone to invite you, or create one if you administer the instance.",
            )),
            (None, _) => {
                let next = format!(
                    "Name one of them with {}.",
                    self.voice().argument("workspace")
                );
                let all: Vec<_> = mine.iter().collect();
                Err(Problem::new(
                    "unclear_workspace",
                    "It is not clear which workspace you mean, because you have several.",
                    next,
                )
                .with("choices", choices(&all, "workspace_id", "name")))
            }
        }
    }

    /// The action is about this workspace.
    fn settle(&self, _workspace: &Value, _chosen: &Chosen) {}

    /// How to run this in the same workspace, such as `block list`. `exactly` is for what must not
    /// happen anywhere else, whatever is chosen by then.
    fn command(&self, command: &str, _exactly: bool) -> String {
        let mut words = command.splitn(3, ' ');
        let name = [words.next(), words.next()].map(Option::unwrap_or_default);
        self.voice().action(&name.join(" "))
    }

    /// Whether the person confirmed by this name what nobody can take back. By default that is up to
    /// whatever runs the action, such as the app of an agent, which asks before it calls.
    fn confirms(&self, _name: &str) -> bool {
        true
    }

    /// Say what happens and let the person confirm it, after `confirms` said no.
    ///
    /// # Errors
    /// Says that nobody confirmed it.
    fn ask(&self, risk: &Risk<'_>) -> Result<(), Outcome> {
        let message = "Nothing was changed, because nobody confirmed it.";
        Err(Problem::new("not_confirmed", message, &risk.happens.join("\n")).into())
    }

    /// Something that is no secret and that the action lacks. None if nobody can be asked.
    fn missing(&self, _question: &Question) -> Option<String> {
        None
    }

    /// A secret that an action needs. `what` is what people call it, and `given` is what was given
    /// for this argument. A terminal reads it unseen, and nobody should see it in a command.
    ///
    /// # Errors
    /// Says that there is none.
    fn secret(&self, name: &str, what: &str, given: Option<&str>) -> Result<String, Problem> {
        given.map(str::to_owned).ok_or_else(|| {
            let next = format!("Give it in {}.", self.voice().argument(name));
            Problem::new("usage", format!("The {what} is missing."), next)
        })
    }

    /// What to do with a link to another instance than this one. Whoever wrote the link chose
    /// `address`, so an agent is not told it as advice.
    fn elsewhere(&self, _address: Option<&str>) -> String {
        "It cannot be used from here. The person can open the link in a browser.".to_owned()
    }
}
