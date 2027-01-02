//! The table of actions, and what every one of them says about itself.
//!
//! People in a terminal and agents read the same texts. Where `more`, `who` or a refusal names an
//! argument or another action it has them in braces, as in `{part}` or `{block list}`, and `said`
//! puts in what the client calls them.
use serde_json::Value;

use crate::client::{Pending, Voice};
use crate::native_blocks::{crm, pipeline};
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::work::Work;
use crate::{
    account, address, admin, agent, block, file, invite, member, record, version, workspace,
};

/// In the order in which they are listed.
pub const GROUPS: &[&Group] = &[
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

/// The workspace that an action is about, for those that are about one.
pub const WORKSPACE: &str = "workspace";

/// The actions on one kind of thing.
pub struct Group {
    /// Such as `block`.
    pub name: &'static str,
    pub about: &'static str,
    pub actions: &'static [Action],
    pub refusals: &'static [Refusal],
}

/// One thing that someone wants done.
pub struct Action {
    /// Such as `add`. Its whole name has the group before it.
    pub name: &'static str,
    /// What it does, in one sentence.
    pub about: &'static str,
    /// What else someone has to know before. Can be empty.
    pub more: &'static str,
    pub arguments: &'static [Argument],
    /// Whether it is about one workspace. It then takes `WORKSPACE` beside its arguments.
    pub in_workspace: bool,
    /// What it does in the API. What it only looks up on the way is not in it.
    pub operations: &'static [&'static str],
    pub effect: Effect,
    /// Said to whoever is refused.
    pub who: &'static str,
    /// The action that shows whether it was done, after a lost answer. None if it only reads.
    pub look: Option<&'static str>,
    pub run: Run,
}

/// Who does an action, and how.
#[derive(Clone, Copy)]
pub enum Run {
    /// A person in a terminal and an agent both have it, and both run this. It gives JSON, and
    /// whoever shows that to a person makes a text of it.
    Everywhere(Do),
    /// The command line opens local paths. A tool has its own arguments and only handles text.
    Transfer(Do, &'static [Argument]),
    /// Only the command line has it, and has the code for it too, so no server can run it for an
    /// agent. Says why.
    InATerminal(&'static str),
    /// Only a person does it, in the app or in a terminal. The command line runs this, and no agent
    /// gets a tool. The routes behind it refuse an agent as well. Says where in the app, and why.
    ByAPerson(Do, &'static str, &'static str),
}

type Do = for<'a, 'b> fn(&'a mut Work<'b>) -> Pending<'a, Result<Value, Outcome>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    Reads,
    /// Something is there or different afterwards, and can be changed again.
    Changes,
    /// Someone can get in or do more afterwards. It can be taken back, but until then they had it.
    /// The tool is marked, so that the app of an agent can ask its person first.
    LetsIn,
    /// Something is gone afterwards.
    Removes,
    /// Nobody can take it back, so a person confirms it first.
    CannotBeUndone,
}

/// One value that an action takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Argument {
    pub name: &'static str,
    pub about: &'static str,
    /// What stands for it in an example, such as `BLOCK`. Empty for a flag.
    pub value: &'static str,
    pub kind: Kind,
    pub need: Need,
    /// It makes no sense beside these.
    pub not_with: &'static [&'static str],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Text,
    /// Several texts.
    Texts,
    /// One of these.
    Choice(&'static [&'static str]),
    /// Yes, or not given at all.
    Flag,
    /// A whole number from zero, including an empty field.
    Count,
    /// A whole number from 1.
    Number,
    /// A text that opens something for whoever has it. A terminal reads it unseen, and its name is
    /// one of `meaning::is_secret`, so that no record has it.
    Secret,
    /// Several records, each with these parts. Without any it is a new one, with its fields. A
    /// terminal writes one as `field=value`, or reads all of them as JSON.
    Records(&'static [Argument]),
    /// Some fields of a record with their values.
    Fields,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Need {
    Optional,
    Required,
    /// Required if this other argument is not given.
    Without(&'static str),
}

impl Argument {
    pub const fn new(
        name: &'static str,
        value: &'static str,
        kind: Kind,
        about: &'static str,
    ) -> Self {
        Self {
            name,
            about,
            value,
            kind,
            need: Need::Optional,
            not_with: &[],
        }
    }

    pub const fn text(name: &'static str, value: &'static str, about: &'static str) -> Self {
        Self::new(name, value, Kind::Text, about)
    }

    pub const fn flag(name: &'static str, about: &'static str) -> Self {
        Self::new(name, "", Kind::Flag, about)
    }

    #[must_use]
    pub const fn needed(mut self, need: Need) -> Self {
        self.need = need;
        self
    }

    #[must_use]
    pub const fn not_with(mut self, others: &'static [&'static str]) -> Self {
        self.not_with = others;
        self
    }
}

/// What a reason of the instance means. `refusal::EVERYWHERE` has those that mean the same
/// everywhere.
pub struct Refusal {
    pub reason: &'static str,
    pub message: &'static str,
    pub next: &'static str,
}

/// The action with this whole name, such as `block add`.
pub fn find(name: &str) -> Option<&'static Action> {
    let (group, name) = name.split_once(' ')?;
    let group = GROUPS.iter().find(|known| known.name == group)?;
    group.actions.iter().find(|action| action.name == name)
}

