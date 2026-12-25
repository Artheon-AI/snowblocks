//! The one table of commands for people, and what each does for the API.
//!
//! A group is a noun with a file of its own, like `block`, which has a `Group` with an `Entry` for
//! each verb. To add one, write its file and name it in `GROUPS`. Every operation of the API is
//! here once: in an entry, or in `WITHOUT` with the reason. The test below names those that are
//! missing.
//!
//! An entry for one of the shared actions takes from there what it does. See `Entry::of`.
use std::pin::Pin;

use clap::{Arg, ArgMatches, Command};
use serde_json::Value;
use snowblocks_actions::action::{self as shared, Action, Effect};
use snowblocks_actions::block::WATCH;

use crate::app::{App, Call};
use crate::client::{Person, Spoken, values};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::Words;
use crate::text::Text;
use crate::work::Work;
use crate::{account, address, admin, block, invite, member, workspace};

pub(crate) use snowblocks_actions::Refusal;

/// In the order of help.
const GROUPS: &[&Group] = &[
    &workspace::GROUP,
    &block::GROUP,
    &member::GROUP,
    &invite::GROUP,
    &account::GROUP,
    &admin::GROUP,
    &address::GROUP,
];

/// Whoever does this has to confirm the name of what they lose or give away, in its command and by
/// its operation.
pub(crate) fn cannot_be_undone(operation: &str) -> bool {
    let action = shared::about(operation).map(|(_, action)| action);
    action.is_some_and(|action| action.effect == Effect::CannotBeUndone)
}

/// What stays without a command, and why.
#[cfg(test)]
const WITHOUT: &[(&str, &str)] = &[
    (
        "getHealth",
        "It says that a server answers. Every command notices when none does.",
    ),
    (
        "getReadiness",
        "It says which instance this is and who is signed in. Every command reads it for itself.",
    ),
    (
        "getClientAuthorization",
        "Only the desktop app signs in this way.",
    ),
    ("approveClient", "Only the desktop app signs in this way."),
    (
        "exchangeClientCode",
        "Only the desktop app signs in this way.",
    ),
    ("signIn", "It takes a password, and login needs none."),
    (
        "startTerminalSignIn",
        "A terminal that signs in does it, with a secret of its own.",
    ),
    (
        "previewTerminalSignIn",
        "Only the page behind the link of a login does it, in a browser.",
    ),
    (
        "answerTerminalSignIn",
        "Only a browser may allow a terminal to sign in.",
    ),
    (
        "previewAgent",
        "Only the page that an agent opens does it, in a browser.",
    ),
    (
        "answerAgent",
        "Only a browser may let an agent work as someone.",
    ),
    (
        "collectTerminalSession",
        "A terminal that signs in does it, with a secret of its own.",
    ),
    (
        "openWorkspace",
        "It says of one workspace what `workspace list` says of all.",
    ),
    (
        "loadPicture",
        "A terminal shows no picture. `account show` and `workspace list` say whether there is one.",
    ),
    (
        "previewInvitation",
        "It shows where a link leads before someone decides. `invite accept` says it afterwards.",
    ),
    (
        "joinWithInvitation",
        "Joining as a new person stays in the browser and the app, where they choose a password. \
         The instance refuses it to a client with a session of its own.",
    ),
    (
        "claimInstance",
        "Creating the first account stays in the browser and the app, where its owner chooses a \
         password.",
    ),
    (
        "proveDomain",
        "`address use` asks for it at the domain, without a session.",
    ),
    (
        "allowCertificate",
        "Only the proxy on the machine of the instance does it.",
    ),
    (
        "previewReset",
        "Only the page that a link for a new password opens does it.",
    ),
    (
        "resetPassword",
        "Setting a password with a link stays in the browser and the app, for someone who cannot \
         sign in. The instance refuses it to a client with a session of its own.",
    ),
];

pub(crate) struct Group {
    pub(crate) name: &'static str,
    pub(crate) about: &'static str,
    pub(crate) commands: &'static [Entry],
    pub(crate) refusals: &'static [Refusal],
}

