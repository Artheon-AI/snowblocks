//! Every command, and what someone typed.
//!
//! The commands for people are in `table`. What needs no instance or no person has a place of its
//! own in `run`.
use clap::error::{ContextKind, ContextValue, ErrorKind};
use clap::{Arg, ArgAction, ArgMatches, Command};

use crate::app::{App, Call};
use crate::operations::Operation;
use crate::outcome::{Outcome, PLACE, Problem};
use crate::program::{Program, Words};
use crate::{api, browser, instances, login, logout, output, server, setup, status, table, update};

/// The part of help with the options that every command takes.
pub const EVERYWHERE: &str = "Options for every command";

/// All commands of the released program. Ours adds its own to these.
pub fn command(words: &Words, operations: &[Operation]) -> Command {
    Command::new("snowblocks")
        .bin_name(words.name)
        .version(env!("CARGO_PKG_VERSION"))
        .about("Does in a running Snowblocks what a person can do there.")
        .after_help(format!(
            "{} COMMAND --help shows what one takes.\n\n\
             Text in a terminal, JSON elsewhere or with --json. The exit code is 0 if it was done, \
             1 if it was refused, and 2 if nothing was run or nobody knows.",
            words.name
        ))
        .term_width(80)
        .next_help_heading(EVERYWHERE)
        .args([
            Arg::new("workspace")
                .short('w')
                .long("workspace")
                .value_name("NAME")
                .global(true)
                .help(
                    "The workspace, by its name or ID, instead of the one that workspace use chose",
                ),
            Arg::new("on")
                .long("on")
                .value_name("ADDRESS")
                .global(true)
                .help("The instance, by its address, instead of the one that instance use chose"),
            Arg::new("json")
                .long("json")
                .action(ArgAction::SetTrue)
                .global(true)
                .help("Answer in JSON, also in a terminal"),
            Arg::new("confirm")
                .long("confirm")
                .value_name("NAME")
                .global(true)
                .help("The name of what a command deletes, removes, leaves, shares or hands over"),
        ])
        .subcommands([
            login::command(),
            logout::command(),
            status::command(),
            browser::command(),
            instances::command(words.name),
            setup::command(),
            server::command(words.name),
            update::command(),
        ])
        .subcommands(table::commands(words))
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
    call.here = output::Here::named(program.words().name);
    // A command that needs no instance yet, or that chooses one, belongs before `connect`.
    if typed.subcommand_name() == Some(login::NAME) {
        return login::run(program, operations, typed, call).await;
    }
    if typed.subcommand_name() == Some(logout::NAME) {
        return logout::run(program, operations, typed, call).await;
    }
    match typed.subcommand_name() {
        None => return status::home(program, operations, typed, call).await,
        Some(status::NAME) => {
            return status::run(program, operations, chosen(typed).1, call).await;
        }
        Some(instances::NAME) => return instances::run(program, chosen(typed).1),
        Some(setup::NAME) => {
            about_this_machine(typed)?;
            return setup::run(program, chosen(typed).1, call).await;
        }
        Some(server::NAME) => {
            about_this_machine(typed)?;
            return server::run(program, chosen(typed), call).await;
        }
        Some(update::NAME) => {
            about_this_machine(typed)?;
            return update::run(program, chosen(typed).1, call).await;
        }
        _ => {}
    }
    let app = App::connect(program, operations, typed, call)?;
    let outcome = act(&app, typed, call).await;
    let place = app.place();
    if matches!(outcome, Ok(Outcome::Done(_))) && typed.subcommand_name() == Some(api::NAME) {
        output::note_place(&place);
        return outcome;
    }
    outcome
        .map(|outcome| outcome.at(place.clone()))
        .map_err(|problem| problem.with(PLACE, place))
}

/// Run a command at the instance that was chosen for it.
async fn act(app: &App<'_>, typed: &ArgMatches, call: &mut Call) -> Result<Outcome, Problem> {
    if let Some((api::NAME, typed)) = typed.subcommand() {
        return api::run(app, typed, call).await;
    }
    if typed.subcommand_name() == Some(browser::NAME) {
        return Ok(browser::run(app));
    }
    let (name, typed) = chosen(typed);
    if let Some(entry) = table::find(&name) {
        return table::run(app, entry, typed, call).await;
    }
    Err(Problem::new(
        "usage",
        "This command does nothing.",
        format!("{} --help lists the commands.", app.words().name),
    ))
}

