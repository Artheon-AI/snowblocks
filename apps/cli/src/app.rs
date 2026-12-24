//! An instance as someone uses it. Commands that do more than one operation are written with
//! this: `call` takes whatever serializes to the fields of the operation.
use std::cell::Cell;
use std::time::{Duration, Instant};

use clap::ArgMatches;
use serde_json::Value;
use snowblocks_local::levels::Server;

use crate::commands::chosen;
use crate::instance::{Instance, Request};
use crate::levels::{lacking, misfit};
use crate::meaning;
use crate::operations::{Field, Operation, Values, option, plain};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::{Caller, Program, Words};
use crate::session::Session;

/// One command, as far as it is known. The record of our program keeps it, and `print` shows the
/// answer to it.
#[derive(Default)]
pub struct Call {
    /// Its whole name, such as `api getHealth`.
    pub command: Option<String>,
    /// It could not be read, so nothing else is known but the command, if it is one.
    pub mistyped: bool,
    /// The address of the instance.
    pub instance: Option<String>,
    /// What was typed, such as names.
    pub given: Values,
    /// What was sent, with IDs in place of names.
    pub sent: Values,
    /// Answer in JSON, also in a terminal.
    pub json: bool,
    /// The answer is the last of several lines.
    pub(crate) lines: bool,
    pub(crate) here: Here,
}

pub struct App<'a> {
    program: &'a dyn Program,
    instance: Instance,
    operations: Vec<Operation>,
    /// The server, and since when it is known to fit. Forgotten when the connection is lost,
    /// because it may be a newer one that comes back.
    server: Cell<Option<(Server, Instant)>>,
}

/// Says whether a server and this program fit, so it is the one operation that needs no check.
const HEALTH: &str = "getHealth";
/// Long enough for one command. Whatever waits longer, such as `login` and `block watch`, asks
/// again each time, because the server may be updated without a connection being lost.
const FITS: Duration = Duration::from_secs(2);

impl<'a> App<'a> {
    /// For the instance that the command names, or else the one that the program chooses.
    ///
    /// # Errors
    /// Fails if the address is missing or not allowed. Nothing is sent.
    pub fn connect(
        program: &'a dyn Program,
        operations: Vec<Operation>,
        typed: &ArgMatches,
        call: &mut Call,
    ) -> Result<Self, Problem> {
        let given = chosen(typed).1.get_one::<String>("url").cloned();
        let address = given.map_or_else(|| program.address(), Ok)?;
        Self::at(program, operations, &address, call)
    }

    /// For the instance at this address.
    pub(crate) fn at(
        program: &'a dyn Program,
        operations: Vec<Operation>,
        address: &str,
        call: &mut Call,
    ) -> Result<Self, Problem> {
        let instance = Instance::at(address, program.words())?;
        call.instance = Some(instance.authority().to_owned());
        Ok(Self {
            program,
            instance,
            operations,
            server: Cell::new(None),
        })
    }

