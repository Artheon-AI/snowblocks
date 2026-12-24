//! What a command for people works with: the person, what they typed, and the workspace it is
//! about. Everything that fails here is an `Outcome`, so a command can pass it on with `?`.
use clap::ArgMatches;
use serde_json::{Value, json};

use crate::app::{App, Call};
use crate::lookup::{Lookup, one};
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::output;
use crate::program::Caller;
use crate::table::Entry;
use crate::text::Text;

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

    /// The workspace that `-w` names, or else the only one the person has.
    pub(crate) async fn workspace(&mut self) -> Result<Place, Outcome> {
        if self.lookup.session_ended().await? {
            // The instance has to say it, and refuses this for no other reason.
            self.call("listWorkspaces", json!({})).await?;
        }
        let found = self.lookup.workspace(self.text("workspace")).await?;
        let shown = |field| found[field].clone();
        Ok(Place {
            context: json!({
                "actor": self.lookup.actor(None).await?,
                "workspace_id": shown("workspace_id"),
                "membership_id": shown("membership_id"),
            }),
            shown: json!({
                "workspace_id": shown("workspace_id"),
                "name": shown("name"),
                "role": shown("role"),
            }),
        })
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
        let cookie = Some(self.caller.cookie.as_str());
        Ok(self.app.send(operation, values, cookie).await.0)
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
                message,
                next,
                more,
            } if reason == "forbidden" => {
                let place = self.lookup.known().filter(|_| self.lookup.is_theirs());
                let role = place.and_then(|place| Some((place["role"].as_str()?, &place["name"])));
                let next = match role {
                    Some((role, name)) => {
                        let name = name.as_str().unwrap_or_default();
                        format!("You are {} in {name}. {next}", title(role))
                    }
                    None => next,
                };
                Outcome::Refused {
                    reason,
                    status,
                    message,
                    next,
                    more,
                }
            }
            Outcome::Unknown(mut problem) => {
                let Some(look) = entry.look else {
                    return Outcome::Unknown(problem);
                };
                let said = &problem.message;
                problem.message = format!("Nobody knows whether this was done. {said}");
                problem.next = format!("Look first with next_command. {}", problem.next);
                let look = self.call.here.command(look);
                Outcome::Unknown(problem.with("next_command", look.into()))
            }
            other => other,
        }
    }
}

/// A role as the app writes it in a sentence.
fn title(role: &str) -> &str {
    match role {
        "owner" => "the Owner",
        "admin" => "an Admin",
        "editor" => "an Editor",
        "viewer" => "a Viewer",
        other => other,
    }
}

/// The one block with this name or ID.
pub(crate) fn block(blocks: &Value, wanted: &str) -> Result<Value, Outcome> {
    let known = blocks["blocks"].as_array().map_or(&[][..], Vec::as_slice);
    Ok(one("block", wanted, known, "block_id", "name")?)
}
