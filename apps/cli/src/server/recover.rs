//! `server recover`: lets an administrator in again who lost their password.
use clap::{Arg, ArgMatches, Command};
use serde_json::{Value, json};
use snowblocks_setup::{Administrator as Person, State, Who, administrators, recover};

use super::{Server, one, said};
use crate::app::Call;
use crate::ask::{INPUT, Unseen, input};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::select::select;
use crate::setup;
use crate::text::Text;

pub(super) fn command(name: &str) -> Command {
    one(
        name,
        "recover",
        "Sets a new password for an administrator who cannot sign in any more.",
        "It ends all of their sessions, and changes nobody else. Another administrator \
         can also help, with NAME admin link.\n\n\
         In a terminal it asks for the new password. Elsewhere, write the password to \
         standard input and add a dash:\n  \
         NAME server recover ines - < FILE\n\n\
         The new password needs at least 15 characters.",
    )
    .args([
        Arg::new("person")
            .value_name("PERSON")
            .help("The username or email address of the administrator, if there are several"),
        Arg::new("password")
            .value_name("-")
            .help("Read the password from standard input"),
    ])
}

impl Server<'_> {
    pub(super) fn recover(&self) -> Result<Outcome, Problem> {
        let (person, reads) = whom(self.typed);
        if !reads && !self.asks {
            return Err(no_password(person, self.call));
        }
        let mut command = vec!["recover"];
        command.extend(person);
        command.extend(reads.then_some(INPUT));
        self.rule(&command)?;
        if self.system.state(Who::Database) != State::Runs {
            return Err(Problem::new(
                "stopped",
                "The database of Snowblocks does not run, so nobody can be let in again.",
                "Start it, then run this again.",
            )
            .with(
                "next_command",
                self.call.here.elsewhere("server start").into(),
            ));
        }
        let all = administrators(self.system, &self.plan)?;
        let person = self.choose(person, &all)?;
        let password = if reads {
            let text = input().map_err(|message| {
                Problem::new("no_input", message, "Write it to standard input as text.")
            })?;
            if text.trim().is_empty() || text.contains('\n') {
                return Err(Problem::new(
                    "no_input",
                    "Standard input is not one password, so nothing was changed.",
                    "Write the new password to it, on one line.",
                ));
            }
            text
        } else {
            new_password(person)?
        };
        recover(self.system, &self.plan, person, &password)?;
        Ok(Outcome::Done(json!({
            "username": person.username,
            "changed": "password",
            "sessions": "ended",
            "address": self.plan.address(),
            "next": "Every place where they were signed in has to sign in again, also this \
                     terminal if it was theirs.",
            "next_command": self.call.here.elsewhere(&format!("login {}", self.plan.address())),
        })))
    }

    /// The administrator who is meant. One name is enough if there is only one.
    fn choose<'a>(&self, typed: Option<&str>, all: &'a [Person]) -> Result<&'a Person, Problem> {
        let names: Vec<_> = all.iter().map(|one| one.username.as_str()).collect();
        let choices: Vec<_> = names.iter().map(|name| json!({ "name": name })).collect();
        if let Some(typed) = typed {
            return all.iter().find(|one| one.is(typed)).ok_or_else(|| {
                Problem::new(
                    "not_an_administrator",
                    format!("No administrator of this Snowblocks is called {typed}."),
                    "Choose one of these. They can help everybody else, with snowblocks admin link.",
                )
                .with("choices", choices.into())
            });
        }
        match all {
            [] => Err(Problem::new(
                "no_account_yet",
                "Nobody has an account at this Snowblocks yet.",
                "Get a link for the first one.",
            )
            .with(
                "next_command",
                self.call.here.elsewhere("server setup-code").into(),
            )),
            [one] => Ok(one),
            _ if self.asks => {
                let chosen = select("Who cannot sign in any more?", &names, 0);
                let chosen = chosen.and_then(|at| all.get(at));
                chosen.ok_or_else(setup::stopped)
            }
            _ => Err(Problem::new(
                "unclear_person",
                "This Snowblocks has several administrators, so nothing was changed.",
                "Say which one, by the username.",
            )
            .with("choices", choices.into())),
        }
    }
}

/// Who was named, and whether the password comes from standard input.
fn whom(typed: &ArgMatches) -> (Option<&str>, bool) {
    let text = |name| typed.get_one::<String>(name).map(String::as_str);
    match (text("person"), text("password")) {
        (Some(INPUT), None) => (None, true),
        (person, password) => (person, password.is_some()),
    }
}

pub(super) fn check_password_argument(typed: &ArgMatches, call: &Call) -> Result<(), Problem> {
    let (person, _) = whom(typed);
    match typed.get_one::<String>("password").map(String::as_str) {
        None | Some(INPUT) => Ok(()),
        Some(_) => {
            let mut problem = no_password(person, call);
            "The password does not belong in the command, which others can read."
                .clone_into(&mut problem.message);
            Err(problem)
        }
    }
}

fn no_password(person: Option<&str>, call: &Call) -> Problem {
    let person = person.map(|person| format!("{} ", crate::app::quoted(person)));
    let example = format!("server recover {}- < FILE", person.unwrap_or_default());
    Problem::new(
        "no_input",
        "The new password is missing, and nobody can be asked for it here.",
        "Write it to standard input and add a dash.",
    )
    .with("next_command", call.here.elsewhere(&example).into())
}

fn new_password(person: &Person) -> Result<String, Problem> {
    let unseen = Unseen::start().map_err(|error| {
        Problem::new(
            "no_input",
            format!("This terminal cannot hide what you type: {error}."),
            "Write the password to standard input and add a dash.",
        )
    })?;
    let first = format!(
        "This gives {} a new password and signs them out everywhere.",
        person.username
    );
    output::ask(&Text::default().line(&first));
    let new = unseen.ask("new password", " of at least 15 characters")?;
    if unseen.ask("new password", " once more")? == new {
        return Ok(new);
    }
    Err(Problem::new(
        "passwords_differ",
        "The new password was not the same both times, so nothing was changed.",
        "Run it again.",
    ))
}

pub(super) fn recovered(answer: &Value, here: &Here) -> Text {
    let name = said(answer, "username");
    Text::done(&format!("{name} has a new password."))
        .line("All of their sessions ended. Nobody else was changed.")
        .next(&here.elsewhere(&format!("login {}", said(answer, "address"))))
}