/// One command. It gives JSON, and `text` shows the same JSON to a person.
pub(crate) struct Entry {
    /// What it runs, unless its group has not moved to `crates/actions` yet.
    pub(crate) action: Option<&'static Action>,
    pub(crate) name: &'static str,
    pub(crate) about: &'static str,
    /// The end of its help, mostly examples. NAME stands for the program.
    pub(crate) help: &'static str,
    /// What it does in the API. What it only looks up on the way is not in it. The command needs
    /// the server level of the newest one, which `ADDED` in `crates/local/src/levels.rs` names.
    pub(crate) operations: &'static [&'static str],
    /// Said to whoever is refused.
    pub(crate) who: &'static str,
    /// The command that shows whether it was done, after a lost answer. None if it only reads.
    pub(crate) look: Option<&'static str>,
    pub(crate) options: fn() -> Vec<Arg>,
    pub(crate) run: Run,
    pub(crate) text: fn(&Value, &Here) -> Text,
}

/// How a command does what it is for.
type Run = for<'a, 'b> fn(&'a mut Work<'b>) -> Answer<'a>;

impl Entry {
    /// A command that runs a shared action. `help` stands below what the action says itself.
    pub(crate) const fn of(
        action: &'static Action,
        help: &'static str,
        options: fn() -> Vec<Arg>,
        text: fn(&Value, &Here) -> Text,
    ) -> Self {
        Self {
            action: Some(action),
            name: action.name,
            about: action.about,
            help,
            operations: action.operations,
            who: action.who,
            look: action.look,
            options,
            run: |work| Box::pin(work.act()),
            text,
        }
    }

    /// The same with code of our own, for what a terminal alone can do or does differently.
    pub(crate) const fn by(mut self, run: Run) -> Self {
        self.run = run;
        self
    }

    /// The end of its help. What a shared action says about itself comes first.
    fn whole_help(&'static self, group: &str, words: &'static Words) -> String {
        let help = self.help.replace("NAME", words.name);
        let action = shared::find(&format!("{group} {}", self.name));
        let voice = Spoken {
            words,
            entry: Some(self),
            whole: true,
        };
        let more = action.map(|action| shared::said(action.more, &voice));
        match more.unwrap_or_default() {
            more if more.is_empty() || help.is_empty() => more + &help,
            more => format!("{more}\n\n{help}"),
        }
    }
}

pub(crate) type Answer<'a> = Pin<Box<dyn Future<Output = Result<Value, Outcome>> + 'a>>;

pub(crate) fn commands(words: &'static Words) -> impl Iterator<Item = Command> {
    let name = words.name;
    GROUPS.iter().map(move |group| {
        let commands = group.commands.iter().map(|entry| {
            Command::new(entry.name)
                .about(entry.about)
                .after_help(entry.whole_help(group.name, words))
                .args((entry.options)())
        });
        Command::new(group.name)
            .about(group.about)
            .after_help(format!(
                "{name} {} COMMAND --help shows what one takes.",
                group.name
            ))
            .subcommand_required(true)
            .disable_help_subcommand(true)
            .subcommands(commands)
    })
}

/// The command with this whole name, such as `block add`.
pub(crate) fn find(command: &str) -> Option<&'static Entry> {
    let (group, name) = command.split_once(' ')?;
    let group = GROUPS.iter().find(|known| known.name == group)?;
    group.commands.iter().find(|entry| entry.name == name)
}

/// The whole name of a command, such as `block add`.
pub(crate) fn whole_name(entry: &'static Entry) -> String {
    let same = |one: &Entry| (one.name, one.about) == (entry.name, entry.about);
    let group = GROUPS.iter().find(|group| group.commands.iter().any(same));
    let group = group.map_or("", |group| group.name);
    format!("{group} {}", entry.name)
}

/// Whatever is about this operation of the API.
pub(crate) fn about(operation: &str) -> Option<(&'static Group, &'static Entry)> {
    let mut all = GROUPS.iter().flat_map(|group| {
        let entries = group.commands.iter();
        entries.map(|entry| (*group, entry))
    });
    all.find(|(_, entry)| entry.operations.contains(&operation))
}

/// The operations of the API that a command for people does, or none if it is no such command.
pub fn covers(command: &str) -> &'static [&'static str] {
    find(command).map_or(&[], |entry| entry.operations)
}

/// The command for people that does this operation of the API, such as `block add`.
pub fn command_for(operation: &str) -> Option<String> {
    about(operation).map(|(group, entry)| format!("{} {}", group.name, entry.name))
}

