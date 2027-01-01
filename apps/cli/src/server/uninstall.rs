//! `server uninstall`: removes Snowblocks from this machine, and its data if somebody asks for that.
use clap::{Arg, ArgAction, ArgMatches, Command};
use serde_json::{Value, json};
use snowblocks_actions::Risk;
use snowblocks_setup::{Plan, System, uninstall};

use super::{ONLY_ADMINISTRATORS, one, said, words};
use crate::administrator::Administrator;
use crate::app::Call;
use crate::ask::{agrees, confirm};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::setup;
use crate::text::{Row, Text};

pub(super) fn command(name: &str) -> Command {
    one(
        name,
        "uninstall",
        "Removes Snowblocks from this machine and keeps its database and files.",
        "NAME setup uses the data again. The command NAME stays, because it also works \
         with a Snowblocks elsewhere. The answer says how to remove it too.\n\n\
         With --delete-data, a terminal asks for the address of this Snowblocks. \
         Elsewhere, confirm it:\n  \
         NAME server uninstall --delete-data --confirm crm.example.com",
    )
    .args([
        Arg::new("delete-data")
            .long("delete-data")
            .action(ArgAction::SetTrue)
            .help("Also delete every account, workspace, block and file. Nobody can undo that"),
        Arg::new("yes")
            .long("yes")
            .short('y')
            .action(ArgAction::SetTrue)
            .conflicts_with("delete-data")
            .help("Do it without asking"),
    ])
}

/// `uninstall`, also for the data of a server that is gone already.
pub(super) fn remove(
    system: &dyn System,
    plan: Option<&Plan>,
    typed: &ArgMatches,
    call: &Call,
    asks: bool,
) -> Result<Outcome, Problem> {
    let here = &call.here;
    let folder = system.layout().data.display().to_string();
    let deletes = typed.get_flag("delete-data");
    let command = if deletes {
        &["uninstall", "--delete-data"][..]
    } else {
        &["uninstall"]
    };
    let mut command = words(command);
    let administrator = Administrator::find(system);
    // As it was typed, so that whoever repeats it with sudo is asked the same.
    let mut repeated = command.clone();
    let confirmed = typed.get_one::<String>("confirm");
    if let Some(name) = confirmed {
        repeated.extend(["--confirm".to_owned(), name.clone()]);
    }
    if typed.get_flag("yes") {
        repeated.push("--yes".to_owned());
    }
    administrator.check(asks, ONLY_ADMINISTRATORS, &repeated)?;
    if deletes {
        // The address says which one it is, to whoever is on the wrong machine.
        let name = plan.map_or_else(
            || folder.clone(),
            |plan| {
                let address = plan.address();
                let name = address.split_once("://").map(|(_, name)| name.to_owned());
                name.unwrap_or(address)
            },
        );
        let happens = plan.map_or_else(
            || {
                format!(
                    "This deletes the data of an earlier Snowblocks in {folder}, with every \
                     account, workspace, block and file. Nobody can undo it."
                )
            },
            |plan| {
                format!(
                    "This removes the Snowblocks at {} from this machine and deletes its data, \
                     with every account, workspace, block and file. Nobody can undo it.",
                    plan.address()
                )
            },
        );
        let risk = Risk {
            happens: vec![happens],
            name: &name,
            command: &command.join(" "),
            what: &[],
        };
        let given = confirmed.map(String::as_str);
        confirm(&risk, given, asks, None, |command| here.elsewhere(command))?;
        command.extend(["--confirm".to_owned(), name]);
    } else {
        if !typed.get_flag("yes") {
            let mut intends = Text::default().line(&format!(
                "This stops Snowblocks and removes its programs, services and settings from this \
                 machine. Its database and files stay in {folder}, where snowblocks setup finds them again. To \
                 delete them too, use --delete-data."
            ));
            if matches!(administrator, Administrator::WithPassword) {
                intends = intends.and("Your password is needed once.");
            }
            agree(&intends, asks, here)?;
        }
        command.push("--yes".to_owned());
    }
    administrator.take_over(&command, call.json)?;
    let removes_it = crate::update::removes_it();
    // What this process stands in can be among what goes.
    let _ = std::env::set_current_dir("/");
    let left = match uninstall(system, deletes) {
        Ok(left) => left,
        Err(problem) if problem.begun => return Ok(Outcome::Wrong(problem.into())),
        Err(problem) => return Err(problem.into()),
    };
    let others: Vec<_> = left
        .others
        .iter()
        .map(|path| path.display().to_string())
        .collect();
    let mut answer = json!({
        "removed": true,
        "data": if left.data { "kept" } else { "none" },
        "folder": folder,
        "left": others,
        "left_route": left.route,
    });
    if let Some(command) = removes_it {
        answer["next"] = format!(
            "The command snowblocks is still here, because it also works with a Snowblocks \
             elsewhere. If you are signed in at another one, end that first with snowblocks \
             logout ADDRESS. To remove the command too, run {command}"
        )
        .into();
    }
    Ok(Outcome::Done(answer))
}

fn agree(intends: &Text, asks: bool, here: &Here) -> Result<(), Problem> {
    if asks {
        output::ask(intends);
        return match agrees("Continue?") {
            Some(true) => Ok(()),
            _ => Err(setup::stopped()),
        };
    }
    let next = format!("{} To go ahead, add --yes.", intends.words());
    let command = here.elsewhere("server uninstall --yes");
    Err(Problem::new(
        "not_confirmed",
        "Nothing was changed, because nobody confirmed it.",
        next,
    )
    .with("next_command", command.into()))
}

pub(super) fn removed(answer: &Value, here: &Here) -> Text {
    let kept = answer["data"] == "kept";
    let mut text = Text::done(if kept {
        "Snowblocks is removed from this machine."
    } else {
        "Snowblocks and its data are removed from this machine."
    });
    let left = answer["left"].as_array().into_iter().flatten();
    let left: Vec<_> = left
        .filter_map(Value::as_str)
        .map(|one| Row::new(one, ""))
        .collect();
    if !left.is_empty() {
        text = text
            .line("These are not from Snowblocks, so they are still here:")
            .rows(&left);
    }
    if let Some(command) = answer["left_route"].as_str() {
        text = text
            .line("Tailscale did not answer, so it still leads here. Once it runs, this ends that:")
            .command(command);
    }
    if kept {
        let folder = said(answer, "folder");
        text = text
            .line(&format!("Its data is in {folder}. This uses it again:"))
            .command(&here.elsewhere(setup::NAME));
    }
    match answer["next"].as_str() {
        Some(next) => text.line(next),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(command: &str, answer: &Value) -> String {
        let text = crate::server::text(command).expect("a text");
        text(answer, &Here::named("snowblocks")).render(false)
    }

    #[test]
    fn it_says_what_is_left_after_removing() {
        let folder = "/var/lib/snowblocks";
        let kept = json!({ "removed": true, "data": "kept", "folder": folder, "left": [] });
        assert_eq!(
            shown("server uninstall", &kept),
            "
  ✓ Snowblocks is removed from this machine.

  Its data is in /var/lib/snowblocks. This uses it again:

  snowblocks setup

"
        );
        let left = ["/opt/snowblocks/notes"];
        let all = json!({ "removed": true, "data": "none", "folder": folder, "left": left });
        assert_eq!(
            shown("server uninstall", &all),
            "
  ✓ Snowblocks and its data are removed from this machine.

  These are not from Snowblocks, so they are still here:

  /opt/snowblocks/notes

"
        );
    }
}
