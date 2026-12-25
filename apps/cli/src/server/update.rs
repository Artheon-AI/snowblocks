//! `server update`, and what the service that does the work runs. Whoever asks only watches it, so
//! an update goes on when they close their terminal.
use clap::Command;
use serde_json::{Value, json};
use snowblocks_setup::{
    KEPT_FOR, Plan, SWITCH, Stage, System, UPDATER, Update, WORK, switch, update, work,
};

use super::{Server, one, said};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::text::{Text, counted};

pub(super) fn command(name: &str) -> Command {
    one(
        name,
        "update",
        "Brings Snowblocks to the newest version. If that fails, the old one comes back.",
        "It first downloads and checks the new version, while everybody goes on working. Then \
         nobody can use Snowblocks for a moment, mostly less than a minute, while it copies the \
         database and starts the new version. PostgreSQL and the web server come with it. One \
         that was stopped runs afterwards.\n\n\
         If something fails, the old version runs again with all its data. The copy stays on this \
         machine for 14 days.\n\n\
         It goes on if you close this terminal. Run it again to see how far it is.",
    )
}

/// For the service and for programs of other versions, so it is in no help.
pub(super) fn updater() -> Command {
    let one = |name| Command::new(name).about("Only for the service that updates Snowblocks.");
    let all = one(UPDATER).hide(true).subcommand_required(true);
    all.subcommands([WORK, SWITCH].map(one))
}

/// What only programs run.
pub(super) async fn serve(
    system: &dyn System,
    plan: &Plan,
    what: &str,
) -> Result<Outcome, Problem> {
    if system.needs_administrator() && !rustix::process::geteuid().is_root() {
        return Err(Problem::new(
            "needs_administrator",
            "Only the service that updates Snowblocks does this.",
            "Run snowblocks server update.",
        ));
    }
    if what == SWITCH {
        return Ok(match switch(system, plan).await {
            Ok(()) => Outcome::Done(json!({ "done": true })),
            Err(problem) => Outcome::Wrong(problem.into()),
        });
    }
    let mut said = |update: &Update| {
        let doing = match update.to.as_ref().filter(|_| update.is_unfinished()) {
            Some(to) => format!("{} (from {} to {to})", doing(update), update.from),
            None => doing(update),
        };
        output::note_text(&Text::default().line(&doing));
        if let Some(problem) = &update.problem {
            output::note_text(&Text::failed(&problem.message));
        }
    };
    match work(system, plan, &mut said).await {
        Ok(()) => Ok(Outcome::Done(json!({ "done": true }))),
        // It would say the same each time that it starts again.
        Err(problem) if problem.error == "unknown_update" => {
            output::note_text(&Text::failed(&problem.message));
            Ok(Outcome::Done(json!({ "done": true })))
        }
        Err(problem) => Err(problem.into()),
    }
}

fn doing(update: &Update) -> String {
    let to = update.to.as_ref().map(ToString::to_string);
    let to = to.unwrap_or_default();
    let from = &update.from;
    match update.stage {
        Stage::Looking => "Looking for a newer version".to_owned(),
        Stage::Downloading => format!("Downloading Snowblocks {to}"),
        Stage::Stopping => format!("Stopping Snowblocks {from}"),
        Stage::Copying => "Copying the database".to_owned(),
        Stage::Starting => format!("Starting Snowblocks {to}"),
        Stage::Opening | Stage::Tidying => "Letting everybody in again".to_owned(),
        Stage::Returning => format!("Going back to Snowblocks {from}"),
        Stage::Stuck => format!("Snowblocks {from} does not start either"),
        Stage::Updated => format!("Snowblocks {to} runs"),
        Stage::Current => format!("Snowblocks {from} is the newest version"),
        Stage::Returned => format!("Snowblocks {from} runs again"),
        Stage::Failed => "Nothing was changed".to_owned(),
    }
}

/// Says each step to whoever watches. A program only gets the answer at the end. Some steps take
/// less time than between two looks, so it says what is done by now and not what was just seen.
#[derive(Default)]
struct Watched {
    is_away: bool,
    has_copy: bool,
    returns: bool,
}

impl Watched {
    fn says(&mut self, update: &Update) {
        output::went_on();
        if update.closed_at.is_some() && !std::mem::replace(&mut self.is_away, true) {
            output::note_text(&Text::done("Downloaded and checked"));
            let away = "Nobody can use Snowblocks until this is done.";
            output::note_text(&Text::default().line(away));
        }
        let new = [
            Stage::Starting,
            Stage::Opening,
            Stage::Tidying,
            Stage::Updated,
        ];
        if new.contains(&update.stage) && !std::mem::replace(&mut self.has_copy, true) {
            output::note_text(&Text::done("Database copied"));
        }
        if let (Stage::Returning, Some(cause)) = (update.stage, update.cause())
            && !std::mem::replace(&mut self.returns, true)
        {
            output::note_text(&Text::failed(&cause.message));
        }
        if !update.is_over() {
            output::going_on(&doing(update));
        }
    }
}

