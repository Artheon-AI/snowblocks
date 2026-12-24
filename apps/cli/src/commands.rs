//! Every command, and what someone typed.
//!
//! A command for people is written by hand, in a file for its group like `api`. It joins the
//! others in `command` and in `run`, and calls the instance with an `App`.
use clap::error::{ContextKind, ContextValue, ErrorKind};
use clap::{Arg, ArgMatches, Command};

use crate::app::{App, Call};
use crate::operations::Operation;
use crate::outcome::{Outcome, Problem};
use crate::program::{Program, Words};
use crate::{api, note};

/// All commands of the released program. Ours adds its own to these.
pub fn command(words: &Words, operations: &[Operation]) -> Command {
    Command::new("snowblocks")
        .bin_name(words.name)
        .about("Does in a running Snowblocks what a person can do there.")
        .after_help(
            "Standard output holds JSON only. The exit code is 0 if the app did it, 1 if it \
             refused, and 2 if nothing was run or nobody knows.",
        )
        .subcommand_required(true)
        .arg(
            Arg::new("url")
                .long("url")
                .value_name("ADDRESS")
                .global(true)
                .help("The address of the instance"),
        )
        .subcommand(api::command(words.name, operations))
}

/// Run what was typed. A problem means that nothing was sent.
///
/// # Errors
/// Says why nothing was sent, and what to do about it.
pub async fn run(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    // A command that needs no instance yet, or that chooses one, belongs before this.
    let app = App::connect(program, operations, typed, call)?;
    match typed.subcommand() {
        Some((api::NAME, typed)) => api::run(&app, typed, call).await,
        _ => Err(Problem::new(
            "usage",
            "This command does nothing.",
            format!("{} --help lists the commands.", app.words().name),
        )),
    }
}

/// Read the command line. None when someone asked for help, which is then shown.
///
/// # Errors
/// Says what is wrong with the line.
pub fn read(
    words: &Words,
    command: Command,
    operations: &[Operation],
    call: &mut Call,
) -> Result<Option<ArgMatches>, Problem> {
    match command.try_get_matches() {
        Ok(typed) => {
            call.command = Some(chosen(&typed).0);
            Ok(Some(typed))
        }
        Err(help) if help.exit_code() == 0 => {
            note(&help.to_string());
            Ok(None)
        }
        Err(error) => {
            call.mistyped = true;
            // Only a name that is known, because anything else could be a secret.
            call.command = std::env::args()
                .skip(1)
                .find(|word| operations.iter().any(|operation| operation.id == *word))
                .map(|id| format!("{} {id}", api::NAME));
            Err(mistyped(words.name, &error))
        }
    }
}

/// The whole name of the command, such as `api getHealth`, and the options given to it.
pub fn chosen(typed: &ArgMatches) -> (String, &ArgMatches) {
    let (mut names, mut inner) = (Vec::new(), typed);
    while let Some((name, typed)) = inner.subcommand() {
        names.push(name);
        inner = typed;
    }
    (names.join(" "), inner)
}

/// Someone typed something that is no command.
pub(crate) fn mistyped(name: &str, error: &clap::Error) -> Problem {
    let stray = match error.get(ContextKind::InvalidArg) {
        Some(ContextValue::String(arg)) => !arg.starts_with('-'),
        _ => false,
    };
    let message = if error.kind() == ErrorKind::UnknownArgument && stray {
        // It could be a password with a space in it, so it is not repeated.
        "There is a value without an option before it.".to_owned()
    } else {
        let text = error.to_string();
        let text = text.split("\n\nUsage:").next().unwrap_or_default();
        text.trim_start_matches("error: ").trim().to_owned()
    };
    Problem::new(
        "usage",
        message,
        format!(
            "{name} --help lists the commands, and --help after a command shows what it takes."
        ),
    )
}
