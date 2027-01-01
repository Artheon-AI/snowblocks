//! What a command needs from the person who runs it: a secret, or the name of what they are about
//! to lose.
//!
//! Whoever reads JSON is a program and is never asked, so nothing waits for an answer that cannot
//! come. A program gives a secret on standard input and says so with `-`, and confirms with
//! `--confirm`.
use std::io::{self, IsTerminal, Read, Write};
use std::sync::{Arc, Mutex};

use rustix::termios::{
    LocalModes, OptionalActions, SpecialCodeIndex, Termios, tcgetattr, tcsetattr,
};
use serde_json::Value;
use signal_hook::consts::{SIGCONT, SIGINT, SIGQUIT, SIGTERM};
use signal_hook::iterator::Signals;
use signal_hook::low_level::emulate_default_handler;
use snowblocks_actions::Risk;

use crate::app::{lock, quoted};
use crate::client::Person;
use crate::outcome::{Outcome, Problem};
use crate::output;
use crate::text::{Text, clean};

/// The value of an option that is read from standard input.
pub(crate) const INPUT: &str = "-";

/// A secret that a command needs. It is never typed as an argument, which takes only a dash.
pub(crate) struct Wanted<'a> {
    /// What people call it, such as `invitation link`.
    pub(crate) what: &'a str,
    /// What a program does to give it.
    pub(crate) how: &'a str,
    /// A command that reads it from standard input.
    pub(crate) example: String,
}

impl Wanted<'_> {
    pub(crate) const HOW: &str = "Write it to standard input and add a dash.";
}

pub(crate) enum Given {
    /// All of standard input, which may be empty.
    Input(String),
    /// Someone is there and can be asked.
    Typed(Unseen),
}

/// Go on only with whoever typed the name, now or in the command. `place` says where it happens, and
/// `whole` makes a command that can be run from what is typed after its name.
pub(crate) fn confirm(
    risk: &Risk<'_>,
    given: Option<&str>,
    asks: bool,
    place: Option<String>,
    whole: impl Fn(&str) -> String,
) -> Result<(), Problem> {
    let Risk {
        happens,
        name,
        command,
        what,
    } = risk;
    let mut words = vec![(*command).to_owned()];
    words.extend(what.iter().map(|one| quoted(one)));
    words.extend(["--confirm".to_owned(), quoted(name)]);
    let command = whole(&words.join(" "));
    let stop = |message: &str, next: &str| {
        let message = format!("Nothing was changed, because {message}.");
        let problem = Problem::new("not_confirmed", message, next);
        Err(problem.with("next_command", command.into()))
    };
    let gap = if happens.len() > 1 { '\n' } else { ' ' };
    let next = format!(
        "{}{gap}To go ahead, confirm it by name.",
        happens.join("\n")
    );
    let wrong = format!("that is not the name {name}");
    if let Some(given) = given {
        if same(given, name) {
            return Ok(());
        }
        return stop(&wrong, &next);
    }
    if !asks {
        return stop("nobody confirmed it", &next);
    }
    let mut question = happens
        .iter()
        .fold(Text::default(), |text, line| text.and(line));
    // The same name can be at another instance too.
    if let Some(place) = place {
        question = question.line(&place);
    }
    output::ask(&question.waiting(&format!("Type {name} to go ahead.")));
    let next = "Run it again and type the name, or confirm it in the command.";
    match answer() {
        Ok(Some(typed)) if same(&typed, name) => Ok(()),
        Ok(Some(typed)) if !typed.trim().is_empty() => stop(&wrong, next),
        _ => stop("nobody confirmed it", next),
    }
}

impl Person<'_> {
    /// Whether `--confirm` has this name.
    pub(crate) fn has_confirmed(&self, name: &str) -> bool {
        let confirms = self.confirm.is_some_and(|typed| same(typed, name));
        if confirms {
            self.app().confirmed(name);
        }
        confirms
    }

    /// Say what happens and ask for the name. Fails unless someone types it.
    pub(crate) fn ask_for_name(&self, risk: &Risk<'_>) -> Result<(), Outcome> {
        let here = self.here();
        let place = here.sentence();
        let asks = self.someone_answers();
        confirm(risk, self.confirm, asks, place, |command| {
            here.exactly(command)
        })?;
        self.app().confirmed(risk.name);
        Ok(())
    }

    /// Something that is no secret and that a command lacks. None if nobody can be asked.
    pub(crate) fn answer(&self, question: &Text) -> Option<String> {
        if !self.someone_answers() {
            return None;
        }
        output::ask(question);
        answer().ok().flatten()
    }

    fn someone_answers(&self) -> bool {
        someone_answers(self.for_programs)
    }
}

