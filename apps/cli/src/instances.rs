//! The group `instance`: which of the instances that someone signed in to commands are for.
use clap::{Arg, ArgMatches, Command};
use serde_json::{Value, json};

use crate::app::NOT_SIGNED_IN;
use crate::choice::{self, Because, Choice, NO_ADDRESS, UNCLEAR_INSTANCE, said};
use crate::instance::address;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::Program;
use crate::text::Text;

pub(crate) const NAME: &str = "instance";
/// Its one command, by its whole name.
pub(crate) const USE: &str = "instance use";

pub(crate) fn command(program: &str) -> Command {
    Command::new(NAME)
        .about("Chooses the instance that commands are for.")
        .after_help(format!(
            "{program} status lists those you are signed in to.\n\
             {program} {NAME} COMMAND --help shows what one takes."
        ))
        .subcommand_required(true)
        .disable_help_subcommand(true)
        .subcommand(
            Command::new("use")
                .about("Makes an instance your default, for every command that names none.")
                .after_help(
                    "What comes first is --on, then SNOWBLOCKS_ON, then a .snowblocks.json in this \
                     folder or one around it. The default stays when you sign out, so that \
                     commands never turn to another instance by themselves.",
                )
                .arg(
                    Arg::new("address")
                        .value_name("ADDRESS")
                        .required(true)
                        .conflicts_with("on")
                        .help("The address of an instance that you are signed in to"),
                ),
        )
}

/// It sends nothing.
pub(crate) fn run(program: &dyn Program, typed: &ArgMatches) -> Result<Outcome, Problem> {
    let name = program.words().name;
    if program.own_address()?.is_some() {
        return Err(Problem::new(
            "usage",
            format!("{name} always uses the instance of its checkout, so it has no default."),
            "Name another one with --on.",
        ));
    }
    let typed = typed.get_one::<String>("address");
    let address = address(typed.map_or("", String::as_str))?.origin;
    // Where something stops every command, it stops this one before anything is saved.
    match choice::instance(program, None) {
        Err(problem) if ![UNCLEAR_INSTANCE, NO_ADDRESS].contains(&problem.error) => {
            return Err(problem);
        }
        _ => {}
    }
    if !program.store()?.use_instance(&address)? {
        let known = choice::saved(program)?;
        return Err(Problem::new(
            NOT_SIGNED_IN,
            format!("You are not signed in at {address}, so nothing was changed."),
            format!("Sign in with {name} login {address}, or choose one where you are."),
        )
        .with("choices", known.choices()));
    }
    // Something else can come first here.
    let now = choice::instance(program, None)?;
    Ok(Outcome::Done(json!({
        "address": address,
        "now": Choice::instance(&now.what, &now.because),
    })))
}

pub(crate) fn chosen(answer: &Value, here: &Here) -> Text {
    let address = answer["address"].as_str().unwrap_or_default();
    let text = Text::done("Your default instance is this one now").address(address);
    instead(text, &json!({ "instance": answer["now"] }), &answer["now"])
        .next(&here.command("status"))
}

/// Say so if commands in this place use something else than the default that was just chosen.
pub(crate) fn instead(text: Text, place: &Value, now: &Value) -> Text {
    match said(place) {
        Some(place) if now["because"] != Because::DEFAULT => {
            let whose = if now["because"] == Because::ENVIRONMENT {
                "terminal"
            } else {
                "folder"
            };
            text.line(&format!("In this {whose} commands still use {place}."))
        }
        _ => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_names_what_really_comes_before_the_default() {
        let text = |now: Value| {
            let place = json!({ "instance": now });
            instead(Text::default(), &place, &now).render(false)
        };
        let address = "https://blocks.example.com";
        let folder = json!({ "address": address, "because": "folder", "file": "/work/a.json" });
        assert!(text(folder).contains("In this folder commands still use"));
        let set = text(json!({
            "address": address, "because": "environment", "variable": "SNOWBLOCKS_ON",
        }));
        assert!(!set.contains("folder"), "{set}");
        assert!(set.contains("In this terminal commands still use"), "{set}");
    }
}
