//! Decides how an answer looks: text for a person in a terminal, and JSON for everything else.
//! Text is made from the JSON, so both always say the same.
use std::io::{self, IsTerminal, Write};
use std::process::ExitCode;

use clap::ArgMatches;
use serde_json::Value;
use snowblocks_actions::work::LOOK_FIRST;

use crate::app::{Call, quoted};
use crate::outcome::PLACE;
use crate::program::Caller;
use crate::text::{Row, Text, clean, escaped};
use crate::{browser, choice, instances, login, logout, record, server, setup, status, update};

/// How to run another command in the same place as this one, also in another shell or folder.
#[derive(Clone, Default)]
pub(crate) struct Here {
    name: &'static str,
    /// The option that chose the person.
    person: String,
    /// What someone typed for the workspace. It stays, because an ID is not mistaken for another.
    typed: Option<String>,
    /// Where the command acts and why, as an answer shows it.
    place: Value,
}

impl Here {
    /// As long as nobody knows who acts.
    pub(crate) fn named(name: &'static str) -> Self {
        Self {
            name,
            ..Self::default()
        }
    }

    pub(crate) fn new(name: &'static str, caller: &Caller, typed: &ArgMatches) -> Self {
        Self {
            typed: typed.get_one::<String>("workspace").cloned(),
            ..Self::named(name).by(caller)
        }
    }

    /// The same for this person.
    pub(crate) fn by(self, caller: &Caller) -> Self {
        let person = caller.option.map(|option| said(option, &caller.name));
        Self {
            person: person.unwrap_or_default(),
            ..self
        }
    }

    /// The same once it is known where the command acts.
    pub(crate) fn at(&self, place: Value) -> Self {
        Self {
            place,
            ..self.clone()
        }
    }

    /// Such as `block list`, with everything that has to be typed around it. A default is left
    /// out, because it counts everywhere.
    pub(crate) fn command(&self, command: &str) -> String {
        self.whole(command, self.workspace(false), false)
    }

    /// The same for something that must not go anywhere else, whatever is chosen by then and
    /// whatever has the name of the workspace.
    pub(crate) fn exactly(&self, command: &str) -> String {
        self.whole(command, self.workspace(true), true)
    }

    /// The same for a command that names another instance itself, such as `login`.
    pub(crate) fn elsewhere(&self, command: &str) -> String {
        format!("{} {command}", self.name)
    }

    /// The same in the workspace with this name, such as a new one.
    pub(crate) fn command_in(&self, workspace: &str, command: &str) -> String {
        self.whole(command, Some(workspace), false)
    }

    /// The instance as an answer shows it, or null as long as none is chosen.
    pub(crate) fn instance(&self) -> &Value {
        &self.place["instance"]
    }

    /// Where the command acts, as a sentence.
    pub(crate) fn sentence(&self) -> Option<String> {
        sentence(&self.place)
    }

    fn workspace(&self, exactly: bool) -> Option<&str> {
        let place = &self.place["workspace"];
        if exactly {
            return place["workspace_id"].as_str();
        }
        let name = place["name"].as_str()?;
        let chosen = self.typed.as_deref().unwrap_or(name);
        choice::is_only_here(place).then_some(chosen)
    }

    fn whole(&self, command: &str, workspace: Option<&str>, exactly: bool) -> String {
        // It is about all of them, and the one that was chosen can be gone.
        let workspace = workspace.filter(|_| command != "workspace list");
        let workspace = workspace.map(|name| format!(" -w {}", quoted(name)));
        let place = &self.place["instance"];
        let instance = place["address"].as_str();
        let instance = instance.filter(|_| exactly || choice::is_only_here(place));
        let instance = instance.map(|address| said("on", address));
        format!(
            "{} {command}{}{}{}",
            self.name,
            workspace.unwrap_or_default(),
            self.person,
            instance.unwrap_or_default()
        )
    }
}

fn said(option: &str, value: &str) -> String {
    format!(" --{option} {}", quoted(value))
}

/// Whether to answer in JSON, if nobody asked for it.
pub(crate) fn is_for_programs() -> bool {
    !io::stdout().is_terminal()
}