    pub(crate) fn words(&self) -> &'static Words {
        self.program.words()
    }

    /// The host and port of the instance.
    pub fn authority(&self) -> &str {
        self.instance.authority()
    }

    /// The whole address of the instance, such as `https://blocks.example.com`.
    pub(crate) fn origin(&self) -> &str {
        &self.instance.address.origin
    }

    /// Whether the instance is reached on this machine.
    pub(crate) const fn is_local(&self) -> bool {
        self.instance.address.local
    }

    /// Which installation answers there. Asks without any session.
    pub(crate) async fn identity(&self) -> Result<String, Problem> {
        let readiness = self.operation("getReadiness")?;
        let answer = match self.send(readiness, &Values::new(), None).await.0 {
            Outcome::Done(answer) => answer,
            Outcome::NotRun(problem) => return Err(problem),
            _ => Value::Null,
        };
        let instance = answer["instance_id"].as_str().map(ToOwned::to_owned);
        instance.ok_or_else(|| {
            Problem::new(
                "not_ready",
                format!(
                    "{} does not say which instance it is, so nothing more was sent.",
                    self.origin()
                ),
                "Check that Snowblocks runs there, and try again in a moment.",
            )
        })
    }

    /// # Errors
    /// Fails if the description of the API has no operation with this name.
    pub fn operation(&self, id: &str) -> Result<&Operation, Problem> {
        let found = self.operations.iter().find(|operation| operation.id == id);
        found.ok_or_else(|| {
            let message = format!("The server has no operation {id}.");
            let next = "This is a mistake in the program, which uses it. Please report it.";
            Problem::new("no_operation", message, next)
        })
    }

    /// Who runs the command, as the program decides.
    pub(crate) async fn caller(&self) -> Result<Option<Caller>, Problem> {
        self.program.caller(self).await
    }

    /// Everyone else who can be asked for an ID.
    pub(crate) fn others(&self, except: Option<&Caller>) -> Vec<Caller> {
        let except = except.map(|caller| caller.name.as_str());
        self.program.others(self, except)
    }

    /// Run one operation as someone. `values` then holds what was sent.
    ///
    /// # Errors
    /// A problem means that nothing was sent.
    pub async fn call(
        &self,
        operation: &Operation,
        caller: Option<&Caller>,
        values: &mut Values,
    ) -> Result<Outcome, Problem> {
        meaning::fill(self, operation, caller, values).await?;
        let session = caller.map(|caller| &caller.session);
        let (outcome, began) = self.send(operation, values, session).await;
        if let Some(Session::Cookie(session)) = began
            && let Err(problem) = self.keep(&session, &operation.request(values), caller)
        {
            return Ok(Outcome::Unknown(problem));
        }
        Ok(match outcome {
            Outcome::Unknown(_) if operation.repeatable() => {
                let command = self.command(operation, caller, values);
                outcome.with("repeat", command.into())
            }
            outcome => outcome,
        })
    }

    /// Send exactly these values. Answers with the session too, if one began.
    ///
    /// Everything that this program sends goes through here. So nothing about a person, such as a
    /// session or a password, reaches a server before it is known to fit.
    pub async fn send(
        &self,
        operation: &Operation,
        values: &Values,
        session: Option<&Session>,
    ) -> (Outcome, Option<Session>) {
        let request = operation.request(values);
        if operation.id != HEALTH {
            let server = match self.meet().await {
                Ok(server) => server,
                Err(outcome) => return (outcome, None),
            };
            if let Some(lack) = server.lacks(&operation.path, request.body.as_ref()) {
                return (lacking(self.origin(), lack).into(), None);
            }
        }
        let answer = self.instance.send(operation, &request, session).await;
        if matches!(answer.0, Outcome::NotRun(_) | Outcome::Unknown(_)) {
            self.server.set(None);
        }
        answer
    }

    /// Find out whether the server fits, unless that was just done.
    async fn meet(&self) -> Result<Server, Outcome> {
        if let Some((server, since)) = self.server.get()
            && since.elapsed() < FITS
        {
            return Ok(server);
        }
        let health = self.operation(HEALTH)?;
        let answer = self.instance.send(health, &Request::default(), None).await;
        let health = match answer.0 {
            Outcome::Done(health) => health,
            failed @ (Outcome::NotRun(_) | Outcome::Refused { .. }) => return Err(failed),
            Outcome::Unknown(_) | Outcome::Wrong(_) => Value::Null,
        };
        let met = self.program.levels().meet(&health);
        let server = met.map_err(|why| misfit(self.origin(), why))?;
        self.server.set(Some((server, Instant::now())));
        Ok(server)
    }

    /// Stop here if the server lacks one of these operations, before a command does a part of it.
    pub(crate) async fn needs(&self, operations: &[&str]) -> Result<(), Outcome> {
        let server = self.meet().await?;
        for id in operations {
            if let Some(lack) = server.lacks(&self.operation(id)?.path, None) {
                return Err(lacking(self.origin(), lack).into());
            }
        }
        Ok(())
    }

    /// Keep a session under the name that signed in.
    fn keep(
        &self,
        cookie: &str,
        request: &Request,
        caller: Option<&Caller>,
    ) -> Result<(), Problem> {
        let signed_in = request
            .body
            .as_ref()
            .and_then(|body| body["username"].as_str());
        match signed_in.or(caller.map(|caller| caller.name.as_str())) {
            Some(name) => self.program.keep(self, name, cookie),
            None => Ok(()),
        }
    }

    /// The command that sends exactly the same again. It does not run until someone adds the
    /// secrets, so that it never sends something else in their place.
    fn command(&self, operation: &Operation, caller: Option<&Caller>, values: &Values) -> String {
        let name = self.words().name;
        let mut words = vec![format!("{name} {} {}", crate::api::NAME, operation.id)];
        // In one word, because a value can start with a dash.
        let mut add = |name: &str, value: &str| {
            words.push(format!("{}={}", option(name), quoted(value)));
        };
        add("url", self.origin());
        if let Some(caller) = caller
            && let Some(option) = caller.option
        {
            add(option, &caller.name);
        }
        for Field { name, .. } in &operation.fields {
            // Nothing at all says the same as null, which no option can.
            if let Some(value) = values.get(name)
                && !value.is_null()
                && !meaning::left_out(name)
            {
                add(name, &plain(value));
            }
        }
        words.join(" ")
    }
}

/// For a shell, which would otherwise read more into it.
pub(crate) fn quoted(value: &str) -> String {
    let simple = |c: char| c.is_ascii_alphanumeric() || "-_./:@".contains(c);
    if !value.is_empty() && value.chars().all(simple) {
        value.to_owned()
    } else {
        format!("'{}'", value.replace('\'', r"'\''"))
    }
}