/// The whole name of the command in these words. Nothing else that was typed is in it.
pub(crate) fn named<'a>(mut words: impl Iterator<Item = &'a str>) -> Option<String> {
    let group = words.find_map(|word| GROUPS.iter().find(|group| group.name == word))?;
    let entry = words.find_map(|word| group.commands.iter().find(|entry| entry.name == word));
    Some(entry.map_or_else(
        || group.name.to_owned(),
        |entry| format!("{} {}", group.name, entry.name),
    ))
}

pub(crate) async fn run(
    app: &App<'_>,
    entry: &'static Entry,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    call.given = given(entry, typed);
    if let Err(outcome) = app.needs(entry.operations).await {
        return Ok(outcome);
    }
    let Some(caller) = app.caller().await? else {
        return Err(app.not_signed_in());
    };
    call.here = Here::new(app.words().name, &caller, typed);
    // One that goes on prints each thing as it comes.
    call.lines = entry.operations == WATCH.operations;
    let person = Person::running(app, &caller, entry, typed, call.json);
    let given = values(entry, &call.given);
    let mut work = Work::new(entry, &person, &caller, typed, &given, call);
    let answer = (entry.run)(&mut work).await;
    Ok(work.end(entry, answer))
}

/// What was typed, for the record.
fn given(entry: &Entry, typed: &ArgMatches) -> crate::Values {
    let options = (entry.options)();
    let names = options.iter().map(|option| option.get_id().as_str());
    let given = names.chain(["workspace", "confirm"]).filter_map(|name| {
        let source = typed.value_source(name)?;
        if source != clap::parser::ValueSource::CommandLine {
            return None;
        }
        let raw = typed.get_raw(name)?;
        let mut all: Vec<Value> = raw.map(|value| value.to_string_lossy().into()).collect();
        let value = if all.len() == 1 { all.pop() } else { None };
        Some((name.to_owned(), value.unwrap_or(Value::Array(all))))
    });
    given.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What is wrong with the table for these operations, each with what to do.
    fn problems(operations: &[&str]) -> Vec<String> {
        let entries = GROUPS.iter().flat_map(|group| group.commands);
        let in_commands = entries.flat_map(|entry| entry.operations.iter().copied());
        let reasons = WITHOUT.iter().map(|(id, _)| *id);
        let known: Vec<_> = in_commands.chain(reasons).collect();
        let mut problems = Vec::new();
        for id in operations {
            match known.iter().filter(|known| *known == id).count() {
                1 => {}
                0 => problems.push(format!(
                    "{id} has no command. Add one in the file of its group, or a reason in \
                     WITHOUT in apps/cli/src/table.rs."
                )),
                _ => problems.push(format!(
                    "{id} is in apps/cli/src/table.rs more than once. Keep its command."
                )),
            }
        }
        let gone = known.iter().filter(|id| !operations.contains(id));
        problems.extend(gone.map(|id| {
            format!("{id} is no operation any more. Remove it from apps/cli/src/table.rs.")
        }));
        problems
    }

    #[test]
    fn every_operation_has_a_command_or_a_reason() {
        let operations = crate::operations(&crate::document().unwrap());
        let mut ids: Vec<_> = operations.iter().map(|one| one.id.as_str()).collect();
        let problems_now = problems(&ids);
        assert!(problems_now.is_empty(), "\n{}\n", problems_now.join("\n"));

        // One that is new, and one that is gone.
        ids.retain(|id| *id != "addBlock");
        ids.push("labelShelf");
        let [new, gone] = &problems(&ids)[..] else {
            panic!("{:?}", problems(&ids));
        };
        assert!(new.contains("labelShelf has no command"), "{new}");
        assert!(gone.contains("addBlock is no operation"), "{gone}");
    }

    #[test]
    fn help_stays_inside_80_columns() {
        let words = crate::Program::words(&crate::Released);
        let mut command = crate::command(words, &[]);
        command.build();
        let mut all = vec![command];
        while let Some(mut command) = all.pop() {
            let help = command.render_long_help().to_string();
            for line in help.lines() {
                assert!(line.chars().count() <= 80, "{line}");
            }
            all.extend(command.get_subcommands().cloned());
        }
    }
}
