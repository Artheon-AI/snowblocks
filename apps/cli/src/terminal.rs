//! How each action of `crates/actions` looks in a terminal. What it does, who may do it and what a
//! refusal means is in the table there, and only there.
//!
//! A group has a file of its own, like `block`, with an `Entry` for each of its actions: the end of
//! its help, which arguments stand without a name, and the text that a person reads. A test names
//! the actions that have none.
use std::pin::Pin;

use clap::{Arg, ArgMatches, Command};
use serde_json::Value;
use snowblocks_actions::block::WATCH;
use snowblocks_actions::{self as actions, Action, action};

use crate::app::{App, Call};
use crate::client::{Person, Spoken, options, values};
use crate::native_blocks::{crm, pipeline};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::Words;
use crate::text::Text;
use crate::work::Work;
use crate::{
    account, address, admin, agent, block, file, invite, member, record, version, workspace,
};

/// In the order of help, which is the one of the table.
const GROUPS: &[&Group] = &[
    &workspace::GROUP,
    &block::GROUP,
    &record::GROUP,
    &crate::job::GROUP,
    &crate::field::GROUP,
    &record::task::GROUP,
    &record::note::GROUP,
    &file::GROUP,
    &pipeline::GROUP,
    &pipeline::option::GROUP,
    &crm::GROUP,
    &member::GROUP,
    &invite::GROUP,
    &account::GROUP,
    &agent::GROUP,
    &admin::GROUP,
    &address::GROUP,
    &version::GROUP,
];

pub(crate) struct Group {
    pub(crate) of: &'static actions::Group,
    /// What someone may look for here and finds elsewhere. NAME stands for the program.
    pub(crate) help: &'static str,
    pub(crate) commands: &'static [Entry],
}

/// One action as a command. It gives JSON, and `text` shows the same JSON to a person.
pub(crate) struct Entry {
    pub(crate) action: &'static Action,
    /// The end of its help, mostly examples. NAME stands for the program.
    help: &'static str,
    /// The arguments that stand in the command without a name.
    places: &'static [&'static str],
    /// Changes what only a terminal needs to know about its options.
    adjusted: fn(Vec<Arg>) -> Vec<Arg>,
    /// Our own code, for what a terminal alone can do or does differently.
    own: Option<Run>,
    pub(crate) text: fn(&Value, &Here) -> Text,
}

/// How a command does what it is for.
type Run = for<'a, 'b> fn(&'a mut Work<'b>) -> Answer<'a>;

pub(crate) type Answer<'a> = Pin<Box<dyn Future<Output = Result<Value, Outcome>> + 'a>>;

impl Entry {
    /// `help` stands below what the action says about itself.
    pub(crate) const fn of(
        action: &'static Action,
        help: &'static str,
        places: &'static [&'static str],
        text: fn(&Value, &Here) -> Text,
    ) -> Self {
        Self {
            action,
            help,
            places,
            adjusted: |options| options,
            own: None,
            text,
        }
    }

    pub(crate) const fn with(mut self, adjusted: fn(Vec<Arg>) -> Vec<Arg>) -> Self {
        self.adjusted = adjusted;
        self
    }

    pub(crate) const fn by(mut self, own: Run) -> Self {
        self.own = Some(own);
        self
    }

    pub(crate) fn options(&self) -> Vec<Arg> {
        (self.adjusted)(options(self.action, self.places))
    }

    fn whole_help(&'static self, words: &'static Words) -> String {
        let help = self.help.replace("NAME", words.name);
        let voice = Spoken {
            words,
            entry: Some(self),
            whole: true,
        };
        match action::said(self.action.more, &voice) {
            more if more.is_empty() || help.is_empty() => more + &help,
            more => format!("{more}\n\n{help}"),
        }
    }
}

