//! An instance as someone uses it. Commands that do more than one operation are written with
//! this: `call` takes whatever serializes to the fields of the operation.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use clap::ArgMatches;
use serde_json::{Value, json};
use snowblocks_actions::Client;
use snowblocks_actions::operations::Request;
use snowblocks_actions::refusal::{UPDATING, updating};
use snowblocks_local::levels::Server;
use tokio::time::sleep;

use crate::choice::{self, Because, Choice};
use crate::client::Person;
use crate::commands::chosen;
use crate::instance::{AWAY, Instance, NOBODY};
use crate::levels::{lacking, misfit};
use crate::meaning;
use crate::operations::{Field, Operation, Values, operations, option, plain};
use crate::outcome::{Outcome, Problem};
use crate::output::{Here, note_text};
use crate::program::{Caller, Program, Words};
use crate::server;
use crate::session::{Session, another};
use crate::store::Store;
use crate::text::Text;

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
    server: Mutex<Option<(Server, Instant)>>,
    /// The installation that the session belongs to. Nothing is sent to another one.
    expected: Mutex<Option<String>>,
    /// Why it is this instance, and the workspace that the command is about, as answers show it.
    because: Because,
    workspace: Mutex<Option<Value>>,
    /// The name of what someone agreed to lose with this command.
    confirmed: Mutex<Option<String>>,
    /// What this command waits for, if it met an instance that was away.
    away: Mutex<Option<Away>>,
    /// Whether it waits at all.
    waits: AtomicBool,
}

pub(crate) const NOT_SIGNED_IN: &str = "not_signed_in";
/// Says whether a server and this program fit, so it is the one operation that needs no check.
const HEALTH: &str = "getHealth";
/// Long enough for one command. Whatever waits longer, such as `login` and `block watch`, asks
/// again each time, because the server may be updated without a connection being lost.
const FITS: Duration = Duration::from_secs(2);
/// How long a command waits for an update to be over. It mostly takes less than a minute.
const UPDATE: Duration = Duration::from_mins(5);
/// The same behind a proxy that only says that nothing answers. That can be an update as well.
const RESTART: Duration = Duration::from_mins(1);
const PAUSE: Duration = Duration::from_millis(500);

/// An instance that does not answer now, and is expected to come back.
#[derive(Debug, Clone, Copy)]
struct Away {
    since: Instant,
    /// Whether anybody said that it is an update. A proxy only says that nothing answers.
    updating: bool,
}

impl Away {
    /// With what the command met before, if there was something. None if it will not come back.
    fn met(before: Option<Self>, error: &str) -> Option<Self> {
        let updating = match error {
            UPDATING => true,
            // The server stops and starts on the way.
            AWAY => before.is_some_and(|before| before.updating),
            NOBODY => before?.updating,
            _ => return None,
        };
        let since = before.map_or_else(Instant::now, |before| before.since);
        Some(Self { since, updating })
    }

