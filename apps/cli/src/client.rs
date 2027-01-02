//! One person at one instance, as the shared actions of `crates/actions` need them.
use std::sync::OnceLock;

use clap::builder::PossibleValuesParser;
use clap::{Arg, ArgAction, ArgMatches};
use serde_json::{Map, Value};
use snowblocks_actions::{
    Action, Advice, Argument, Chosen, Client, Kind, Need, Pending, Question, Risk, Voice, Who,
};

use crate::app::App;
use crate::ask::{INPUT, Wanted};
use crate::automated;
use crate::choice::{self, Choice};
use crate::note;
use crate::operations::{Operation, Values, option};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::{Caller, Words};
use crate::record;
use crate::session::Session;
use crate::terminal::{self, Entry, command_for};
use crate::text::Text;

/// What this command line calls the arguments and the other commands.
#[derive(Clone, Copy)]
pub(crate) struct Spoken {
    pub(crate) words: &'static Words,
    /// Whose arguments they are, if that is known.
    pub(crate) entry: Option<&'static Entry>,
    /// Whether the name of the program stands before a command, as in help.
    pub(crate) whole: bool,
}

impl Spoken {
    /// In the words of the command that does this operation of the API.
    pub(crate) fn about(words: &'static Words, operation: &str) -> Self {
        Self {
            words,
            entry: command_for(operation).and_then(|command| terminal::find(&command)),
            whole: false,
        }
    }
}

impl Voice for Spoken {
    fn argument(&self, name: &str) -> String {
        let options = self.entry.map(Entry::options);
        let mut options = options.into_iter().flatten();
        let found = options.find(|option| option.get_id() == name);
        let place = found.filter(Arg::is_positional);
        let place = place.and_then(|place| Some(place.get_value_names()?.first()?.to_string()));
        place.unwrap_or_else(|| option(name))
    }

    fn action(&self, name: &str) -> String {
        if self.whole {
            format!("{} {name}", self.words.name)
        } else {
            name.to_owned()
        }
    }

    fn advice(&self) -> Advice {
        Advice {
            nobody_acts: self.words.nobody_acts,
            session_ended: self.words.session_ended,
            someone_else: self.words.someone_else,
        }
    }
}

/// Whoever runs a command, and what they typed.
pub(crate) struct Person<'a> {
    app: &'a App<'a>,
    caller: Option<&'a Caller>,
    spoken: Spoken,
    /// The name that they confirmed in the command.
    pub(crate) confirm: Option<&'a str>,
    here: Here,
    /// Whether a program reads the answer, which nobody can ask.
    pub(crate) for_programs: bool,
    others: OnceLock<Vec<Caller>>,
    /// The agent that runs the command for them.
    agent: Option<String>,
}

impl<'a> Person<'a> {
    /// To look something up, or to run an operation by its name.
    pub(crate) fn new(app: &'a App<'a>, caller: Option<&'a Caller>) -> Self {
        Self {
            app,
            caller,
            spoken: Spoken {
                words: app.words(),
                entry: None,
                whole: false,
            },
            confirm: None,
            here: Here::named(app.words().name),
            for_programs: true,
            others: OnceLock::new(),
            // The instance takes it only from a terminal that signed in, not from a browser.
            agent: caller
                .filter(|caller| matches!(caller.session, Session::Token(_)))
                .and_then(|_| automated::agent()),
        }
    }

    /// To run this command.
    pub(crate) fn running(
        app: &'a App<'a>,
        caller: &'a Caller,
        entry: &'static Entry,
        typed: &'a ArgMatches,
        for_programs: bool,
    ) -> Self {
        let mut person = Self::new(app, Some(caller));
        person.spoken.entry = Some(entry);
        person.confirm = typed.get_one::<String>("confirm").map(String::as_str);
        person.here = Here::new(app.words().name, caller, typed);
        person.for_programs = for_programs;
        person
    }

    /// How to run another command in the same place.
    pub(crate) fn here(&self) -> Here {
        self.here.at(self.app.place())
    }

    pub(crate) const fn app(&self) -> &'a App<'a> {
        self.app
    }

    fn other(&self, at: usize) -> Option<&Caller> {
        let others = self.others.get_or_init(|| self.app.others(self.caller));
        others.get(at)
    }
}