impl Server<'_> {
    pub(super) async fn update(&self) -> Result<Outcome, Problem> {
        self.rule(&["update"])?;
        let quiet = self.call.json;
        let mut watched = Watched::default();
        let mut says = |update: &Update| {
            if !quiet {
                watched.says(update);
            }
        };
        let done = update(self.system, &mut says).await;
        if !quiet {
            output::went_on();
        }
        Ok(ended(&done?, &self.call.here))
    }
}

/// How it ended, for a program too. Its fields are the same in a failure.
fn ended(update: &Update, here: &Here) -> Outcome {
    let updated = update.stage == Stage::Updated;
    let to = update.to.as_ref().filter(|_| updated);
    let answer = json!({
        "updated": updated,
        "result": update.stage,
        "from": update.from,
        "to": update.to,
        "version": to.unwrap_or(&update.from),
        "away_seconds": update.away_seconds(),
        "copy_days": updated.then_some(KEPT_FOR.as_secs() / (24 * 60 * 60)),
    });
    let (error, command) = match update.stage {
        Stage::Failed => ("not_updated", "server update"),
        Stage::Returned => ("returned", "server logs"),
        Stage::Stuck => ("not_returned", "server update"),
        _ => return Outcome::Done(answer),
    };
    let reason = update.problem.as_ref();
    let said = |words: fn(&snowblocks_setup::Reason) -> &String| {
        reason.map(words).cloned().unwrap_or_default()
    };
    let mut problem = Problem::new(error, said(|why| &why.message), said(|why| &why.next))
        .with("reason", said(|why| &why.error).into())
        .with("next_command", here.elsewhere(command).into());
    for (name, value) in answer.as_object().into_iter().flatten() {
        problem = problem.with(name, value.clone());
    }
    if update.stage == Stage::Failed {
        Outcome::NotRun(problem)
    } else {
        Outcome::Wrong(problem)
    }
}

pub(super) fn text(answer: &Value, _: &Here) -> Text {
    let version = said(answer, "version");
    if answer["updated"] != true {
        return Text::done(&format!("Snowblocks {version} is the newest version."));
    }
    let away = answer["away_seconds"].as_u64().unwrap_or_default();
    Text::done(&format!("Snowblocks {version} runs, with all data."))
        .line(&format!("Nobody could use it for {}.", time(away)))
        .line(&format!(
            "A copy of the data as it was in {} stays on this machine for {} days. It is only for \
             undoing this update.",
            said(answer, "from"),
            answer["copy_days"]
        ))
}

fn time(seconds: u64) -> String {
    let minutes = usize::try_from(seconds / 60).unwrap_or(usize::MAX);
    let rest = usize::from(u8::try_from(seconds % 60).unwrap_or_default());
    match (counted(minutes, "minute"), counted(rest, "second")) {
        (_, rest) if minutes == 0 => rest,
        (minutes, _) if rest == 0 => minutes,
        (minutes, rest) => format!("{minutes} and {rest}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn update(stage: &str, problem: &Value) -> Update {
        let update = json!({
            "format": 1, "stage": stage, "closed": false, "from": "0.1.0", "to": "0.2.0",
            "began": 100, "closed_at": 160, "opened_at": 234, "problem": problem,
            "copy": null, "reachable": false,
        });
        serde_json::from_value(update).unwrap()
    }

    #[test]
    fn it_says_how_long_people_were_away() {
        let here = Here::named("snowblocks");
        let Outcome::Done(answer) = ended(&update("updated", &Value::Null), &here) else {
            panic!("it worked");
        };
        assert_eq!(answer["version"], "0.2.0");
        assert_eq!(answer["away_seconds"], 74);
        assert_eq!(
            text(&answer, &here).render(false),
            "
  ✓ Snowblocks 0.2.0 runs, with all data.

  Nobody could use it for 1 minute and 14 seconds.

  A copy of the data as it was in 0.1.0 stays on this machine for 14 days. It is
  only for undoing this update.

"
        );
    }

    #[test]
    fn it_says_why_the_old_version_is_back() {
        let why = json!({ "error": "x", "message": "It did not start.", "next": "Try again." });
        let ended = ended(&update("returned", &why), &Here::named("snowblocks"));
        assert_eq!(ended.exit_code(), 1);
        let answer = ended.output(Some("server update"));
        assert_eq!(answer["error"], "returned");
        assert_eq!(answer["reason"], "x");
        assert_eq!(answer["message"], "It did not start.");
        assert_eq!(answer["version"], "0.1.0");
        assert_eq!(answer["next_command"], "snowblocks server logs");
    }
}
