//! `just snowblocks`, for whoever develops Snowblocks: the commands that people have, and beside
//! them `dev`, `--as` and a record of every call.
mod checkout;
mod doctor;
#[cfg(test)]
mod map;
mod ours;
mod record;
mod seed;
mod sessions;

use std::process::ExitCode;

use clap::{Arg, ArgMatches, Command};
use snowblocks_cli::{
    App, Call, EVERYWHERE, Operation, Outcome, Problem, chosen, note, operations, read, run,
};

use crate::checkout::Checkout;
use crate::ours::{Ours, WORDS};
use crate::seed::{large, people};

/// The group with what only development needs.
const DEV: &str = "dev";

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let mut call = Call::default();
    let mut person = None;
    match start(&mut call, &mut person).await {
        Ok(None) => ExitCode::SUCCESS,
        Ok(Some(outcome)) => finish(outcome, &call, person.as_deref()),
        Err(problem) => finish(Outcome::NotRun(problem), &call, person.as_deref()),
    }
}

/// What became of the command, or none when someone only asked for help.
async fn start(call: &mut Call, person: &mut Option<String>) -> Result<Option<Outcome>, Problem> {
    // From the server itself, so that an operation can be tried before its description is
    // committed.
    let document =
        serde_json::to_value(snowblocks_server::openapi_document()).map_err(|error| {
            Problem::new("no_description", error.to_string(), "Run just check-api.")
        })?;
    let operations = operations(&document);
    let Some(typed) = read(WORDS.name, command(&operations), &operations, call)? else {
        return Ok(None);
    };
    *person = chosen(&typed).1.get_one::<String>("as").cloned();
    if typed.subcommand_name() == Some(DEV) {
        // Only for ourselves, so there is no text for them.
        call.json = true;
        return develop(operations, &typed, call, person.clone())
            .await
            .map(Some);
    }
    if let (Some(name @ ("login" | "logout")), Some(person)) = (typed.subcommand_name(), &*person) {
        return Err(Problem::new(
            "usage",
            format!("{name} is about whoever signs in with a link, and not about {person}."),
            "Leave out --as.",
        ));
    }
    let ours = Ours {
        checkout: Checkout::here()?,
        person: person.clone(),
    };
    run(&ours, operations, &typed, call).await.map(Some)
}

/// The commands of the released program, with ours.
fn command(operations: &[Operation]) -> Command {
    let command = snowblocks_cli::command(&WORDS, operations);
    let help = command.get_after_help().map(ToString::to_string);
    command
        .after_help(format!(
            "After just fresh, --as takes the people that {name} {DEV} {people} lists. Anyone else \
             signs in once with {name} api signIn.\n\
             Every call is kept in .data/snowblocks/record.jsonl, without secrets.\n{}",
            help.unwrap_or_default(),
            name = WORDS.name,
            people = people::NAME,
        ))
        .arg(
            Arg::new("as")
                .long("as")
                .value_name("NAME")
                .global(true)
                .help_heading(EVERYWHERE)
                .help("Run it as this person, only in the instance of this checkout"),
        )
        .subcommand(
            Command::new(DEV)
                .about("Seeds and checks the instance of this checkout. Only for development.")
                .subcommand_required(true)
                .disable_help_subcommand(true)
                .subcommands([
                    doctor::command(),
                    people::command(),
                    seed::command(),
                    seed::fields::command(),
                    large::command(),
                ]),
        )
}

async fn develop(
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
    person: Option<String>,
) -> Result<Outcome, Problem> {
    let (_, options) = chosen(typed);
    let name = typed
        .subcommand()
        .and_then(|(_, group)| group.subcommand_name());
    if name == Some(people::NAME) {
        return Ok(Outcome::Done(people::list()));
    }
    let ours = Ours {
        checkout: Checkout::here()?,
        person,
    };
    let app = App::connect(&ours, operations, typed, call)?;
    if name == Some(seed::NAME) {
        seed::run(&app, &ours).await
    } else if name == Some(seed::fields::NAME) {
        seed::fields::run(&app, &ours).await
    } else if name == Some(large::NAME) {
        large::run(&app, &ours, options).await
    } else {
        Ok(doctor::run(&app, &ours.checkout, options).await)
    }
}

fn finish(outcome: Outcome, call: &Call, person: Option<&str>) -> ExitCode {
    let code = outcome.exit_code();
    let failed = !matches!(outcome, Outcome::Done(_));
    let mut output = outcome.output(call.command.as_deref());
    if failed {
        output["as"] = person.into();
    }
    // Outside a checkout there is no record, and the output says so.
    if let Ok(Checkout { folder, .. }) = Checkout::here()
        && let Err(error) = record::keep(call, person, &folder, &output, code)
    {
        note(&format!("This call is missing in the record: {error}.\n"));
    }
    snowblocks_cli::print(&output, code, call)
}

#[cfg(test)]
mod tests {
    /// Also when an operation has an option with a name of ours.
    #[test]
    fn our_commands_fit_beside_the_others() {
        let document = serde_json::to_value(snowblocks_server::openapi_document()).unwrap();
        super::command(&super::operations(&document)).debug_assert();
    }
}