pub(crate) fn commands(words: &'static Words) -> impl Iterator<Item = Command> {
    let name = words.name;
    GROUPS.iter().map(move |group| {
        let commands = group.commands.iter().map(|entry| {
            Command::new(entry.action.name)
                .about(entry.action.about)
                .after_help(entry.whole_help(words))
                .args(entry.options())
        });
        Command::new(group.of.name)
            .about(group.of.about)
            .after_help(
                format!(
                    "{}\n\n{name} {} COMMAND --help shows what one takes.",
                    group.help.replace("NAME", name),
                    group.of.name
                )
                .trim_start()
                .to_owned(),
            )
            .subcommand_required(true)
            .disable_help_subcommand(true)
            .subcommands(commands)
    })
}

/// The command with this whole name, such as `block add`.
pub(crate) fn find(command: &str) -> Option<&'static Entry> {
    let (group, name) = command.split_once(' ')?;
    let group = GROUPS.iter().find(|known| known.of.name == group)?;
    let mut commands = group.commands.iter();
    commands.find(|entry| entry.action.name == name)
}

/// The operations of the API that a command for people does, or none if it is no such command.
pub fn covers(command: &str) -> &'static [&'static str] {
    action::find(command).map_or(&[], |action| action.operations)
}

/// The command for people that does this operation of the API, such as `block add`.
pub fn command_for(operation: &str) -> Option<String> {
    action::about(operation).map(|(group, action)| format!("{} {}", group.name, action.name))
}

/// The whole name of the command in these words. Nothing else that was typed is in it.
pub(crate) fn named<'a>(mut words: impl Iterator<Item = &'a str>) -> Option<String> {
    let group = words.find_map(|word| action::GROUPS.iter().find(|group| group.name == word))?;
    let action = words.find_map(|word| group.actions.iter().find(|action| action.name == word));
    Some(action.map_or_else(
        || group.name.to_owned(),
        |action| format!("{} {}", group.name, action.name),
    ))
}

pub(crate) async fn run(
    app: &App<'_>,
    entry: &'static Entry,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let options = entry.options();
    call.given = given(&options, typed);
    let given = values(entry.action, &options, &call.given)?;
    if let Err(outcome) = app.needs(entry.action.operations).await {
        return Ok(outcome);
    }
    let Some(caller) = app.caller().await? else {
        return Err(app.not_signed_in());
    };
    call.here = Here::new(app.words().name, &caller, typed);
    // One that goes on prints each thing as it comes.
    call.lines = entry.action.operations == WATCH.operations;
    let person = Person::running(app, &caller, entry, typed, call.json);
    let mut work = Work::new(entry.action, &person, &caller, typed, &given, call);
    let answer = match entry.own {
        Some(own) => own(&mut work).await,
        None => work.act().await,
    };
    Ok(work.end(answer))
}

/// What was typed, for the record.
fn given(options: &[Arg], typed: &ArgMatches) -> crate::Values {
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

    #[test]
    fn every_action_has_a_command() {
        let name = |group: &str, action: &Action| format!("{group} {}", action.name);
        let all = action::GROUPS.iter();
        let all: Vec<_> = all
            .flat_map(|group| group.actions.iter().map(|one| name(group.name, one)))
            .collect();
        let shown = GROUPS.iter().flat_map(|group| {
            let commands = group.commands.iter();
            commands.map(|entry| name(group.of.name, entry.action))
        });
        let shown: Vec<_> = shown.collect();
        for name in &all {
            let group = name.split(' ').next().unwrap();
            assert!(
                shown.contains(name),
                "{name} has no command. Add an Entry for it to apps/cli/src/{group}.rs, and name a \
                 new group in GROUPS in apps/cli/src/terminal.rs."
            );
        }
        assert_eq!(
            shown, all,
            "Keep the order of the table, and each action once."
        );
    }

    #[test]
    fn what_only_a_terminal_has_is_done_here() {
        for entry in GROUPS.iter().flat_map(|group| group.commands) {
            let nobody_else = matches!(entry.action.run, action::Run::InATerminal(_));
            let name = entry.action.name;
            assert!(
                entry.own.is_some() || !nobody_else,
                "Nothing does {name}. Add by."
            );
        }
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
