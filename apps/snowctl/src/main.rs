//! Runs any operation of the Snowblocks API as a person, for whoever develops Snowblocks.
mod app;
mod commands;
mod follow;
mod instance;
mod lookup;
mod meaning;
mod operations;
mod outcome;
mod record;
mod sessions;

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::ArgMatches;
use serde_json::Value;

use crate::app::App;
use crate::instance::Instance;
use crate::operations::Operation;
use crate::outcome::{Outcome, Problem};
use crate::record::Call;
use crate::sessions::Sessions;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let mut call = Call::default();
    let document = match serde_json::to_value(snowblocks_server::openapi_document()) {
        Ok(document) => document,
        Err(error) => {
            let problem = Problem::new("no_description", error.to_string(), "Run just check-api.");
            return finish(Outcome::NotRun(problem), &call);
        }
    };
    let operations = operations::operations(&document);
    let typed = match commands::command(&operations).try_get_matches() {
        Ok(typed) => typed,
        Err(help) if help.exit_code() == 0 => {
            note(&help.to_string());
            return ExitCode::SUCCESS;
        }
        Err(error) => {
            call.mistyped = true;
            call.command = std::env::args()
                .skip(1)
                .find(|word| operations.iter().any(|operation| operation.id == *word));
            return finish(Outcome::NotRun(commands::mistyped(&error)), &call);
        }
    };
    let Some((name, typed)) = typed.subcommand() else {
        // Every command needs a name, which clap has already checked.
        return ExitCode::from(2);
    };
    call.command = Some(name.to_owned());
    call.person = typed.get_one::<String>("as").cloned();
    let outcome = run(operations, name, typed, &mut call).await;
    finish(outcome.unwrap_or_else(Outcome::NotRun), &call)
}

/// Run one command. A problem here means that nothing was sent.
async fn run(
    operations: Vec<Operation>,
    name: &str,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let instance = Instance::at(&address(typed)?)?;
    call.instance = Some(instance.authority().to_owned());
    let app = App {
        sessions: Sessions::at(&folder()?, instance.authority()),
        instance,
        operations,
    };
    let person = call.person.as_deref();
    if name == follow::NAME {
        call.given = follow::values(typed);
        call.sent = call.given.clone();
        return follow::run(&app, person, &mut call.sent).await;
    }
    let operation = app.operation(name)?;
    call.given = commands::values(operation, typed)?;
    call.sent = call.given.clone();
    app.call(operation, person, &mut call.sent).await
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

fn finish(outcome: Outcome, call: &Call) -> ExitCode {
    let code = outcome.exit_code();
    let output: Value = outcome.output(call.command.as_deref(), call.person.as_deref());
    // Outside a checkout there is no record, and the output says so.
    if let Ok(folder) = folder()
        && let Err(error) = call.keep(&folder, &output, code)
    {
        note(&format!("This call is missing in the record: {error}.\n"));
    }
    match writeln!(std::io::stdout(), "{output:#}") {
        Ok(()) => ExitCode::from(code),
        // Whoever reads this got no answer.
        Err(_) => ExitCode::from(2),
    }
}

/// For people. Programs read standard output.
pub(crate) fn note(text: &str) {
    let _ = write!(std::io::stderr(), "{text}");
}
