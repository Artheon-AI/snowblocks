//! Decides how an answer looks: text for a person in a terminal, and JSON for everything else.
//! Text is made from the JSON, so both always say the same.
use std::io::{self, IsTerminal, Write};
use std::process::ExitCode;

use clap::ArgMatches;
use serde_json::Value;

use crate::app::{Call, quoted};
use crate::outcome::PLACE;
use crate::program::Caller;
use crate::text::{Row, Text, escaped};
use crate::{browser, choice, instances, login, logout, status};

/// How to run another command in the same place as this one.
#[derive(Default)]
pub(crate) struct Here {
    name: &'static str,
    /// The option that chose the workspace.
    workspace: String,
    /// Those that chose the person and the instance.
    options: String,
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
        let mut options = String::new();
        let mut add = |option: &str, value: Option<&str>| {
            if let Some(value) = value {
                options = format!("{options} {option} {}", quoted(value));
            }
        };
        let typed = |name| typed.get_one::<String>(name).map(String::as_str);
        if let Some(option) = caller.option {
            add(&format!("--{option}"), Some(&caller.name));
        }
        add("--on", typed("on"));
        Self {
            name,
            workspace: typed("workspace").map_or_default(inside),
            options,
        }
    }

    /// Such as `block list`, with everything that has to be typed around it.
    pub(crate) fn command(&self, command: &str) -> String {
        // It is about all of them, and the one that was typed can be gone.
        let listed = command == "workspace list";
        let workspace = if listed { "" } else { &self.workspace };
        format!("{} {command}{workspace}{}", self.name, self.options)
    }

    /// The same in the workspace with this name, such as a new one.
    pub(crate) fn command_in(&self, workspace: &str, command: &str) -> String {
        let workspace = inside(workspace);
        format!("{} {command}{workspace}{}", self.name, self.options)
    }

    /// The same for someone who confirms it with this name.
    pub(crate) fn confirmed(&self, command: &str, name: &str) -> String {
        format!("{} --confirm {}", self.command(command), quoted(name))
    }
}

fn inside(workspace: &str) -> String {
    format!(" -w {}", quoted(workspace))
}

/// Whether to answer in JSON, if nobody asked for it.
pub(crate) fn is_for_programs() -> bool {
    !io::stdout().is_terminal()
}

/// Print the answer and end with this code.
pub fn print(output: &Value, code: u8, call: &Call) -> ExitCode {
    let done = code == 0;
    let entry = call.command.as_deref().and_then(crate::table::find);
    let text: Option<fn(&Value, &Here) -> Text> = match call.command.as_deref() {
        None if done => Some(status::near),
        Some(login::NAME) => Some(login::signed_in),
        Some(browser::NAME) => Some(browser::opened),
        Some(instances::USE) => Some(instances::chosen),
        Some(logout::NAME) => Some(logout::signed_out),
        Some(status::NAME) => Some(status::shown),
        _ => entry.map(|entry| entry.text),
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
    let look = said("next_command");
    let next = if unknown && look.is_some() {
        Some("Look first. If it was not done, run it again.")
    } else {
        said("next")
    };
    if let Some(next) = next {
        text = text.line(next);
    }
    if let Some(choices) = output["choices"].as_array() {
        text = text.rows(&listed(choices));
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
    }
}
