//! Every command, and what someone typed.
//!
//! The commands for people are in `terminal`. What needs no instance or no person has a place of its
//! own in `run`.
use clap::error::{ContextKind, ContextValue, ErrorKind};
use clap::{Arg, ArgAction, ArgMatches, Command};
use serde_json::Value;

use crate::app::{App, Call};
use crate::operations::Operation;
use crate::outcome::{Outcome, PLACE, Problem};
use crate::program::{Program, Words};
use crate::{
    api, browser, instances, login, logout, output, server, setup, status, terminal, update,
};

/// The part of help with the options that every command takes.
pub const EVERYWHERE: &str = "Options for every command";

/// All commands of the released program. Ours adds its own to these.
pub fn command(words: &'static Words, operations: &[Operation]) -> Command {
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
        .subcommands(terminal::commands(words))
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
    let app = App::connect(program, operations, typed, call)
        .map_err(|problem| status::no_instance(program, problem, call))?;
    let outcome = act(&app, typed, call).await;
    let mut place = app.place();
    if let Ok(Outcome::Done(answer)) = &outcome {
        now_called(place.get_mut("workspace"), &answer["workspace"]);
    }
    if matches!(outcome, Ok(Outcome::Done(_))) && typed.subcommand_name() == Some(api::NAME) {
        output::note_place(&place);
        return outcome;
    }
    outcome
        .map(|outcome| outcome.at(place.clone()))
        .map_err(|problem| problem.with(PLACE, place))
}

