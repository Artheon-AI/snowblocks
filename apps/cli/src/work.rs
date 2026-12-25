//! What a command for people works with: the person, what they typed, and the workspace it is
//! about. Everything that fails here is an `Outcome`, so a command can pass it on with `?`.
//!
//! Most of it is what the shared actions work with too, and is passed on to them.
use clap::ArgMatches;
use serde_json::{Value, json};
use snowblocks_actions as actions;

use crate::app::{App, Call};
use crate::choice::{self, Choice};
use crate::client::Person;
use crate::logout;
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Caller;
use crate::store::ChosenWorkspace;
use crate::table::Entry;
use crate::text::Text;

pub(crate) use snowblocks_actions::work::{Place, with_article};

pub(crate) struct Work<'a> {
    pub(crate) app: &'a App<'a>,
    pub(crate) typed: &'a ArgMatches,
    pub(crate) person: &'a Person<'a>,
    caller: &'a Caller,
    entry: &'static Entry,
    shared: actions::Work<'a>,
    call: &'a mut Call,
}

impl<'a> Work<'a> {
    /// `given` is what was typed, as the shared actions take it.
    pub(crate) fn new(
        entry: &'static Entry,
        person: &'a Person<'a>,
        caller: &'a Caller,
        typed: &'a ArgMatches,
        given: &'a Values,
        call: &'a mut Call,
    ) -> Self {
        Self {
            app: person.app(),
            typed,
            person,
            caller,
            entry,
            shared: actions::Work::new(person, given),
            call,
        }
    }

    /// What was typed for an option or in this place.
    pub(crate) fn text(&self, name: &str) -> Option<&'a str> {
        self.typed.get_one::<String>(name).map(String::as_str)
    }

    /// How to run another command in the same place.
    pub(crate) fn here(&self) -> Here {
        self.person.here()
    }

    /// Whether a program reads the answer.
    pub(crate) const fn is_for_programs(&self) -> bool {
        self.person.for_programs
    }

    /// Who acts, and with which session.
    pub(crate) const fn caller(&self) -> &Caller {
        self.caller
    }

    /// Do what the shared action of this command does.
    pub(crate) async fn act(&mut self) -> Result<Value, Outcome> {
        match self.entry.action {
            Some(action) => action.with(&mut self.shared).await,
            None => Err(self.app.not_signed_in().into()),
        }
    }

    /// Who acts, as the API takes it.
    pub(crate) async fn actor(&mut self) -> Result<Value, Outcome> {
        self.shared.actor().await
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
        self.shared.workspace().await
    }

    /// Read what a command needs before it changes something. Unlike a lookup, a refusal of it is
    /// the refusal of the command.
    pub(crate) async fn find(&mut self, id: &str, place: &Place) -> Result<Value, Outcome> {
        self.look(id, place.context.clone()).await
    }

    /// The same for what is in no workspace, such as an account.
    pub(crate) async fn look(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
        self.shared.look(id, values).await
    }

    /// Stop someone who may not do it, instead of asking them to confirm what the instance will
    /// refuse. `who` says who may.
    pub(crate) fn only(&self, roles: &[&str], place: &Place, who: &str) -> Result<(), Outcome> {
        self.shared.only(roles, place, who)
    }

    /// The answer to `listBlocks` in the workspace of this command.
    pub(crate) async fn blocks(&mut self, place: &Place) -> Result<Value, Outcome> {
        self.shared.blocks(place).await
    }

    /// Run an operation of the API. What a client knows by itself is filled in. The record keeps
    /// what was sent last.
    pub(crate) async fn call(&mut self, id: &str, values: Value) -> Result<Value, Outcome> {
        self.shared.call(id, values).await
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

    /// Say what only this command knows about a failure, and leave what is known about the call.
    pub(crate) fn end(self, entry: &Entry, answer: Result<Value, Outcome>) -> Outcome {
        self.call.here = self.here();
        if !self.shared.sent().is_empty() {
            self.call.sent.clone_from(self.shared.sent());
        }
        let outcome = match answer {
            Ok(answer) => return Outcome::Done(answer),
            Err(outcome) => outcome,
        };
        // After a logout there is no session to look with.
        let open = |problem: &Problem| problem.error == logout::MAY_BE_OPEN;
        let look = match &outcome {
            Outcome::Unknown(problem) if open(problem) => None,
            _ => entry.look,
        };
        self.shared.explained(entry.who, look, outcome)
    }
}

/// A role as the app writes it in a list.
pub(crate) fn role_name(role: &str) -> &str {
    with_article(role)
        .split_once(' ')
        .map_or(role, |(_, name)| name)
}
