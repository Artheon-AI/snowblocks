//! What a command for people works with: the person, what they typed, and the workspace it is
//! about. Everything that fails here is an `Outcome`, so a command can pass it on with `?`.
use clap::ArgMatches;
use serde_json::{Value, json};

use crate::app::{App, Call};
use crate::choice::{self, Choice};
use crate::lookup::{Lookup, one};
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here, LOOK_FIRST};
use crate::program::Caller;
use crate::store::ChosenWorkspace;
use crate::table::Entry;
use crate::text::Text;
use crate::{block, logout};

pub(crate) struct Work<'a> {
    pub(crate) app: &'a App<'a>,
    pub(crate) typed: &'a ArgMatches,
    caller: &'a Caller,
    lookup: Lookup<'a>,
    call: &'a mut Call,
}

/// A workspace and the person in it.
pub(crate) struct Place {
    /// As the API takes it.
    pub(crate) context: Value,
    /// As an answer shows it.
    pub(crate) shown: Value,
}

impl<'a> Work<'a> {
    pub(crate) const fn new(
        app: &'a App<'a>,
        caller: &'a Caller,
        typed: &'a ArgMatches,
        call: &'a mut Call,
    ) -> Self {
        Self {
            app,
            typed,
            caller,
            lookup: Lookup::new(app, Some(caller)),
            call,
        }
    }