/// Whatever does this operation of the API.
pub fn about(operation: &str) -> Option<(&'static Group, &'static Action)> {
    let mut all = GROUPS.iter().flat_map(|group| {
        let actions = group.actions.iter();
        actions.map(|action| (*group, action))
    });
    all.find(|(_, action)| action.operations.contains(&operation))
}

/// A text of this crate in the words of a client. Never for a text that someone else wrote.
pub fn said(text: &str, voice: &dyn Voice) -> String {
    let mut said = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, name, after)) = named(rest) {
        said.push_str(before);
        said.push_str(&if name.contains(' ') {
            voice.action(name)
        } else {
            voice.argument(name)
        });
        rest = after;
    }
    said + rest
}

/// What stands before the first name in braces, the name and what stands behind it.
fn named(text: &str) -> Option<(&str, &str, &str)> {
    let (before, rest) = text.split_once('{')?;
    let (name, after) = rest.split_once('}')?;
    Some((before, name, after))
}

impl Action {
    /// Why no agent has this as a tool. None if it has.
    pub const fn without_tool(&self) -> Option<&'static str> {
        match self.run {
            Run::Everywhere(_) | Run::Transfer(..) => None,
            Run::InATerminal(why) | Run::ByAPerson(_, _, why) => Some(why),
        }
    }

    /// Do it, for a client that has checked what was given.
    ///
    /// # Errors
    /// Gives whatever became of it, if it was not done.
    pub async fn with(&self, work: &mut Work<'_>) -> Result<Value, Outcome> {
        match self.run {
            Run::Everywhere(run) | Run::Transfer(run, _) | Run::ByAPerson(run, ..) => {
                run(work).await
            }
            Run::InATerminal(why) => {
                let message = "Only a person in a terminal can do this, so nothing was done.";
                Err(Problem::new("only_in_a_terminal", message, why).into())
            }
        }
    }

    pub const fn tool_arguments(&self) -> &'static [Argument] {
        match self.run {
            Run::Transfer(_, arguments) => arguments,
            _ => self.arguments,
        }
    }

    /// Whether these arguments fit, for a client that did not check them itself.
    ///
    /// # Errors
    /// Says which one is wrong and what the action takes.
    pub fn check(&self, given: &Values, voice: &dyn Voice) -> Result<(), Problem> {
        let arguments = if voice.is_agent() {
            self.tool_arguments()
        } else {
            self.arguments
        };
        let call = |name: &str| voice.argument(name);
        let wrong = |message: String| {
            let takes = arguments.iter().map(|argument| argument.name);
            let takes = takes.chain(self.in_workspace.then_some(WORKSPACE));
            let takes: Vec<_> = takes.map(call).collect();
            let next = match &takes[..] {
                [] => "Call it again without any arguments.".to_owned(),
                takes => format!("It takes {}.", takes.join(", ")),
            };
            Err(Problem::new("usage", message, next))
        };
        for (name, value) in given {
            let known = arguments.iter().find(|known| known.name == name);
            let kind = match known {
                Some(argument) => argument.kind,
                None if self.in_workspace && name == WORKSPACE => Kind::Text,
                None => return wrong(format!("There is no argument {name}.")),
            };
            if let Some(expected) = kind.lacks(value) {
                return wrong(format!("{} has to be {expected}.", call(name)));
            }
        }
        for argument in arguments {
            let has = |name: &str| given.get(name).is_some_and(is_given);
            let name = call(argument.name);
            if !has(argument.name) {
                let missing = match argument.need {
                    Need::Optional => false,
                    Need::Required => true,
                    Need::Without(other) => !has(other),
                };
                if missing {
                    return wrong(format!("{name} is missing."));
                }
            } else if let Some(other) = argument.not_with.iter().find(|other| has(other)) {
                return wrong(format!("{name} cannot be used with {}.", call(other)));
            }
        }
        Ok(())
    }
}

