//! Runs any operation of the Snowblocks API as a person, for whoever develops Snowblocks.
mod commands;
mod instance;
mod operations;
mod outcome;
mod sessions;

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::ArgMatches;
use serde_json::Value;

use crate::instance::{Instance, Request, SessionChange};
use crate::operations::Operation;
use crate::outcome::{Outcome, Problem};
use crate::sessions::Sessions;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let document = match serde_json::to_value(snowblocks_server::openapi_document()) {
        Ok(document) => document,
        Err(error) => {
            let problem = Problem::new("no_description", error.to_string(), "Run just check-api.");
            return finish(Outcome::NotRun(problem), None, None);
        }
    };
    let operations = operations::operations(&document);
    let typed = match commands::command(&operations).try_get_matches() {
        Ok(typed) => typed,
        Err(help) if help.exit_code() == 0 => {
            note(&help.to_string());
            return ExitCode::SUCCESS;
        }
        Err(error) => return finish(Outcome::NotRun(commands::mistyped(&error)), None, None),
    };
    let Some((name, typed)) = typed.subcommand() else {
        // Every command needs a name, which clap has already checked.
        return ExitCode::from(2);
    };
    let person = typed.get_one::<String>("as").map(String::as_str);
    let outcome = match operations.iter().find(|operation| operation.id == name) {
        Some(operation) => run(operation, typed, person)
            .await
            .unwrap_or_else(Outcome::NotRun),
        None => return ExitCode::from(2),
    };
    finish(outcome, Some(name), person)
}

/// Run one operation. A problem here means that nothing was sent.
async fn run(
    operation: &Operation,
    typed: &ArgMatches,
    person: Option<&str>,
) -> Result<Outcome, Problem> {
    let request = commands::request(operation, typed)?;
    let instance = Instance::at(&address(typed)?)?;
    let sessions = Sessions::at(&folder()?, instance.authority());
    let cookie = match person {
        Some(person) => Some(session(&sessions, person)?),
        None => None,
    };
    let (outcome, change) = instance.send(operation, &request, cookie.as_deref()).await;
    let Some(change) = change else {
        return Ok(outcome);
    };
    Ok(match remember(&sessions, change, &request, person) {
        Ok(()) => outcome,
        Err(error) => Outcome::Unknown(Problem::new(
            "session_not_saved",
            format!("The app answered, but the session could not be saved: {error}."),
            "Make the folder .data/snowctl of this checkout writable, then sign in again.",
        )),
    })
}

fn session(sessions: &Sessions, person: &str) -> Result<String, Problem> {
    let next = format!("Run snowctl signIn --username {person} first, with the same address.");
    match sessions.find(person) {
        Ok(Some(cookie)) => Ok(cookie),
        Ok(None) => {
            let message = format!("{person} is not signed in from this checkout.");
            Err(Problem::new("not_signed_in", message, next))
        }
        Err(error) => {
            let message = format!("The session of {person} cannot be read: {error}.");
            Err(Problem::new("not_signed_in", message, next))
        }
    }
}

/// Keep a session under the name that signed in, and drop the one that ended.
fn remember(
    sessions: &Sessions,
    change: SessionChange,
    request: &Request,
    person: Option<&str>,
) -> std::io::Result<()> {
    let signed_in = request
        .body
        .as_ref()
        .and_then(|body| body["username"].as_str());
    match (change, signed_in.or(person)) {
        (SessionChange::Began(cookie), Some(name)) => {
            sessions.keep(name, &cookie)?;
            note(&format!(
                "Signed in. Add --as {name} to run commands as this person.\n"
            ));
            Ok(())
        }
        (SessionChange::Ended, Some(name)) => sessions.forget(name),
        (_, None) => Ok(()),
    }
}

/// The instance of this checkout, from the settings that the server uses too.
fn address(typed: &ArgMatches) -> Result<String, Problem> {
    let given = typed.get_one::<String>("url").cloned();
    if let Some(url) = given.or_else(|| snowblocks_local::env("SNOWBLOCKS_API_URL")) {
        return Ok(url);
    }
    snowblocks_local::server_addr(snowblocks_local::env)
        .map(|addr| format!("http://{addr}"))
        .map_err(|error| Problem::new("invalid_address", error.to_string(), "Correct .env."))
}

/// Where snowctl keeps its files: beside the database of the checkout it runs in.
fn folder() -> Result<PathBuf, Problem> {
    if let Some(folder) = snowblocks_local::env("SNOWCTL_DIR") {
        return Ok(folder.into());
    }
    std::env::current_dir()
        .ok()
        .and_then(|place| {
            let mut above = place.ancestors();
            above
                .find(|folder| folder.join(".git").exists())
                .map(PathBuf::from)
        })
        .map(|checkout| checkout.join(".data/snowctl"))
        .ok_or_else(|| {
            let message = "This folder is not in a Snowblocks checkout.";
            Problem::new(
                "no_checkout",
                message,
                "Run it inside one, with just snowctl.",
            )
        })
}

fn finish(outcome: Outcome, command: Option<&str>, person: Option<&str>) -> ExitCode {
    let code = outcome.exit_code();
    let output: Value = outcome.output(command, person);
    match writeln!(std::io::stdout(), "{output:#}") {
        Ok(()) => ExitCode::from(code),
        // Whoever reads this got no answer.
        Err(_) => ExitCode::from(2),
    }
}

/// For people. Programs read standard output.
fn note(text: &str) {
    let _ = write!(std::io::stderr(), "{text}");
}