impl Person<'_> {
    /// A secret, which is typed unseen or comes from standard input.
    pub(crate) fn read_secret(
        &self,
        wanted: &Wanted<'_>,
        typed: Option<&str>,
    ) -> Result<String, Problem> {
        match self.read_input(wanted, typed)? {
            Given::Input(text) if text.trim().is_empty() => Err(nothing(wanted.what)),
            Given::Input(text) => Ok(text),
            Given::Typed(unseen) => unseen.ask(wanted.what, ""),
        }
    }

    /// Where a secret comes from, for a command that needs more than one.
    pub(crate) fn read_input(
        &self,
        wanted: &Wanted<'_>,
        typed: Option<&str>,
    ) -> Result<Given, Problem> {
        let Wanted { what, how, .. } = wanted;
        let failed = |error, message: String, next: &str| {
            let example = self.here().command(&wanted.example);
            Err(Problem::new(error, message, next).with("next_command", example.into()))
        };
        match typed {
            Some(INPUT) if !io::stdin().is_terminal() => {
                return input().map(Given::Input).map_err(|message| {
                    Problem::new("no_input", message, "Write it to standard input as text.")
                });
            }
            Some(INPUT) | None => {}
            Some(_) => {
                return failed(
                    "usage",
                    format!("The {what} does not belong in the command, which others can read."),
                    &format!("Leave it out to be asked for it. Or else: {how}"),
                );
            }
        }
        if !self.someone_answers() {
            return failed(
                "no_input",
                format!("The {what} is missing, and nobody can be asked for it here."),
                how,
            );
        }
        Unseen::start().map(Given::Typed).map_err(|error| {
            let message = format!("This terminal cannot hide what you type: {error}.");
            Problem::new("no_input", message, *how)
        })
    }
}

/// Whether there is a person to ask.
pub(crate) fn someone_answers(for_programs: bool) -> bool {
    !for_programs && io::stdin().is_terminal() && io::stderr().is_terminal()
}