/// Read the command line. None when someone asked for help, which is then shown.
///
/// # Errors
/// Says what is wrong with the line.
pub fn read(
    name: &str,
    mut command: Command,
    operations: &[Operation],
    call: &mut Call,
) -> Result<Option<ArgMatches>, Problem> {
    // Also when the rest of the line is wrong.
    call.json = output::is_for_programs() || std::env::args().any(|word| word == "--json");
    match command.try_get_matches_from_mut(std::env::args_os()) {
        Ok(typed) => {
            call.command = Some(chosen(&typed).0).filter(|name| !name.is_empty());
            Ok(Some(typed))
        }
        Err(help) if help.exit_code() == 0 => {
            output::help(&help.to_string());
            Ok(None)
        }
        Err(error) => {
            call.mistyped = true;
            // Only names that are known, because anything else could be a secret.
            let words: Vec<_> = std::env::args().skip(1).collect();
            let of_api = words
                .iter()
                .find(|word| operations.iter().any(|operation| operation.id == **word))
                .map(|id| format!("{} {id}", api::NAME));
            let of_table = || table::named(words.iter().map(String::as_str));
            let own = [
                login::NAME,
                logout::NAME,
                status::NAME,
                browser::NAME,
                instances::NAME,
                setup::NAME,
                server::NAME,
                update::NAME,
            ];
            let of_its_own = || {
                own.into_iter()
                    .find(|name| words.iter().any(|word| word == name))
            };
            call.command = of_api
                .or_else(of_table)
                .or_else(|| of_its_own().map(ToOwned::to_owned));
            let beside = beside(&command, &words, &error);
            Err(mistyped(name, call.command.as_deref(), &beside, &error))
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

/// Refuse `--on` where it means nothing: setup and the commands of the server change the machine they run on, whatever `--on` says.
fn about_this_machine(typed: &ArgMatches) -> Result<(), Problem> {
    let Some(address) = chosen(typed).1.get_one::<String>("on") else {
        return Ok(());
    };
    Err(Problem::new(
        "usage",
        format!("This command is about the machine it runs on, and not about {address}."),
        "Leave out --on to go on here. For another machine, run it there.",
    ))
}

fn given(error: &clap::Error, kind: ContextKind) -> Option<&str> {
    match error.get(kind) {
        Some(ContextValue::String(one)) => Some(one),
        Some(ContextValue::Strings(all)) => all.first().map(String::as_str),
        _ => None,
    }
}

/// The commands of the group in which someone typed one that it lacks. None for the group of
/// operations, which has too many.
fn beside(command: &Command, words: &[String], error: &clap::Error) -> Vec<String> {
    let typed = given(error, ContextKind::InvalidSubcommand);
    let before = words.iter().take_while(|word| Some(word.as_str()) != typed);
    let groups = before.filter_map(|word| command.find_subcommand(word));
    let group = groups.last().filter(|group| group.get_name() != api::NAME);
    let commands = group.into_iter().flat_map(Command::get_subcommands);
    commands.map(|one| one.get_name().to_owned()).collect()
}

/// Someone typed something that is no command. `command` is the part of it that is one, and
/// `beside` is what they can choose from.
pub(crate) fn mistyped(
    name: &str,
    command: Option<&str>,
    beside: &[String],
    error: &clap::Error,
) -> Problem {
    let given = |kind| given(error, kind);
    let stray = given(ContextKind::InvalidArg).is_some_and(|arg| !arg.starts_with('-'));
    let message = match error.kind() {
        ErrorKind::InvalidSubcommand => {
            let typed = given(ContextKind::InvalidSubcommand).unwrap_or_default();
            format!("There is no command {typed}.")
        }
        ErrorKind::MissingSubcommand => "A command is missing.".to_owned(),
        // It could be a password with a space in it, so it is not repeated.
        ErrorKind::UnknownArgument if stray => {
            "There is one value too many. One with spaces needs quotes around it.".to_owned()
        }
        _ => {
            let text = error.to_string();
            let text = text.split("\n\n").next().unwrap_or_default();
            let text = text.trim_start_matches("error: ");
            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
            let mut letters = text.chars();
            let first = letters.next().map(|first| first.to_uppercase().to_string());
            format!("{}{}.", first.unwrap_or_default(), letters.as_str())
        }
    };
    let suggested = [
        ContextKind::SuggestedSubcommand,
        ContextKind::SuggestedArg,
        ContextKind::SuggestedValue,
    ];
    let suggested = suggested.into_iter().find_map(given);
    let meant = match error.get(ContextKind::ValidSubcommand) {
        // There are too many operations of the API to name them here.
        Some(ContextValue::Strings(all)) if all.len() < 20 => {
            Some(format!("Choose one of these: {}. ", all.join(", ")))
        }
        // The one that looks most like it can do something else, such as remove for rename.
        _ if !beside.is_empty() => Some(format!("Choose one of these: {}. ", beside.join(", "))),
        _ => suggested.map(|one| format!("Did you mean {one}? ")),
    };
    let help = match command {
        Some(command) => format!("{name} {command} --help shows what it takes."),
        None => format!("{name} --help lists the commands."),
    };
    let next = meant.unwrap_or_default() + &help;
    Problem::new("usage", message, next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_about_this_machine_takes_no_other_snowblocks() {
        let words = crate::Program::words(&crate::Released);
        let refused = |line: &[&str]| {
            let line = std::iter::once("snowblocks").chain(line.iter().copied());
            let typed = crate::command(words, &[]).try_get_matches_from(line);
            about_this_machine(&typed.unwrap()).err()
        };
        let elsewhere = "https://crm.example.com";
        for line in [
            &["setup", "--on", elsewhere][..],
            &["--on", elsewhere, "server", "uninstall", "--yes"],
            &["server", "status", "--on", elsewhere],
        ] {
            let problem = refused(line).unwrap_or_else(|| panic!("{line:?} was accepted"));
            assert_eq!(problem.error, "usage");
            assert!(problem.message.contains(elsewhere), "{}", problem.message);
        }
        assert!(refused(&["server", "status"]).is_none());
    }

    #[test]
    fn a_group_lists_its_commands_and_guesses_none() {
        let words = crate::Program::words(&crate::Released);
        let next = |line: &[&str]| {
            let mut command = crate::command(words, &[]);
            let words: Vec<_> = line.iter().map(ToString::to_string).collect();
            let line = std::iter::once("snowblocks").chain(line.iter().copied());
            let error = command.try_get_matches_from_mut(line).unwrap_err();
            mistyped(
                "snowblocks",
                None,
                &beside(&command, &words, &error),
                &error,
            )
            .next
        };
        let rename = next(&["block", "rename", "CRM"]);
        assert!(
            rename.starts_with("Choose one of these: list, "),
            "{rename}"
        );
        assert!(rename.contains("edit, "), "{rename}");
        assert!(!rename.contains("Did you mean"), "{rename}");
        let blok = next(&["blok", "list"]);
        assert!(blok.starts_with("Did you mean block?"), "{blok}");
    }
}