    /// What was typed for an option or in this place.
    pub(crate) fn text(&self, name: &str) -> Option<&'a str> {
        self.typed.get_one::<String>(name).map(String::as_str)
    }

    /// How to run another command in the same place.
    pub(crate) fn here(&self) -> Here {
        self.call.here.at(self.app.place())
    }

    /// Whether a program reads the answer.
    pub(crate) const fn is_for_programs(&self) -> bool {
        self.call.json
    }

    /// Who acts, and with which session.
    pub(crate) const fn caller(&self) -> &Caller {
        self.caller
    }

    /// Who acts, as the API takes it.
    pub(crate) async fn actor(&mut self) -> Result<Value, Outcome> {
        Ok(self.lookup.actor(None).await?)
    }

    /// Use this workspace from now on, for whoever acts and at this instance. `mine` are all of
    /// theirs. Answers with the one that commands use now, because something else can come first.
    pub(crate) async fn keep_workspace(
        &mut self,
        workspace: &Value,
        mine: &[Value],
    ) -> Result<Value, Outcome> {
        choice::check_folder()?;
        let actor = self.actor().await?;
        let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
        let instance_id = text(&actor["instance_id"]);
        let username = &self.caller.name;
        self.app.store()?.use_workspace(ChosenWorkspace {
            address: self.app.origin().to_owned(),
            instance_id: instance_id.clone(),
            username: username.clone(),
            workspace_id: text(&workspace["workspace_id"]),
            name: text(&workspace["name"]),
        })?;
        let now = choice::workspace(self.app, None, Some((&instance_id, username)), mine)?;
        let named = |one: &&Value| [&one["workspace_id"], &one["name"]].contains(&&json!(now.what));
        let used = mine.iter().find(named).cloned();
        let used = used.unwrap_or_else(|| json!({ "name": now.what }));
        Ok(Choice::workspace(&used, &now.because))
    }

    /// The workspace that `-w` names, or else the one that `choice` finds.
    pub(crate) async fn workspace(&mut self) -> Result<Place, Outcome> {
        if self.lookup.session_ended().await? {
            // The instance has to say it, and refuses this for no other reason.
            self.call("listWorkspaces", json!({})).await?;
        }
        let found = self.lookup.workspace(self.text("workspace")).await?;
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

    /// Read what a command needs before it changes something. Unlike a lookup, a refusal of it is
    /// the refusal of the command.
    pub(crate) async fn find(&mut self, id: &str, place: &Place) -> Result<Value, Outcome> {
        self.look(id, place.context.clone()).await
    }

    /// The same for what is in no workspace, such as an account.
    pub(crate) async fn look(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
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

    /// Stop someone who may not do it, instead of asking them to confirm what the instance will
    /// refuse. `who` says who may.
    pub(crate) fn only(&self, roles: &[&str], place: &Place, who: &str) -> Result<(), Outcome> {
        let role = place.shown["role"].as_str().unwrap_or_default();
        if roles.contains(&role) {
            return Ok(());
        }
        Err(Problem::new(
            "forbidden",
            who,
            self.standing(self.app.words().someone_else),
        )
        .into())
    }

    /// Who the person is in this workspace, before what they can do about it.
    fn standing(&self, next: &str) -> String {
        let place = self.lookup.known().filter(|_| self.lookup.is_theirs());
        match place.and_then(|place| Some((place["role"].as_str()?, place["name"].as_str()?))) {
            // Nobody else may either.
            Some(("owner", name)) => format!(
                "You are the Owner in {name}, and only {} makes someone else that.",
                self.here().command("workspace transfer NAME")
            ),
            Some((role, name)) => format!("You are {} in {name}. {next}", with_article(role)),
            None => next.to_owned(),
        }
    }

    /// The answer to `listBlocks` in the workspace of this command.
    pub(crate) async fn blocks(&mut self, place: &Place) -> Result<Value, Outcome> {
        let id = place.context["workspace_id"].as_str().unwrap_or_default();
        Ok(self.lookup.blocks(id).await?)
    }

    /// Run an operation of the API. What a client knows by itself is filled in. The record keeps
    /// what was sent last.
    pub(crate) async fn call(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
        let mut values = match values {
            Value::Object(values) => values,
            _ => Values::new(),
        };
        let operation = self.app.operation(id)?;
        let outcome = self.app.call(operation, Some(self.caller), &mut values);
        let outcome = outcome.await;
        self.call.sent = values;
        match outcome? {
            Outcome::Done(answer) => Ok(answer),
            failed => Err(failed),
        }
    }

    /// Send exactly these values, for a command that reads the same again and again.
    pub(crate) async fn read(&mut self, id: &str, values: &Values) -> Result<Outcome, Outcome> {
        self.call.sent.clone_from(values);
        let operation = self.app.operation(id)?;
        let session = Some(&self.caller.session);
        Ok(self.app.send(operation, values, session).await.0)
    }

    /// Print one of several things right away, as a line of JSON or as text.
    pub(crate) fn print(&self, value: &Value, text: fn(&Value) -> Text) -> Result<(), Outcome> {
        output::event(value, text, self.call).map_err(|error| {
            let next = "Run it again, and read all of it.";
            Problem::new("nobody_reads", error.to_string(), next).into()
        })
    }

    /// Say what only this command knows about a failure.
    pub(crate) fn explained(&self, entry: &Entry, outcome: Outcome) -> Outcome {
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
                message: entry.who.to_owned(),
                next: if entry.who == block::MEMBERS {
                    let list = self.here().command("workspace list");
                    format!("{list} shows those that you belong to.")
                } else {
                    self.standing(&next)
                },
                more,
            },
            Outcome::Unknown(mut problem) => {
                // After a logout there is no session to look with.
                let look = entry.look.filter(|_| problem.error != logout::MAY_BE_OPEN);
                let Some(look) = look else {
                    return Outcome::Unknown(problem);
                };
                let said = &problem.message;
                problem.message = format!("Nobody knows whether this was done. {said}");
                problem.next = format!("{LOOK_FIRST} with next_command. {}", problem.next);
                let look = self.here().exactly(look);
                Outcome::Unknown(problem.with("next_command", look.into()))
            }
            other => other,
        }
    }
}

/// A role as the app writes it in a sentence.
pub(crate) fn with_article(role: &str) -> &str {
    match role {
        "owner" => "the Owner",
        "admin" => "an Admin",
        "editor" => "an Editor",
        "viewer" => "a Viewer",
        other => other,
    }
}

/// A role as the app writes it in a list.
pub(crate) fn role_name(role: &str) -> &str {
    with_article(role)
        .split_once(' ')
        .map_or(role, |(_, name)| name)
}

/// The one block with this name or ID.
pub(crate) fn block(blocks: &Value, wanted: &str) -> Result<Value, Outcome> {
    let known = blocks["blocks"].as_array().map_or(&[][..], Vec::as_slice);
    Ok(one("block", wanted, known, "block_id", "name")?)
}
