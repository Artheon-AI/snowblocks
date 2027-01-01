//! What an action works with: what it was given, the workspace it is about and the API. Everything
//! that fails here is an `Outcome`, so an action can pass it on with `?`.
use serde_json::{Value, json};

use crate::action::{WORKSPACE, said};
use crate::client::{Client, Question, Risk};
use crate::lookup::{Lookup, one};
use crate::meaning::fill;
use crate::member::ADMIN;
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::words::with_article;

/// What someone is told who is no member of a workspace.
pub const MEMBERS: &str = "Only members of a workspace can see what is in it.";
/// How the advice after a lost answer begins, where an action shows what became of it.
pub const LOOK_FIRST: &str = "Look first";

pub struct Work<'a> {
    client: &'a dyn Client,
    given: &'a Values,
    lookup: Lookup<'a>,
    sent: Values,
    /// Shows better than the table whether this was done.
    look: Option<String>,
}

/// A workspace and the person in it.
pub struct Place {
    /// As the API takes it.
    pub context: Value,
    /// As an answer shows it.
    pub shown: Value,
}

impl<'a> Work<'a> {
    pub fn new(client: &'a dyn Client, given: &'a Values) -> Self {
        Self {
            client,
            given,
            lookup: Lookup::new(client),
            sent: Values::new(),
            look: None,
        }
    }