/// A flag that is off and an empty list say the same as nothing at all.
fn is_given(value: &Value) -> bool {
    match value {
        Value::Bool(on) => *on,
        Value::Array(all) => !all.is_empty(),
        value => !value.is_null(),
    }
}

impl Kind {
    /// What the value should be instead, if it is something else. Null is nothing at all.
    pub fn lacks(self, value: &Value) -> Option<String> {
        let (fits, expected) = match self {
            Self::Text | Self::Secret => (value.is_string(), "text".to_owned()),
            Self::Texts => (
                value
                    .as_array()
                    .is_some_and(|all| all.iter().all(Value::is_string)),
                "a list of texts".to_owned(),
            ),
            Self::Choice(all) => (
                value.as_str().is_some_and(|value| all.contains(&value)),
                format!("one of {}", all.join(", ")),
            ),
            Self::Flag => (value.is_boolean(), "true or false".to_owned()),
            Self::Count => (value.is_u64(), "a whole number from 0".to_owned()),
            Self::Number => (
                value.as_u64().is_some_and(|number| number > 0),
                "a whole number from 1".to_owned(),
            ),
            Self::Records(parts) => {
                let all = value.as_array().filter(|all| !all.is_empty());
                let each = match parts.iter().map(|part| part.name).collect::<Vec<_>>() {
                    names if names.is_empty() => "its fields".to_owned(),
                    names => names.join(", "),
                };
                (
                    all.is_some_and(|all| all.iter().all(|one| has_parts(parts, one))),
                    format!("a list of records, each with {each}"),
                )
            }
            Self::Fields => (value.is_object(), "fields with their values".to_owned()),
        };
        (!fits && !value.is_null()).then_some(expected)
    }
}