/// Print the answer and end with this code.
pub fn print(output: &Value, code: u8, call: &Call) -> ExitCode {
    let done = code == 0;
    let entry = call.command.as_deref().and_then(crate::terminal::find);
    let text: Option<fn(&Value, &Here) -> Text> = match call.command.as_deref() {
        None if done => Some(status::near),
        Some(login::NAME) => Some(login::signed_in),
        Some(browser::NAME) => Some(browser::opened),
        Some(instances::USE) => Some(instances::chosen),
        Some(logout::NAME) => Some(logout::signed_out),
        Some(setup::NAME) => Some(setup::is_set_up),
        Some(status::NAME) => Some(status::shown),
        Some(update::NAME) => Some(update::text),
        Some(name) => server::text(name).or_else(|| entry.map(|entry| entry.text)),
        None => None,
    };
    let written = if call.json || (done && text.is_none()) {
        let json = if call.lines {
            output.to_string()
        } else {
            format!("{output:#}")
        };
        writeln!(io::stdout(), "{}", escaped(&json))
    } else if let Some(text) = text.filter(|_| done) {
        let text = placed(text(output, &call.here), call, output);
        write!(io::stdout(), "{}", text.render(colour(&io::stdout())))
    } else {
        let text = placed(failure(output, entry.is_some()), call, output);
        write!(io::stderr(), "{}", text.render(colour(&io::stderr())))
    };
    match written {
        Ok(()) => ExitCode::from(code),
        // Whoever reads this got no answer.
        Err(_) => ExitCode::from(2),
    }
}

/// It was asked for, so it is an answer, and `| less` or a program can read it.
pub(crate) fn help(text: &str) {
    // Whoever closes it early has read enough.
    let _ = write!(io::stdout(), "{text}");
}

/// Say where it acted, unless that is what the command is about.
fn placed(text: Text, call: &Call, output: &Value) -> Text {
    let about_it = [None, Some(status::NAME)].contains(&call.command.as_deref());
    match sentence(&output[PLACE]) {
        Some(sentence) if !about_it || output["error"].is_string() => text.place(&sentence),
        _ => text,
    }
}

fn sentence(place: &Value) -> Option<String> {
    let said = choice::said(place)?;
    let word = if place["workspace"].is_object() {
        "In"
    } else {
        "At"
    };
    Some(format!("{word} {said}."))
}

/// The answer of an operation by its name stays as the instance gave it. So this is a note, for
/// when something chose the place that is not in the command.
pub(crate) fn note_place(place: &Value) {
    if choice::is_chosen_elsewhere(place)
        && let Some(sentence) = sentence(place)
    {
        note_text(&Text::default().line(&sentence));
    }
}

/// Print one of several things as it comes.
pub(crate) fn event(value: &Value, text: fn(&Value) -> Text, call: &Call) -> io::Result<()> {
    let mut out = io::stdout();
    if call.json {
        writeln!(out, "{}", escaped(&value.to_string()))
    } else {
        write!(out, "{}", text(value).render_event(colour(&out)))
    }
}

/// Ask a person for something, also when a program reads the answer.
pub(crate) fn ask(text: &Text) {
    let mut out = io::stderr();
    let _ = write!(out, "{}", text.render(colour(&out)));
}

/// Say what goes on, until `said` replaces it. Nothing where a line cannot be replaced.
pub(crate) fn going_on(what: &str) {
    let mut out = io::stderr();
    if can_move(&out) {
        let _ = write!(out, "  … {what}");
        let _ = out.flush();
    }
}

/// Remove what `going_on` said.
pub(crate) fn went_on() {
    let mut out = io::stderr();
    if can_move(&out) {
        let _ = write!(out, "\r\u{1b}[K");
        let _ = out.flush();
    }
}

/// Whether the place where the next text goes can be chosen in this terminal.
pub(crate) fn can_move(to: &impl IsTerminal) -> bool {
    to.is_terminal() && std::env::var_os("TERM").is_some_and(|term| term != "dumb")
}

/// One line of a log as it comes.
pub(crate) fn log_line(line: &str, call: &Call) -> io::Result<()> {
    if call.json {
        let line = serde_json::json!({ "line": line }).to_string();
        writeln!(io::stdout(), "{}", escaped(&line))
    } else {
        writeln!(io::stdout(), "{}", clean(line))
    }
}

pub(crate) fn note_text(text: &Text) {
    let mut out = io::stderr();
    let _ = write!(out, "{}", text.render_event(colour(&out)));
}

/// See <https://no-color.org>.
fn colour(to: &impl IsTerminal) -> bool {
    let set = |name| std::env::var_os(name).is_some_and(|value| !value.is_empty());
    let dumb = std::env::var_os("TERM").is_none_or(|term| term == "dumb");
    to.is_terminal() && !set("NO_COLOR") && !dumb
}