/// Whoever renamed a workspace goes on with its new name.
fn now_called(workspace: Option<&mut Value>, answered: &Value) {
    if let Some(workspace) = workspace
        && workspace["workspace_id"] == answered["workspace_id"]
        && answered["name"].is_string()
    {
        workspace["name"] = answered["name"].clone();
    }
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
    if let Some(entry) = terminal::find(&name) {
        return terminal::run(app, entry, typed, call).await;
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
            let of_action = || terminal::named(words.iter().map(String::as_str));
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
                .or_else(of_action)
                .or_else(|| of_its_own().map(ToOwned::to_owned));
            let named = call.command.as_deref();
            Err(mistyped(name, named, &command, &words, &error))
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

/// What someone can choose from who typed a command that is not there, or none. That is the group
/// in which they looked, or else every group that has such a command. Nothing for the group of
/// operations, which has too many.
fn beside(command: &Command, words: &[String], error: &clap::Error) -> Vec<String> {
    if !matches!(
        error.kind(),
        ErrorKind::InvalidSubcommand | ErrorKind::MissingSubcommand
    ) {
        return Vec::new();
    }
    let typed = given(error, ContextKind::InvalidSubcommand);
    // What other programs call it.
    let other = match typed {
        Some("install") if words.first().is_some_and(|first| first == "install") => setup::NAME,
        Some("connect") if words.first().is_some_and(|first| first == "connect") => "agent, login",
        _ => "",
    };
    if !other.is_empty() {
        return other.split(", ").map(ToOwned::to_owned).collect();
    }
    let before = words.iter().take_while(|word| Some(word.as_str()) != typed);
    let groups = before.filter_map(|word| command.find_subcommand(word));
    let listed = |group: &&Command| group.get_name() != api::NAME;
    if let Some(group) = groups.last() {
        let commands = Some(group).filter(listed).into_iter();
        let commands = commands.flat_map(Command::get_subcommands);
        let commands = commands.filter(|one| !one.is_hide_set());
        return commands.map(|one| one.get_name().to_owned()).collect();
    }
    let groups = command.get_subcommands().filter(listed);
    let has =
        groups.filter(|group| typed.is_some_and(|typed| group.find_subcommand(typed).is_some()));
    has.map(|group| format!("{} {}", group.get_name(), typed.unwrap_or_default()))
        .collect()
}

/// What the help of a group says about what people look for in it and find elsewhere.
fn elsewhere(command: &Command, words: &[String], error: &clap::Error) -> String {
    let typed = given(error, ContextKind::InvalidSubcommand);
    let before = words.iter().take_while(|word| Some(word.as_str()) != typed);
    let group = before
        .filter_map(|word| command.find_subcommand(word))
        .last();
    let help = group
        .and_then(Command::get_after_help)
        .map(ToString::to_string);
    let help = help.as_deref().and_then(|help| help.split_once("\n\n"));
    help.map_or_else(String::new, |(about, _)| format!("{about} "))
}

/// The command that someone typed, as far as there is one. Its help is the one they need.
fn whole(command: &Command, words: &[String]) -> Option<String> {
    let mut one = command;
    let mut names = Vec::new();
    for word in words.iter().filter(|word| !word.starts_with('-')) {
        if !one.has_subcommands() || one.get_name() == api::NAME {
            break;
        }
        let Some(found) = one.find_subcommand(word) else {
            break;
        };
        names.push(found.get_name());
        one = found;
    }
    (!names.is_empty()).then(|| names.join(" "))
}

/// What this one command takes, for whoever gave it something else. None if it is a group.
fn takes(name: &str, command: &Command, named: &str, error: &clap::Error) -> Option<String> {
    let mut one = command;
    for word in named.split(' ') {
        one = one.find_subcommand(word)?;
    }
    if one.has_subcommands() {
        return None;
    }
    let wrong = given(error, ContextKind::InvalidArg).unwrap_or_default();
    if error.kind() == ErrorKind::UnknownArgument && wrong.starts_with('-') {
        let own = one
            .get_arguments()
            .filter(|arg| !arg.is_global_set() && !arg.is_hide_set());
        let own = own.filter_map(|arg| arg.get_long().filter(|long| *long != "help"));
        let own: Vec<_> = own.map(|long| format!("--{long}")).collect();
        if !own.is_empty() {
            return Some(format!("It has these options: {}. ", own.join(", ")));
        }
    }
    let usage = one.clone().bin_name(format!("{name} {named}"));
    let usage = usage.clone().render_usage().to_string();
    let usage = usage.trim_start_matches("Usage: ").trim();
    let workspace = snowblocks_actions::action::find(named).is_some_and(|one| one.in_workspace);
    let workspace = if workspace && error.kind() == ErrorKind::UnknownArgument {
        "Another workspace goes behind -w. "
    } else {
        ""
    };
    Some(format!("It is used like this: {usage}. {workspace}"))
}

/// Someone typed something that is no command. `named` is the part of it that is one of `command`.
pub(crate) fn mistyped(
    name: &str,
    named: Option<&str>,
    command: &Command,
    words: &[String],
    error: &clap::Error,
) -> Problem {
    let beside = beside(command, words, error);
    let elsewhere = elsewhere(command, words, error);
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
        _ if beside.len() == 1 => Some(format!("Did you mean {}? ", beside[0])),
        _ if !beside.is_empty() => Some(format!(
            "Choose one of these: {}. {elsewhere}",
            beside.join(", ")
        )),
        _ => suggested
            .map(|one| format!("Did you mean {one}? "))
            .or_else(|| takes(name, command, named?, error)),
    };
    let help = match whole(command, words).as_deref().or(named) {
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
    fn each_about_takes_one_record_wherever_the_paths_stand() {
        for args in [
            ["--about", "Lake", "a.pdf", "--about", "Hill", "b.pdf"],
            ["a.pdf", "--about", "Lake", "b.pdf", "--about", "Hill"],
        ] {
            let line = ["snowblocks", "file", "add"].into_iter().chain(args);
            let typed = crate::command(crate::Program::words(&crate::Released), &[])
                .try_get_matches_from(line)
                .unwrap();
            let (_, files) = typed.subcommand().unwrap();
            let (_, add) = files.subcommand().unwrap();
            let all = |key| add.get_many::<String>(key).unwrap().collect::<Vec<_>>();
            assert_eq!(all("paths"), ["a.pdf", "b.pdf"]);
            assert_eq!(all("about"), ["Lake", "Hill"]);
        }
    }

    #[test]
    fn words_for_a_note_can_begin_with_a_list() {
        let line = [
            "snowblocks",
            "note",
            "append",
            "Visit",
            "- Ask Ada",
            "-w",
            "Tidewell",
        ];
        let typed = crate::command(crate::Program::words(&crate::Released), &[])
            .try_get_matches_from(line)
            .unwrap();
        let (_, note) = typed.subcommand().unwrap();
        let (_, append) = note.subcommand().unwrap();
        assert_eq!(append.get_one::<String>("text").unwrap(), "- Ask Ada");
        assert_eq!(append.get_one::<String>("workspace").unwrap(), "Tidewell");
    }

    #[test]
    fn a_group_lists_its_commands_and_guesses_none() {
        let words = crate::Program::words(&crate::Released);
        let next = |line: &[&str]| next(words, line);
        let rename = next(&["block", "rename", "CRM"]);
        assert!(
            rename.starts_with("Choose one of these: list, "),
            "{rename}"
        );
        assert!(rename.contains("edit, "), "{rename}");
        assert!(!rename.contains("Did you mean"), "{rename}");
        let blok = next(&["blok", "list"]);
        assert!(blok.starts_with("Did you mean block?"), "{blok}");
        // Also the commands of this machine, without one that is only for the service.
        let forgot = next(&["server", "reset-password", "nora"]);
        assert!(
            forgot.contains("recover") && !forgot.contains("updater"),
            "{forgot}"
        );
        let both = next(&["server", "uninstall", "--delete-data", "--yes"]);
        assert!(
            both.contains("snowblocks server uninstall --help"),
            "{both}"
        );
        // People type the end of a name, or look for it in the wrong group.
        let logs = next(&["logs"]);
        assert!(logs.starts_with("Did you mean server logs? "), "{logs}");
        // It also says where to find what is not in the group, and what other programs call it.
        let connect = next(&["agent", "connect"]);
        assert!(connect.contains("To connect one, "), "{connect}");
        let install = next(&["install"]);
        assert!(install.starts_with("Did you mean setup? "), "{install}");
        let add = next(&["add", "nora"]);
        assert!(
            add.starts_with(
                "Choose one of these: block add, record add, field add, file add, option add, admin add. "
            ),
            "{add}"
        );
    }

    fn next(words: &'static Words, line: &[&str]) -> String {
        let mut command = crate::command(words, &[]);
        let typed: Vec<_> = line.iter().map(ToString::to_string).collect();
        let whole = std::iter::once("snowblocks").chain(line.iter().copied());
        let error = command.try_get_matches_from_mut(whole).unwrap_err();
        let named = terminal::named(line.iter().copied());
        mistyped("snowblocks", named.as_deref(), &command, &typed, &error).next
    }

    /// Whoever has the right command needs to know what it takes, and no other commands.
    #[test]
    fn a_command_says_what_it_takes() {
        let words = crate::Program::words(&crate::Released);
        let next = |line: &[&str]| next(words, line);
        let used = "It is used like this: snowblocks invite create [OPTIONS] <ROLE>. ";
        for line in [&["invite", "create"][..], &["invite", "create", "member"]] {
            let next = next(line);
            assert!(next.starts_with(used), "{next}");
            assert!(!next.contains("Choose one"), "{next}");
        }
        let two = next(&["workspace", "rename", "North", "South"]);
        assert!(
            two.contains("workspace rename [OPTIONS] <NAME>. Another workspace goes behind -w."),
            "{two}"
        );
        let top = next(&["block", "arrange", "CRM", "--top"]);
        assert!(
            top.starts_with("It has these options: --first, --last, "),
            "{top}"
        );
        assert!(!top.contains("--json") && !top.contains("--help,"), "{top}");
    }
}