/// Yes, or no. None if they end the input.
pub(crate) fn agrees(question: &str) -> Option<bool> {
    let mut out = io::stderr();
    loop {
        write!(out, "  {question} [Y/n] ").ok()?;
        out.flush().ok()?;
        let mut line = String::new();
        if io::stdin().read_line(&mut line).ok()? == 0 {
            let _ = writeln!(out);
            return None;
        }
        match line.trim().to_lowercase().as_str() {
            "" | "y" | "yes" => return Some(true),
            "n" | "no" => return Some(false),
            _ => {}
        }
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

fn prompt() -> io::Result<()> {
    let mut out = io::stderr();
    write!(out, "  > ")?;
    out.flush()
}

/// The line that someone types, or none if they end the input.
pub(crate) fn answer() -> io::Result<Option<String>> {
    prompt()?;
    let mut line = String::new();
    if io::stdin().read_line(&mut line)? == 0 {
        writeln!(io::stderr())?;
        return Ok(None);
    }
    Ok(Some(line.trim_end_matches(['\r', '\n']).to_owned()))
}

/// While this is there, the terminal does not show what someone types.
pub(crate) struct Unseen(Arc<Mutex<Hidden>>);

struct Hidden {
    before: Termios,
    now: bool,
    /// Each key counts by itself, without Enter.
    keys: bool,
}

impl Hidden {
    fn hide(&self) -> io::Result<()> {
        let mut unseen = self.before.clone();
        unseen.local_modes.remove(LocalModes::ECHO);
        if self.keys {
            unseen.local_modes.remove(LocalModes::ICANON);
            unseen.special_codes[SpecialCodeIndex::VMIN] = 1;
            unseen.special_codes[SpecialCodeIndex::VTIME] = 0;
        } else {
            unseen.local_modes.insert(LocalModes::ECHONL);
        }
        // What was typed before stays, above all the end of the input. Otherwise this waits on.
        Ok(tcsetattr(io::stdin(), OptionalActions::Now, &unseen)?)
    }

    fn show(&self, what_was_typed: OptionalActions) {
        let _ = tcsetattr(io::stdin(), what_was_typed, &self.before);
    }
}

impl Unseen {
    pub(crate) fn start() -> io::Result<Self> {
        Self::with(false)
    }

    /// While this is there, a program reads each key as it is pressed.
    pub(crate) fn keys() -> io::Result<Self> {
        Self::with(true)
    }

    fn with(keys: bool) -> io::Result<Self> {
        let hidden = Hidden {
            before: tcgetattr(io::stdin())?,
            now: true,
            keys,
        };
        let shared = Arc::new(Mutex::new(hidden));
        watch(Arc::clone(&shared))?;
        lock(&shared).hide()?;
        Ok(Self(shared))
    }

    /// Ask for one secret. `what` is what people call it, and `more` says which one is meant.
    #[expect(clippy::unused_self, reason = "only what is hidden may be asked for")]
    pub(crate) fn ask(&self, what: &str, more: &str) -> Result<String, Problem> {
        output::ask(&Text::default().waiting(&format!(
            "Paste or type the {what}{more}, then press Enter. It is not shown."
        )));
        let typed = answer().ok().flatten();
        let typed = typed.filter(|typed| !typed.trim().is_empty());
        typed.ok_or_else(|| nothing(what))
    }
}

impl Drop for Unseen {
    fn drop(&mut self) {
        let mut hidden = lock(&self.0);
        hidden.now = false;
        hidden.show(OptionalActions::Now);
    }
}

fn nothing(what: &str) -> Problem {
    Problem::new("no_input", format!("There was no {what}."), "Run it again.")
}

/// Keep the terminal right when a signal comes while someone types unseen.
///
/// Ctrl-C ends this program before `Unseen` is dropped. A shell mostly repairs its terminal then,
/// but not bash when another program, such as `just`, stands in between. So this shows again what
/// is typed, forgets the half of a secret that nobody read, and only then lets the signal end it.
///
/// Ctrl-Z puts it aside, and every shell shows what is typed when it comes back. So this hides it
/// again and says so.
///
/// It stays until the program ends, because a signal that nobody handles any more would be lost.
fn watch(hidden: Arc<Mutex<Hidden>>) -> io::Result<()> {
    let mut signals = Signals::new([SIGINT, SIGQUIT, SIGTERM, SIGCONT])?;
    std::thread::spawn(move || {
        for signal in signals.forever() {
            let hidden = lock(&hidden);
            if signal != SIGCONT {
                hidden.show(OptionalActions::Flush);
                let _ = emulate_default_handler(signal);
            } else if hidden.now && hidden.hide().is_ok() && !hidden.keys {
                output::ask(&Text::default().waiting("Go on typing. It is still not shown."));
                let _ = prompt();
            }
        }
    });
    Ok(())
}

/// Letter by letter, because someone can have both `North` and `north`. An empty line never confirms
/// anything, also when a name shows nothing.
pub(crate) fn same(typed: &str, name: &str) -> bool {
    let plain = |text: &str| clean(text).trim().to_owned();
    !plain(typed).is_empty() && plain(typed) == plain(name)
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
        for typed in ["North Sea", " North Sea ", "North Sea\n"] {
            assert!(same(typed, "North Sea"), "{typed:?}");
        }
        // The last two can be other workspaces of the same person.
        for typed in [
            "",
            " ",
            "North",
            "NorthSea",
            "yes",
            "north sea",
            "North  Sea",
        ] {
            assert!(!same(typed, "North Sea"), "{typed:?}");
        }
        // Someone types what they see of it.
        assert!(same("Sea", "\u{202e}Sea"));
        assert!(!same("", "\u{202e}"));
    }

    #[test]
    fn the_suggested_command_names_each_of_several() {
        let risk = Risk {
            happens: vec!["This erases 2 records for good.".into()],
            name: "2 records",
            command: "record erase",
            what: &["one-id", "a name"],
        };
        let asked = confirm(&risk, None, false, None, str::to_owned).unwrap_err();
        let shown = Outcome::from(asked).output(None);
        assert_eq!(
            shown["next_command"],
            "record erase one-id 'a name' --confirm '2 records'"
        );
    }
}