fn failure(output: &Value, by_name: bool) -> Text {
    let said = |field: &str| output[field].as_str();
    let message = said("message").unwrap_or_default();
    let unknown = output["outcome"] == "unknown";
    let mut text = if unknown {
        Text::unsure(message)
    } else {
        Text::failed(message)
    };
    // What is right and what is wrong, before what to do about it.
    if let Some(services) = output["services"].as_array() {
        text = text.rows(&server::rows(services));
    }
    let look = said("next_command");
    let next = said("next").unwrap_or_default();
    // The command to look with stands right below.
    let after = next
        .strip_prefix(LOOK_FIRST)
        .and_then(|next| next.split_once(". "));
    let next = match after {
        // What the command printed in `repeat` does is for programs.
        Some(_) if said("repeat").is_some() => "Look first. If it was not done, run it again.",
        Some((_, after)) => &format!("{LOOK_FIRST}. {after}"),
        None => next,
    };
    if !next.is_empty() {
        text = text.line(next);
    }
    if let Some(choices) = output["choices"].as_array() {
        text = text.rows(&listed(choices));
    }
    if let Some(problems) = output["problems"].as_array() {
        text = text.rows(&record::problems(problems, output));
    }
    match look.or(said("repeat").filter(|_| !by_name)) {
        Some(command) => text.command(command),
        None => text,
    }
}

/// By name, or by ID where the same name is there twice.
pub(crate) fn listed(choices: &[Value]) -> Vec<Row> {
    let twice = |name: &Value| choices.iter().filter(|one| one["name"] == *name).count() > 1;
    let row = |choice: &Value| {
        let text = |field: &str| choice[field].as_str().unwrap_or_default();
        let name = if twice(&choice["name"]) { "id" } else { "name" };
        let about = text("about");
        if about.contains("://") {
            Row::address(text(name), about)
        } else {
            Row::new(text(name), about)
        }
    };
    choices.iter().map(row).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// A default can change before someone runs what was suggested. That matters where something
    /// is lost or looked for.
    #[test]
    fn a_command_names_the_place_that_could_be_another_one_later() {
        let here = |because| Here {
            name: "snowblocks",
            place: json!({
                "instance": { "address": "https://blocks.example.com", "because": because },
                "workspace": { "workspace_id": "a1", "name": "North Sea", "because": because },
            }),
            typed: Some("North Sea".to_owned()),
            ..Here::default()
        };
        assert_eq!(
            here("default").command("block list"),
            "snowblocks block list"
        );
        assert_eq!(
            here("folder").command("block list"),
            "snowblocks block list -w 'North Sea' --on https://blocks.example.com"
        );
        // Another workspace can have the name by then.
        assert_eq!(
            here("default").exactly("block list"),
            "snowblocks block list -w a1 --on https://blocks.example.com"
        );
        // It is about all of them.
        let list = "snowblocks workspace list --on https://blocks.example.com";
        assert_eq!(here("folder").command("workspace list"), list);
    }

    #[test]
    fn a_failure_says_what_happened_and_what_to_do() {
        let refused = json!({
            "outcome": "refused", "error": "forbidden",
            "message": "Only the Owner and Admins of a workspace can change its blocks.",
            "next": "You are a Viewer in North. Ask someone who may.",
        });
        assert_eq!(
            failure(&refused, true).render(false),
            "
  ✗ Only the Owner and Admins of a workspace can change its blocks.

  You are a Viewer in North. Ask someone who may.

"
        );
        let twice = json!({
            "outcome": "not_run", "error": "ambiguous_name",
            "message": "More than one block is called CRM.",
            "next": "Give the ID of the right one instead of the name.",
            "choices": [
                { "id": "a1", "name": "CRM", "about": "https://one.example/" },
                { "id": "b2", "name": "CRM", "about": "https://two.example/" },
            ],
        });
        assert_eq!(
            failure(&twice, true).render(false),
            "
  ✗ More than one block is called CRM.

  Give the ID of the right one instead of the name.

  a1  https://one.example/
  b2  https://two.example/

"
        );
    }

    /// Without colour too, it looks like neither of the others.
    #[test]
    fn a_lost_answer_is_no_refusal() {
        let mut lost = json!({
            "outcome": "unknown", "error": "no_answer",
            "message": "Nobody knows whether this was done. The answer never came.",
            "next": "Look first with next_command. Run the command in repeat.",
            "next_command": "snowblocks block list -w North",
            "repeat": "snowblocks api addBlock --operation-id=1",
        });
        assert_eq!(
            failure(&lost, true).render(false),
            "
  ? Nobody knows whether this was done. The answer never came.

  Look first. If it was not done, run it again.

  snowblocks block list -w North

"
        );
        // An operation by its name has nothing to look with, but can be repeated.
        lost.as_object_mut().unwrap().remove("next_command");
        let text = failure(&lost, false).render(false);
        assert!(
            text.ends_with("  snowblocks api addBlock --operation-id=1\n\n"),
            "{text}"
        );
        // The same again would need a secret that nobody has seen.
        let link = json!({
            "outcome": "unknown", "message": "The answer never came.",
            "next": "Look first with next_command. If there is a new one, renew it.",
            "next_command": "snowblocks invite list -w North",
        });
        let text = failure(&link, true).render(false);
        assert!(
            text.contains("  Look first. If there is a new one, renew it.\n"),
            "{text}"
        );
    }
}