    /// The value that was given for an argument.
    pub fn given(&self, name: &str) -> &'a Value {
        self.given.get(name).unwrap_or(&Value::Null)
    }

    /// Say which command shows whether this was done, where only the action knows it.
    pub fn looks(&mut self, command: String) {
        self.look = Some(command);
    }

    /// A command in the workspace of this action, or the tool name.
    pub(crate) fn command(&self, command: &str) -> String {
        self.client.command(command, false)
    }

    /// The text that was given for an argument.
    pub fn text(&self, name: &str) -> Option<&'a str> {
        self.given.get(name).and_then(Value::as_str)
    }

    /// All texts that were given for an argument.
    pub fn texts(&self, name: &str) -> Vec<&'a str> {
        let all = self.given.get(name).and_then(Value::as_array);
        all.into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect()
    }

    pub fn flag(&self, name: &str) -> bool {
        self.given.get(name).is_some_and(|value| *value == true)
    }

    /// What was sent last, with IDs in place of names.
    pub const fn sent(&self) -> &Values {
        &self.sent
    }

    /// Whether an agent runs it, which has arguments in place of a command line.
    pub fn is_agent(&self) -> bool {
        self.client.voice().is_agent()
    }

    /// A text of this crate, in the words of the client. See `action::said`.
    pub fn said(&self, text: &str) -> String {
        said(text, self.client.voice())
    }

    /// The name of something in one of our sentences. See `Voice::written`.
    pub fn written<'b>(&self, name: &'b str, ours: &'b str) -> &'b str {
        self.client.voice().written(name, ours)
    }

    /// Who acts, as the API takes it.
    ///
    /// # Errors
    /// Fails if that cannot be found out.
    pub async fn actor(&mut self) -> Result<Value, Outcome> {
        Ok(self.lookup.actor(None).await?)
    }

    /// The name that whoever acts signs in with.
    ///
    /// # Errors
    /// Fails if that cannot be found out.
    pub async fn username(&mut self) -> Result<Value, Outcome> {
        Ok(self.lookup.username().await?)
    }

    /// The workspace that was named, or else the one that the client chooses.
    ///
    /// # Errors
    /// Fails if there is none with this name, or if it is not clear which one is meant.
    pub async fn workspace(&mut self) -> Result<Place, Outcome> {
        if self.lookup.session_ended().await? {
            // The instance has to say it, and refuses this for no other reason.
            self.call("listWorkspaces", json!({})).await?;
        }
        let found = self.lookup.workspace(self.text(WORKSPACE)).await?;
        let shown = |field| found[field].clone();
        // Someone else's place says nothing about what this person may do.
        let theirs = self.lookup.is_theirs();
        Ok(Place {
            context: json!({
                "actor": self.lookup.actor(None).await?,
                "workspace_id": shown("workspace_id"),
                "membership_id": shown("membership_id"),
            }),
            shown: json!({
                "workspace_id": shown("workspace_id"),
                "name": shown("name"),
                "role": if theirs { shown("role") } else { Value::Null },
            }),
        })
    }

    /// The answer to `listBlocks` in the workspace of this action.
    ///
    /// # Errors
    /// Says that nothing was sent yet.
    pub async fn blocks(&mut self, place: &Place) -> Result<Value, Outcome> {
        let id = text(&place.context["workspace_id"]);
        Ok(self.lookup.blocks(id).await?)
    }

    /// Run an operation of the API. What a client knows by itself is filled in.
    ///
    /// # Errors
    /// Gives whatever became of it, if it was not done.
    pub async fn call(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
        let mut values = match values {
            Value::Object(values) => values,
            _ => Values::new(),
        };
        let operation = self.client.operation(id)?;
        let filled = fill(self.client, operation, &mut values).await;
        self.sent = values;
        filled?;
        match self.client.call(operation, &self.sent).await {
            Outcome::Done(answer) => Ok(answer),
            failed => Err(failed),
        }
    }

    /// Read what an action needs before it changes something. Unlike a lookup, a refusal of it is
    /// the refusal of the action.
    ///
    /// # Errors
    /// Gives the refusal, or says that nothing was changed.
    pub async fn look(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
        match self.call(id, values).await {
            Err(Outcome::Unknown(problem)) => Err(Problem::new(
                "lookup_failed",
                format!(
                    "Nothing was changed, because {id} failed. {}",
                    problem.message
                ),
                "Run it again.",
            )
            .into()),
            answer => answer,
        }
    }

    /// The same about a workspace, for an operation that takes nothing else.
    ///
    /// # Errors
    /// Gives the refusal, or says that nothing was sent yet.
    pub async fn find(&mut self, id: &str, place: &Place) -> Result<Value, Outcome> {
        self.look(id, place.context.clone()).await
    }

    /// Stop someone who may not do it, instead of asking them to confirm what the instance will
    /// refuse. `who` says who may.
    ///
    /// # Errors
    /// Fails if they have none of these roles.
    pub fn only(&self, roles: &[&str], place: &Place, who: &str) -> Result<(), Outcome> {
        if roles.contains(&text(&place.shown["role"])) {
            return Ok(());
        }
        let next = self.standing(self.client.voice().advice().someone_else);
        Err(Problem::new("forbidden", self.said(who), next).into())
    }

    /// Stop someone who only reads, before anything else tells them how to go on.
    ///
    /// # Errors
    /// Fails if this person is a Viewer.
    pub fn changes(&self, place: &Place, who: &str) -> Result<(), Outcome> {
        match text(&place.shown["role"]) {
            "viewer" => self.only(&[], place, who),
            _ => Ok(()),
        }
    }

    /// Stop an agent that would make someone an Admin. Such a person can let in others and take
    /// away what everyone works with, and a program does not always ask before it calls a tool.
    /// `command` is how the person does it.
    ///
    /// # Errors
    /// Fails if this is an agent and the role is Admin.
    pub fn gives(&self, role: &str, command: &str) -> Result<(), Problem> {
        if role != ADMIN || !self.client.voice().is_agent() {
            return Ok(());
        }
        Err(Problem::new(
            "only_the_person",
            "No agent can make someone an Admin, so nothing was done.",
            format!(
                "Tell your person to do it: in Settings, Workspace, or with snowblocks {command} \
                 in a terminal."
            ),
        ))
    }

    /// Whether the person confirmed by this name what nobody can take back.
    pub fn confirms(&self, name: &str) -> bool {
        self.client.confirms(name)
    }

    /// Say what happens and let the person confirm it.
    ///
    /// # Errors
    /// Fails if nobody does.
    pub fn ask(&self, risk: &Risk<'_>) -> Result<(), Outcome> {
        self.client.ask(risk)
    }

    /// Something that is no secret and that the action lacks. None if nobody can be asked.
    pub fn missing(&self, question: &Question) -> Option<String> {
        self.client.missing(question)
    }

    /// A secret that was given for this argument, or that a terminal asks for. `what` is what people
    /// call it.
    ///
    /// # Errors
    /// Says that there is none.
    pub fn secret(&self, name: &str, what: &str) -> Result<String, Outcome> {
        Ok(self.client.secret(name, what, self.text(name))?)
    }

    /// What to do with a link to another instance, which says that it is at this address.
    pub(crate) fn elsewhere(&self, address: Option<&str>) -> String {
        self.client.elsewhere(address)
    }

    /// Who the person is in this workspace, before what they can do about it.
    fn standing(&self, next: &str) -> String {
        let place = self.lookup.known().filter(|_| self.lookup.is_theirs());
        let known = place.and_then(|place| {
            let name = self.written(place["name"].as_str()?, "this workspace");
            Some((place["role"].as_str()?, name))
        });
        match known {
            // Nobody else may either.
            Some(("owner", name)) => format!(
                "You are the Owner in {name}. To hand that over to someone else: {}.",
                self.client.command("workspace transfer NAME", false)
            ),
            Some((role, name)) => format!("You are {} in {name}. {next}", with_article(role)),
            None => next.to_owned(),
        }
    }

    /// Say what only this action knows about a failure: who may do it, and what shows whether it
    /// was done.
    #[must_use]
    pub fn explained(&self, who: &str, look: Option<&str>, outcome: Outcome) -> Outcome {
        match outcome {
            Outcome::Refused {
                reason,
                status,
                next,
                more,
                ..
            } if reason == "forbidden" => Outcome::Refused {
                reason,
                status,
                // Also if it was refused what it reads first.
                message: self.said(who),
                next: if who == MEMBERS {
                    let list = self.client.command("workspace list", false);
                    format!("{list} shows those that you belong to.")
                } else {
                    self.standing(&next)
                },
                more,
            },
            // An action that knows more about it than this has said so.
            Outcome::Unknown(problem) if problem.has("next_command") => Outcome::Unknown(problem),
            Outcome::Unknown(mut problem) => {
                let Some(look) = self.look.as_deref().or(look) else {
                    return Outcome::Unknown(problem);
                };
                let said = &problem.message;
                problem.message = format!("Nobody knows whether this was done. {said}");
                let look = self.client.command(look, true);
                if self.client.voice().has_next_command() {
                    problem.next = format!("{LOOK_FIRST} with next_command. {}", problem.next);
                    Outcome::Unknown(problem.with("next_command", look.into()))
                } else {
                    problem.next = format!("{LOOK_FIRST} with {look}. {}", problem.next);
                    Outcome::Unknown(problem)
                }
            }
            other => other,
        }
    }
}

/// The one block with this name or ID.
///
/// # Errors
/// Names those that fit or come close, if there is not exactly one.
pub fn block(blocks: &Value, wanted: &str) -> Result<Value, Outcome> {
    let known = blocks["blocks"].as_array().map_or(&[][..], Vec::as_slice);
    Ok(one("block", wanted, known, "block_id", "name")?)
}