impl Client for Person<'_> {
    fn voice(&self) -> &dyn Voice {
        &self.spoken
    }

    fn operation(&self, id: &str) -> Result<&Operation, Problem> {
        self.app.operation(id)
    }

    fn send<'a>(
        &'a self,
        operation: &'a Operation,
        values: &'a Values,
        who: Who,
    ) -> Pending<'a, Outcome> {
        let caller = match who {
            Who::Me => self.caller,
            Who::Other(at) => self.other(at),
            Who::Nobody => None,
        };
        let session = caller.map(|caller| &caller.session);
        Box::pin(async move { self.app.send(operation, values, session).await.0 })
    }

    fn call<'a>(&'a self, operation: &'a Operation, values: &'a Values) -> Pending<'a, Outcome> {
        Box::pin(self.app.finish(operation, self.caller, values))
    }

    fn signed_in(&self) -> bool {
        self.caller.is_some()
    }

    fn others(&self) -> usize {
        let others = self.others.get_or_init(|| self.app.others(self.caller));
        others.len()
    }

    fn agent(&self) -> Option<&str> {
        self.agent.as_deref()
    }

    fn borrowed(&self, workspace: &str, from: usize) {
        if let (Some(Caller { name, .. }), Some(other)) = (self.caller, self.other(from)) {
            note(&format!(
                "{name} has no workspace {workspace}. Its IDs come from {}, and the command is \
                 sent as {name}.\n",
                other.name
            ));
        }
    }

    fn choose(
        &self,
        wanted: Option<&str>,
        instance: Option<&str>,
        mine: &[Value],
    ) -> Result<Chosen, Problem> {
        let who = instance.zip(self.caller.map(|caller| caller.name.as_str()));
        let choice = choice::workspace(self.app, wanted, who, mine)?;
        let mut because = Value::Object(Map::new());
        choice.because.describe(choice::WORKSPACE, &mut because);
        Ok(Chosen {
            from: choice.because.source(),
            because: because.as_object().cloned().unwrap_or_default(),
            what: choice.what,
        })
    }

    fn settle(&self, workspace: &Value, chosen: &Chosen) {
        let mut shown = Choice::named_only(workspace);
        if let Some(shown) = shown.as_object_mut() {
            shown.extend(chosen.because.clone());
        }
        self.app.settle(shown);
    }

    fn command(&self, command: &str, exactly: bool) -> String {
        if exactly {
            self.here().exactly(command)
        } else {
            self.here().command(command)
        }
    }

    fn confirms(&self, name: &str) -> bool {
        self.has_confirmed(name)
    }

    fn ask(&self, risk: &Risk<'_>) -> Result<(), Outcome> {
        self.ask_for_name(risk)
    }

    fn secret(&self, _name: &str, what: &str, given: Option<&str>) -> Result<String, Problem> {
        let operations = self
            .spoken
            .entry
            .map_or(&[][..], |one| one.action.operations);
        let command = operations.first().and_then(|id| command_for(id));
        let wanted = Wanted {
            what,
            how: Wanted::HOW,
            example: format!("{} -", command.unwrap_or_default()),
        };
        self.read_secret(&wanted, given)
    }

    fn elsewhere(&self, address: Option<&str>) -> String {
        address.map_or_else(
            || "Run it with the address of that instance in --on.".to_owned(),
            |address| format!("The link leads to {address}. Name that instance with --on."),
        )
    }

    fn missing(&self, question: &Question) -> Option<String> {
        self.answer(&Text::default().line(&question.about).waiting(&question.ask))
    }
}

/// The options of a shared action, in its order. Those in `places` stand in the command without a
/// name.
pub(crate) fn options(action: &Action, places: &[&str]) -> Vec<Arg> {
    let arguments = action.arguments.iter();
    let all = arguments.map(|argument| {
        let Argument {
            name, about, value, ..
        } = *argument;
        let arg = Arg::new(name)
            .help(about)
            .conflicts_with_all(argument.not_with);
        let arg = match argument.kind {
            Kind::Flag => arg.action(ArgAction::SetTrue),
            Kind::Text | Kind::Fields => arg.value_name(value),
            Kind::Choice(choices) => arg
                .value_name(value)
                .value_parser(PossibleValuesParser::new(choices)),
            Kind::Count => arg.value_name(value).value_parser(clap::value_parser!(u64)),
            Kind::Number => arg
                .value_name(value)
                .value_parser(clap::value_parser!(u64).range(1..)),
            Kind::Secret => arg
                .value_name(INPUT)
                .help(format!("Read the {name} from standard input")),
            // A kind or a path can follow these options. Repeat the flag for each value.
            Kind::Texts if matches!(name, "where" | "any" | "about") => {
                arg.value_name(value).num_args(1).action(ArgAction::Append)
            }
            // Several behind one flag, or the flag again for each.
            Kind::Texts | Kind::Records(_) => {
                let fewest = usize::from(argument.need != Need::Optional);
                arg.value_name(value)
                    .num_args(fewest..)
                    .action(ArgAction::Append)
            }
        };
        let arg = match argument.need {
            Need::Optional => arg,
            // A terminal asks for a secret that is not there.
            Need::Required => arg.required(argument.kind != Kind::Secret),
            Need::Without(other) => arg.required_unless_present(other),
        };
        if places.contains(&name) {
            // A list in Markdown begins like an option. A known option still counts as one.
            arg.allow_hyphen_values(name == "text")
        } else {
            arg.long(name.replace('_', "-"))
        }
    });
    all.collect()
}