/// Whether this is a record with what it needs, and with nothing else.
fn has_parts(parts: &[Argument], record: &Value) -> bool {
    let Some(record) = record.as_object() else {
        return false;
    };
    let fits = |(name, value): (&String, &Value)| {
        let part = parts.iter().find(|part| part.name == name);
        part.is_some_and(|part| part.kind.lacks(value).is_none())
    };
    let mut needed = parts.iter().filter(|part| part.need == Need::Required);
    parts.is_empty()
        || (record.iter().all(fits)
            && needed.all(|part| record.get(part.name).is_some_and(is_given)))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::client::Advice;
    use crate::meaning::is_secret;
    use crate::refusal::EVERYWHERE;

    struct Plain;

    impl Voice for Plain {
        fn argument(&self, name: &str) -> String {
            name.to_owned()
        }

        fn action(&self, name: &str) -> String {
            name.replace(' ', "_")
        }

        fn advice(&self) -> Advice {
            Advice {
                nobody_acts: "",
                session_ended: "",
                someone_else: "",
            }
        }
    }

    #[test]
    fn a_text_names_only_what_is_there() {
        for group in GROUPS {
            let refusals = group.refusals.iter().map(|one| (None, one.next));
            let texts = group.actions.iter().flat_map(|action| {
                let texts = [action.more, action.who].into_iter();
                texts.map(move |text| (Some(action), text))
            });
            for action in group.actions {
                let arguments = action.arguments.iter().map(|argument| argument.about);
                for text in arguments.chain([action.about]) {
                    assert!(!text.contains('{'), "Nobody replaces the name in: {text}");
                }
            }
            for (action, mut text) in refusals.chain(texts) {
                while let Some((_, name, after)) = named(text) {
                    let own = |action: &Action| action.arguments.iter().any(|a| a.name == name);
                    let known = find(name).is_some() || action.is_some_and(own);
                    assert!(known, "There is no {{{name}}} in {}: {text}", group.name);
                    text = after;
                }
            }
        }
        let text = "Look with {block list} or give {part}.";
        assert_eq!(said(text, &Plain), "Look with block_list or give part.");
    }

    fn is_sentence(text: &str) -> bool {
        text.contains(' ') && text.ends_with('.')
    }

    /// Someone who is refused reads both, and an agent does what the second one says.
    #[test]
    fn a_refusal_says_what_happened_and_what_to_do() {
        let own = GROUPS.iter().flat_map(|group| group.refusals);
        for refusal in own.chain(EVERYWHERE) {
            for text in [refusal.message, refusal.next] {
                assert!(is_sentence(text), "{}: {text}", refusal.reason);
            }
        }
        for action in GROUPS.iter().flat_map(|group| group.actions) {
            assert!(is_sentence(action.who), "{}: {}", action.name, action.who);
        }
    }

    /// A terminal says it when it asks. An agent and its person read only this.
    #[test]
    fn what_a_person_is_asked_first_says_what_it_does() {
        let all = GROUPS.iter().flat_map(|group| group.actions);
        let asks =
            |action: &&Action| matches!(action.effect, Effect::CannotBeUndone | Effect::LetsIn);
        for action in all.filter(asks) {
            assert!(is_sentence(action.more), "{} does not say it", action.name);
        }
    }

    /// Whoever adds one that no agent has says so for others to read.
    #[test]
    fn what_no_agent_has_says_why() {
        let all = GROUPS.iter().flat_map(|group| group.actions);
        let reasons: Vec<_> = all.filter_map(Action::without_tool).collect();
        assert_ne!(reasons.len(), 0);
        for why in reasons {
            let sentence = is_sentence(why) && !why.contains('{');
            assert!(sentence, "This is no reason that someone can read: {why}");
        }
    }

    #[test]
    fn no_record_has_a_secret() {
        let all = GROUPS.iter().flat_map(|group| group.actions);
        for argument in all.flat_map(|action| action.arguments) {
            let secret = argument.kind == Kind::Secret;
            assert_eq!(is_secret(argument.name), secret, "{}", argument.name);
        }
    }

    #[test]
    fn an_action_says_what_does_not_fit() {
        let problem = |name: &str, given: Value| {
            let Value::Object(given) = given else {
                panic!("{given} are no arguments");
            };
            let checked = find(name).unwrap().check(&given, &Plain);
            checked
                .err()
                .map(|problem| (problem.error, problem.message))
        };
        for (name, given) in [
            (
                "block add",
                json!({ "app": "Notion", "workspace": "North" }),
            ),
            (
                "block add",
                json!({ "app": "Notion", "personal": false, "part": null }),
            ),
            (
                "block arrange",
                json!({ "things": ["CRM"], "first": true, "last": false }),
            ),
            ("block arrange", json!({ "reset": true })),
        ] {
            assert_eq!(problem(name, given.clone()), None, "{given}");
        }
        for (name, given, message) in [
            (
                "account show",
                json!({ "workspace": "North" }),
                "There is no argument workspace.",
            ),
            ("block add", json!({}), "app is missing."),
            ("block add", json!({ "app": 7 }), "app has to be text."),
            (
                "block add",
                json!({ "app": "CRM", "colr": "red" }),
                "There is no argument colr.",
            ),
            (
                "block add",
                json!({ "app": "CRM", "address": "crm.example", "part": "acme" }),
                "address cannot be used with part.",
            ),
            (
                "block arrange",
                json!({ "things": ["CRM"], "first": true, "off": true }),
                "first cannot be used with off.",
            ),
            (
                "block arrange",
                json!({ "things": [], "first": true }),
                "things is missing.",
            ),
        ] {
            let expected = Some(("usage", message.to_owned()));
            assert_eq!(problem(name, given), expected);
        }
        // The descriptions of the tools do not say that there are no others.
        let given = Values::from_iter([("named".to_owned(), "North".into())]);
        let wrong = find("workspace rename").unwrap().check(&given, &Plain);
        assert_eq!(wrong.unwrap_err().next, "It takes name, workspace.");
        let part = json!({ "records": [{ "id": "Nora Lind", "change": { "status": "Lead" } }] });
        let (_, message) = problem("record edit", part).unwrap();
        assert!(
            message.ends_with("each with id, version, set, add, remove."),
            "{message}"
        );
        let (_, message) =
            problem("block edit", json!({ "block": "CRM", "colour": "gold" })).unwrap();
        assert!(
            message.starts_with("colour has to be one of blue, teal, "),
            "{message}"
        );
    }
}