    fn has_time(self) -> bool {
        self.since.elapsed() < if self.updating { UPDATE } else { RESTART }
    }
}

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
        let given = chosen(typed).1.get_one::<String>("on");
        let choice = choice::instance(program, given.map(String::as_str))?;
        Self::at(program, operations, choice, call)
    }

    /// For the instance that was chosen.
    pub(crate) fn at(
        program: &'a dyn Program,
        operations: Vec<Operation>,
        choice: Choice,
        call: &mut Call,
    ) -> Result<Self, Problem> {
        let instance = Instance::at(&choice.what, program.words())?;
        call.instance = Some(instance.authority().to_owned());
        Ok(Self {
            program,
            instance,
            operations,
            server: Mutex::default(),
            expected: Mutex::default(),
            because: choice.because,
            workspace: Mutex::default(),
            confirmed: Mutex::default(),
            away: Mutex::default(),
            waits: AtomicBool::new(true),
        })
    }

    /// The same program at another address.
    pub(crate) fn beside(&self, choice: Choice) -> Result<Self, Problem> {
        let operations = operations(&crate::document()?);
        Self::at(self.program, operations, choice, &mut Call::default())
    }

    /// Ask another address one thing. Nothing about a person or this instance goes there.
    pub(crate) async fn ask_at(&self, address: &str, id: &str) -> Result<Outcome, Problem> {
        let instance = Instance::at(address, self.words())?;
        let nothing = Request::default();
        Ok(instance.send(self.operation(id)?, &nothing, None).await.0)
    }

    /// Where the program keeps what someone signed in to and chose.
    pub(crate) fn store(&self) -> Result<Store, Problem> {
        self.program.store()
    }

    /// Where a person opens the instance in a browser.
    pub(crate) fn page(&self) -> String {
        let page = self.program.page(self);
        page.unwrap_or_else(|| self.origin().to_owned())
    }

    /// From now on nothing is sent to any other installation, also when one takes over the
    /// address while a command waits.
    pub(crate) fn expect(&self, instance_id: &str) {
        *lock(&self.expected) = Some(instance_id.to_owned());
    }

    /// The command is about this workspace, as an answer shows it and why it was chosen.
    pub(crate) fn settle(&self, chosen: Value) {
        let mut settled = lock(&self.workspace);
        // Later it is looked up by its ID, which is no reason why it was chosen.
        let is_known = |known: &mut Value| known["workspace_id"] == chosen["workspace_id"];
        if !settled.as_mut().is_some_and(is_known) {
            *settled = Some(chosen);
        }
    }

    /// Someone confirmed that this goes. The command that repeats it says so too, and asks again
    /// if it has another name by then.
    pub(crate) fn confirmed(&self, name: &str) {
        *lock(&self.confirmed) = Some(name.to_owned());
    }

    /// Say at once that the instance is being updated, for a command that asks how it is.
    pub(crate) fn hurry(&self) {
        self.waits.store(false, Ordering::Relaxed);
    }

    /// This command knows that the instance is being updated. If nobody answers from now on, that
    /// is why, also if it never says so to this command.
    pub(crate) fn knows_of_update(&self) {
        *lock(&self.away) = Some(Away {
            since: Instant::now(),
            updating: true,
        });
    }

    /// Ask it something without a session, and again if an update was in the way.
    async fn reach(&self, operation: &Operation) -> Outcome {
        let nothing = Request::default();
        loop {
            let mut outcome = self.instance.send(operation, &nothing, None).await.0;
            if !self.waits_out(&mut outcome).await {
                return outcome;
            }
        }
    }

    /// Whether to try once more, after a moment. What the instance did not look at can be sent
    /// again, so a command says what happens and goes on with it afterwards. By then another
    /// version or another instance can answer, so `meet` comes first.
    async fn waits_out(&self, outcome: &mut Outcome) -> bool {
        let Outcome::NotRun(problem) = &*outcome else {
            return false;
        };
        let met = *lock(&self.away);
        let away = match problem.error {
            // Beside its server a command does not have to guess.
            NOBODY if self.is_local() && server::is_updating(self.origin()) => {
                *outcome = updating().into();
                Away::met(met, UPDATING)
            }
            error => Away::met(met, error),
        };
        let Some(away) = away.filter(|away| self.waits.load(Ordering::Relaxed) && away.has_time())
        else {
            return false;
        };
        *lock(&self.away) = Some(away);
        if met.is_none() {
            let what = if away.updating {
                "Snowblocks is being updated."
            } else {
                "Snowblocks does not answer. It may be starting or being updated."
            };
            note_text(&Text::default().waiting(&format!("{what} Going on once it is back…")));
        }
        *lock(&self.server) = None;
        sleep(PAUSE).await;
        true
    }

    /// Where the command acts and why, as an answer shows it.
    pub(crate) fn place(&self) -> Value {
        let mut place = json!({ "instance": Choice::instance(self.origin(), &self.because) });
        if let Some(workspace) = &*lock(&self.workspace) {
            place["workspace"] = workspace.clone();
        }
        place
    }

    /// How to run another command there, as long as it does not matter who does it.
    pub(crate) fn here(&self) -> Here {
        Here::named(self.words().name).at(self.place())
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
        self.meet().await.map_err(|outcome| match outcome {
            Outcome::NotRun(problem) => problem,
            _ => self.nameless(),
        })?;
        self.who_answers().await
    }

    /// Without a look at the levels, which `meet` has done.
    async fn who_answers(&self) -> Result<String, Problem> {
        let readiness = self.operation("getReadiness")?;
        let answer = match self.reach(readiness).await {
            Outcome::Done(answer) => answer,
            Outcome::NotRun(problem) => return Err(problem),
            _ => Value::Null,
        };
        let instance = answer["instance_id"].as_str().map(ToOwned::to_owned);
        instance.ok_or_else(|| self.nameless())
    }

    fn nameless(&self) -> Problem {
        Problem::new(
            "not_ready",
            format!(
                "{} does not say which instance it is, so nothing more was sent.",
                self.origin()
            ),
            "Check that Snowblocks runs there, and try again in a moment.",
        )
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

    /// This terminal has no session at the instance.
    pub(crate) fn not_signed_in(&self) -> Problem {
        Problem::new(
            NOT_SIGNED_IN,
            format!("Nobody is signed in at {} from here.", self.origin()),
            self.words().nobody_acts,
        )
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
        let person = Person::new(self, caller);
        meaning::fill(&person, operation, values).await?;
        Ok(person.call(operation, values).await)
    }

    /// Send an operation that lacks nothing any more. Keeps a session that begins with it, and adds
    /// the command that sends the same again if the answer is lost.
    pub(crate) async fn finish(
        &self,
        operation: &Operation,
        caller: Option<&Caller>,
        values: &Values,
    ) -> Outcome {
        let session = caller.map(|caller| &caller.session);
        let (outcome, began) = self.send(operation, values, session).await;
        if let Some(Session::Cookie(session)) = began
            && let Err(problem) = self.keep(&session, &operation.request(values), caller)
        {
            return Outcome::Unknown(problem);
        }
        match outcome {
            Outcome::Unknown(_) if operation.repeatable() => {
                let command = self.command(operation, caller, values);
                outcome.with("repeat", command.into())
            }
            outcome => outcome,
        }
    }

    /// Recheck the installation before each file, even in a long batch.
    pub(crate) async fn transfer(
        &self,
        session: &Session,
        context: &Value,
        id: Option<&Value>,
        file: Option<tokio::fs::File>,
    ) -> Result<reqwest::Response, Outcome> {
        let operation = if file.is_some() {
            "uploadFile"
        } else {
            "downloadFile"
        };
        self.needs(&[operation]).await?;
        self.instance
            .transfer(self.operation(operation)?, session, context, id, file)
            .await
    }

    /// Send exactly these values. Answers with the session too, if one began.
    ///
    /// Everything that this program sends goes through here, but for `ask_at`. So nothing about a
    /// person, such as a session or a password, reaches a server before it is known to fit.
    pub async fn send(
        &self,
        operation: &Operation,
        values: &Values,
        session: Option<&Session>,
    ) -> (Outcome, Option<Session>) {
        let request = operation.request(values);
        let answer = loop {
            if operation.id != HEALTH {
                let server = match self.meet().await {
                    Ok(server) => server,
                    Err(outcome) => return (outcome, None),
                };
                if let Some(lack) = server.lacks(&operation.path, request.body.as_ref()) {
                    return (lacking(self.origin(), lack).into(), None);
                }
            }
            let mut answer = self.instance.send(operation, &request, session).await;
            if !self.waits_out(&mut answer.0).await {
                break answer;
            }
        };
        if matches!(answer.0, Outcome::NotRun(_) | Outcome::Unknown(_)) {
            *lock(&self.server) = None;
        }
        answer
    }

    /// Find out whether the server fits and is still the one that was expected, unless that was
    /// just done.
    async fn meet(&self) -> Result<Server, Outcome> {
        let known = *lock(&self.server);
        if let Some((server, since)) = known
            && since.elapsed() < FITS
        {
            return Ok(server);
        }
        let health = self.operation(HEALTH)?;
        let health = match self.reach(health).await {
            Outcome::Done(health) => health,
            failed @ (Outcome::NotRun(_) | Outcome::Refused { .. }) => return Err(failed),
            Outcome::Unknown(_) | Outcome::Wrong(_) => Value::Null,
        };
        let met = self.program.levels().meet(&health);
        let server = met.map_err(|why| misfit(self.origin(), why))?;
        let expected = lock(&self.expected).clone();
        if let Some(expected) = expected
            && self.who_answers().await? != expected
        {
            return Err(another(self).into());
        }
        *lock(&self.server) = Some((server, Instant::now()));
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
        add("on", self.origin());
        if let Some(caller) = caller
            && let Some(option) = caller.option
        {
            add(option, &caller.name);
        }
        if let Some(name) = &*lock(&self.confirmed) {
            add("confirm", name);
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

/// Nothing breaks while one of these is held, so it does not matter who held it before.
pub(crate) fn lock<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_update_is_waited_for_so_long() {
        let later = |met: Option<Away>| {
            let since = Instant::now().checked_sub(RESTART + PAUSE).unwrap();
            met.map(|met| Away { since, ..met })
        };
        // A proxy says again and again that nothing answers.
        let away = later(Away::met(None, AWAY));
        assert!(!Away::met(away, AWAY).unwrap().has_time());
        // Then the instance says why.
        let updating = later(Away::met(away, UPDATING));
        for error in [AWAY, NOBODY, UPDATING] {
            assert!(Away::met(updating, error).unwrap().has_time(), "{error}");
        }
        // Nobody at all is no reason to wait.
        assert!(Away::met(None, NOBODY).is_none());
        assert!(Away::met(updating, "needs_attention").is_none());
    }
}
