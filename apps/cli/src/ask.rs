//! What a command needs from the person who runs it: a secret, or the name of what they are about
//! to lose.
//!
//! Whoever reads JSON is a program and is never asked, so nothing waits for an answer that cannot
//! come. A program gives a secret on standard input and says so with `-`, and confirms with
//! `--confirm`.
use std::io::{self, IsTerminal, Read, Write};

use rustix::termios::{LocalModes, OptionalActions, Termios, tcgetattr, tcsetattr};
use serde_json::Value;

use crate::outcome::{Outcome, Problem};
use crate::output;
use crate::text::{Text, clean};
use crate::work::Work;

/// The value of an option that is read from standard input.
pub(crate) const INPUT: &str = "-";

/// Something that nobody can take back.
pub(crate) struct Risk<'a> {
    /// What happens, and to whom.
    pub(crate) happens: String,
    /// What to type, which is the name of what they lose.
    pub(crate) name: &'a str,
    /// Without `--confirm`, such as `workspace delete`.
    pub(crate) command: String,
}

impl Work<'_> {
    /// Whether `--confirm` has this name.
    pub(crate) fn confirms(&self, name: &str) -> bool {
        self.text("confirm").is_some_and(|typed| same(typed, name))
    }

    /// Say what happens and ask for the name. Fails unless someone types it.
    pub(crate) fn ask(&self, risk: &Risk<'_>) -> Result<(), Outcome> {
        let Risk {
            happens,
            name,
            command,
        } = risk;
        let command = self.here().confirmed(command, name);
        let stop = |message: &str, next: &str| {
            let message = format!("Nothing was changed, because {message}.");
            let problem = Problem::new("not_confirmed", message, next);
            Err(problem.with("next_command", command.into()).into())
        };
        let wrong = format!("that is not the name {name}");
        if self.text("confirm").is_some() {
            return stop(
                &wrong,
                &format!("{happens} To go ahead, confirm it by name."),
            );
        }
        if !self.someone_answers() {
            let next = format!("{happens} To go ahead, confirm it by name.");
            return stop("nobody confirmed it", &next);
        }
        output::ask(
            &Text::default()
                .line(happens)
                .waiting(&format!("Type {name} to go ahead.")),
        );
        let next = "Run it again and type the name, or confirm it in the command.";
        match answer() {
            Ok(Some(typed)) if same(&typed, name) => Ok(()),
            Ok(Some(typed)) if !typed.trim().is_empty() => stop(&wrong, next),
            _ => stop("nobody confirmed it", next),
        }
    }

    /// A secret for the option `name`, which is typed unseen or comes from standard input. `what`
    /// is what people call it, and `example` is a command that reads it from there.
    pub(crate) fn secret(&self, name: &str, what: &str, example: &str) -> Result<String, Problem> {
        let failed = |error, message: String, next: &str| {
            let example = self.here().command(example);
            Err(Problem::new(error, message, next).with("next_command", example.into()))
        };
        match self.text(name) {
            Some(INPUT) if !io::stdin().is_terminal() => {
                return input().map_err(|message| {
                    Problem::new("no_input", message, "Write it to standard input as text.")
                });
            }
            Some(INPUT) | None => {}
            Some(_) => {
                return failed(
                    "usage",
                    format!("The {what} does not belong in the command, which others can read."),
                    "Leave it out to be asked for it, or write it to standard input and add a dash.",
                );
            }
        }
        if !self.someone_answers() {
            return failed(
                "no_input",
                format!("The {what} is missing, and nobody can be asked for it here."),
                "Write it to standard input and add a dash.",
            );
        }
        output::ask(&Text::default().waiting(&format!(
            "Paste or type the {what}, then press Enter. It is not shown."
        )));
        let typed = Unseen::start().and_then(|_unseen| answer());
        let typed = typed
            .ok()
            .flatten()
            .filter(|typed| !typed.trim().is_empty());
        typed.ok_or_else(|| {
            Problem::new("no_input", format!("There was no {what}."), "Run it again.")
        })
    }

    fn someone_answers(&self) -> bool {
        !self.is_for_programs() && io::stdin().is_terminal() && io::stderr().is_terminal()
    }
}

/// All of standard input, without the end of its last line.
pub(crate) fn input() -> Result<String, &'static str> {
    let mut text = String::new();
    io::stdin()
        .read_to_string(&mut text)
        .map_err(|_| "Standard input is not text.")?;
    Ok(text.trim_end_matches(['\r', '\n']).to_owned())
}

/// The line that someone types, or none if they end the input.
fn answer() -> io::Result<Option<String>> {
    let mut out = io::stderr();
    write!(out, "  > ")?;
    out.flush()?;
    let mut line = String::new();
    if io::stdin().read_line(&mut line)? == 0 {
        writeln!(out)?;
        return Ok(None);
    }
    Ok(Some(line.trim_end_matches(['\r', '\n']).to_owned()))
}

/// While this is there, the terminal does not show what someone types.
struct Unseen(Termios);

impl Unseen {
    fn start() -> io::Result<Self> {
        let before = tcgetattr(io::stdin())?;
        let mut unseen = before.clone();
        unseen.local_modes.remove(LocalModes::ECHO);
        unseen.local_modes.insert(LocalModes::ECHONL);
        // What was typed before stays, above all the end of the input. Otherwise this waits on.
        tcsetattr(io::stdin(), OptionalActions::Now, &unseen)?;
        Ok(Self(before))
    }
}

impl Drop for Unseen {
    fn drop(&mut self) {
        let _ = tcsetattr(io::stdin(), OptionalActions::Now, &self.0);
    }
}

/// Spaces and capitals are no reason to type a name again, as in the app. An empty line never
/// confirms anything, also when a name shows nothing.
fn same(typed: &str, name: &str) -> bool {
    let plain = |text: &str| {
        let text = clean(text).to_lowercase();
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    !plain(typed).is_empty() && plain(typed) == plain(name)
}

/// A few names as a sentence has them.
pub(crate) fn names(all: &[&str]) -> String {
    const FEW: usize = 5;
    let (shown, more) = all.split_at(all.len().min(FEW));
    let mut shown: Vec<_> = shown.iter().map(ToString::to_string).collect();
    match more.len() {
        0 => {}
        1 => shown.push("one more".to_owned()),
        more => shown.push(format!("{more} more")),
    }
    match shown.split_last() {
        Some((last, [])) => last.clone(),
        Some((last, before)) => format!("{} and {last}", before.join(", ")),
        None => "nobody".to_owned(),
    }
}

/// The text of a field, or nothing.
pub(crate) fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_name_confirms() {
        for typed in ["North Sea", " north  SEA ", "North Sea\n"] {
            assert!(same(typed, "North Sea"), "{typed:?}");
        }
        for typed in ["", " ", "North", "NorthSea", "North Sea 2", "yes"] {
            assert!(!same(typed, "North Sea"), "{typed:?}");
        }
        // Someone types what they see of it.
        assert!(same("Sea", "\u{202e}Sea"));
        assert!(!same("", "\u{202e}"));
    }

    #[test]
    fn a_sentence_names_a_few_people() {
        assert_eq!(names(&[]), "nobody");
        assert_eq!(names(&["cam"]), "cam");
        assert_eq!(names(&["bea", "cam", "dev"]), "bea, cam and dev");
        let many = ["a", "b", "c", "d", "e", "f", "g"];
        assert_eq!(names(&many[..6]), "a, b, c, d, e and one more");
        assert_eq!(names(&many), "a, b, c, d, e and 2 more");
    }
}