/// What was typed, as the shared actions take it. `given` has a flag as text and one of several
/// values alone.
pub(crate) fn values(action: &Action, options: &[Arg], given: &Values) -> Result<Values, Problem> {
    let mut values = given.clone();
    let numbers = action.arguments.iter();
    for number in numbers.filter(|argument| matches!(argument.kind, Kind::Number | Kind::Count)) {
        if let Some(value) = values.get_mut(number.name) {
            // It was checked when it was read.
            *value = value
                .as_str()
                .and_then(|text| text.parse::<u64>().ok())
                .into();
        }
    }
    for option in options {
        let Some(value) = values.get_mut(option.get_id().as_str()) else {
            continue;
        };
        // Also where only one stands behind the flag, and the flag can be there again.
        let several = matches!(option.get_action(), ArgAction::Append);
        if matches!(option.get_action(), ArgAction::SetTrue) {
            *value = true.into();
        } else if several && !value.is_array() {
            *value = vec![value.take()].into();
        }
    }
    if action.operations == snowblocks_actions::record::CHANGE.operations {
        if let Some(words) = values.remove("set") {
            let words = words
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>();
            let Some(["set", fields @ ..]) = Some(words.as_slice()).filter(|w| w.len() > 1) else {
                return Err(Problem::new(
                    "usage",
                    "Give a field and its value.",
                    "Write set FIELD=VALUE or use --trash.",
                ));
            };
            let mut fields = record::written(fields, &["="])?;
            values.insert("set".to_owned(), fields.remove("=").unwrap_or_default());
        }
        values.remove("wait");
        values.remove("no_wait");
    }
    if action.name == snowblocks_actions::record::note::APPEND.name
        && let Some(value) = values.get_mut("text")
    {
        let words = record::document(value.as_str().unwrap_or_default())?;
        if words.trim().is_empty() {
            return Err(Problem::new(
                "no_input",
                "There is no text to append.",
                "Give some words.",
            ));
        }
        *value = words.into();
    }
    for argument in action.arguments {
        if let Kind::Records(parts) = argument.kind {
            let records = record::typed(&mut values, argument.name, !parts.is_empty())?;
            if let Some(expected) = argument.kind.lacks(&records) {
                let next = "Look at the example in the help of this command.";
                let message = format!("What it reads has to be {expected}.");
                return Err(Problem::new("usage", message, next));
            }
            values.insert(argument.name.to_owned(), records);
        }
    }
    Ok(values)
}

#[cfg(test)]
mod tests {
    use clap::Command;
    use serde_json::json;

    use super::*;

    #[test]
    fn several_texts_stand_behind_one_flag_or_each_behind_its_own() {
        const TAKES: Action = Action {
            arguments: &[Argument::new("email", "ADDRESS", Kind::Texts, "Addresses")],
            ..snowblocks_actions::block::LIST
        };
        let options = options(&TAKES, &[]);
        for line in [
            &["add", "--email", "a@x.example", "b@x.example"][..],
            &["add", "--email", "a@x.example", "--email", "b@x.example"],
        ] {
            let command = Command::new("add").args(options.clone());
            let typed = command.try_get_matches_from(line).unwrap();
            let raw = typed.get_raw("email").unwrap();
            let all: Vec<_> = raw.map(|one| one.to_string_lossy().into_owned()).collect();
            let given = Values::from_iter([("email".to_owned(), json!(all))]);
            assert_eq!(
                values(&TAKES, &options, &given).unwrap()["email"],
                json!(["a@x.example", "b@x.example"]),
            );
        }
    }
}
