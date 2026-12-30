//! The group `version`: which version of Snowblocks the instance runs, and how an administrator
//! gets the next one from wherever they are. On the machine itself, `server update` does it too.
use std::time::Duration;

use clap::Arg;
use serde_json::{Value, json};
use snowblocks_actions::version as shared;
use tokio::time::{Instant, sleep};

use crate::ask::{agrees, someone_answers};
use crate::levels::is_behind;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::setup::stopped;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};
use crate::work::Work;

/// How often it looks how far the update is.
const PAUSE: Duration = Duration::from_secs(1);
/// Longer than an update takes, also over a slow connection.
const LONGEST: Duration = Duration::from_mins(40);
/// How many answers in a row may break off. A server that stops can do that to one or two.
const BROKEN: u32 = 3;

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(&shared::SHOW, "", &[], shown),
        Entry::of(
            &shared::CHECK,
            "The server says nothing about itself, and GitHub sees its address. NAME version \
             update gets a newer version.",
            &[],
            shown,
        ),
        Entry::of(
            &shared::DAILY,
            "Example:\n  NAME version daily off",
            &["wanted"],
            turned,
        )
        .by(|work| Box::pin(daily(work))),
        Entry::of(
            &shared::UPDATE,
            "In a terminal it asks first. Elsewhere, add --yes. It goes on if you end this \
             command, and version show says how it went.\n\n\
             It updates the instance. The program on this machine stays as it is, and NAME update \
             is for that.",
            &[],
            updated,
        )
        .with(|options| {
            let short = |option: Arg| match option.get_id().as_str() {
                "yes" => option.short('y'),
                _ => option,
            };
            options.into_iter().map(short).collect()
        })
        .by(|work| Box::pin(update(work))),
    ],
};

async fn daily(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let daily = work.text("wanted") == Some("on");
    let actor = work.actor().await?;
    let values = json!({ "actor": actor, "daily": daily });
    work.call("setDailyCheck", values).await?;
    Ok(json!({ "daily": daily }))
}

/// How it is before anything was changed.
async fn known(work: &mut Work<'_>, id: &str) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look(id, json!({ "actor": actor })).await
}

async fn update(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let mut before = known(work, "getVersion").await?;
    match before["updated_by"].as_str() {
        Some("compose") => return Err(with_compose().into()),
        Some("nobody") => return Err(by_nobody().into()),
        _ => {}
    }
    if before["updating"] != true {
        if before["updated_by"] == "service" && before["newest"].is_null() {
            before = known(work, "checkVersion").await?;
            if before["newest"].is_null() {
                return Ok(json!({ "updated": false, "version": before["running"] }));
            }
        }
        agree(work, &before)?;
        let actor = work.actor().await?;
        work.call("startUpdate", json!({ "actor": actor })).await?;
    }
    if !work.is_for_programs() {
        output::ask(&Text::default().waiting("Updating Snowblocks…"));
    }
    let began = Instant::now();
    let mut broken = 0;
    let after = loop {
        // Each time, because it can take a while to download before nobody answers.
        work.app.knows_of_update();
        let now = match known(work, "getVersion").await {
            // The new version takes only newer programs, so to wait does not help.
            Err(Outcome::NotRun(mut problem)) if is_behind(&problem) => {
                "The update has begun, and this program is too old to hear from the new version \
                 how it ended."
                    .clone_into(&mut problem.message);
                return Err(Outcome::Unknown(problem));
            }
            // The server stopped while it was asked, which breaks off its answer.
            Err(Outcome::NotRun(problem))
                if ["lookup_failed", "not_ready"].contains(&problem.error) && broken < BROKEN =>
            {
                broken += 1;
                sleep(PAUSE).await;
                continue;
            }
            // That is about the question. The update goes on without it.
            Err(Outcome::NotRun(_)) => {
                let message = "The update has begun, and Snowblocks does not say yet how it ended.";
                return Err(unheard(&work.here(), message));
            }
            now => now?,
        };
        broken = 0;
        if now["updating"] != true {
            break now;
        }
        if began.elapsed() > LONGEST {
            let message = "The update is not over yet.";
            return Err(unheard(&work.here(), message));
        }
        sleep(PAUSE).await;
    };
    ended(&before, &after, &work.here())
}

/// The update was asked for, and then nobody could say how it goes.
fn unheard(here: &Here, message: &str) -> Outcome {
    let next = "It goes on by itself. Look again in a few minutes.";
    let problem = Problem::new("still_updating", message, next);
    Outcome::Unknown(problem.with("next_command", here.command("version show").into()))
}

/// How it went. The service says why it did not work.
fn ended(before: &Value, after: &Value, here: &Here) -> Result<Value, Outcome> {
    let last = &after["last"];
    if last["began"] == before["last"]["began"] {
        let problem = Problem::new(
            "no_result",
            "The update is over, and nothing says how it went.",
            "Look at the version that runs now, and run it again if it is not the newest.",
        );
        let command = here.command("version show");
        return Err(Outcome::Unknown(
            problem.with("next_command", command.into()),
        ));
    }
    let answer = json!({
        "updated": last["ended"] == "updated", "from": before["running"],
        "version": after["running"],
    });
    let why = &last["problem"];
    if why.is_null() {
        return Ok(answer);
    }
    let returned = last["ended"] == "returned";
    let error = if returned { "returned" } else { "not_updated" };
    let message = format!(
        "{} {}",
        if returned {
            format!(
                "The update did not work, so {} runs again. Nothing was lost.",
                text(&after["running"])
            )
        } else {
            "The update did not work, and nothing was changed.".to_owned()
        },
        text(&why["message"])
    );
    let mut problem =
        Problem::new(error, message, text(&why["next"])).with("reason", why["error"].clone());
    for (name, value) in answer.as_object().into_iter().flatten() {
        problem = problem.with(name, value.clone());
    }
    Err(Outcome::Wrong(problem))
}

fn agree(work: &Work<'_>, before: &Value) -> Result<(), Outcome> {
    if work.typed.get_flag("yes") {
        return Ok(());
    }
    let to = text(&before["newest"]["version"]);
    let intends = Text::default().line(&format!(
        "This updates Snowblocks at {} from {} to {to}. Nobody can use it for about a minute. If \
         the update does not work, this version comes back with all data.",
        work.app.authority(),
        text(&before["running"]),
    ));
    if someone_answers(work.is_for_programs()) {
        output::ask(&intends);
        return match agrees("Continue?") {
            Some(true) => Ok(()),
            _ => Err(stopped().into()),
        };
    }
    let next = format!("{} To go ahead, add --yes.", intends.words());
    let command = work.here().command("version update --yes");
    Err(Problem::new(
        "not_confirmed",
        "Nothing was changed, because nobody confirmed it.",
        next,
    )
    .with("next_command", command.into())
    .into())
}

fn by_nobody() -> Problem {
    let why = shared::NO_UPDATER;
    let message = format!("{} Nothing was changed.", why.message);
    Problem::new(why.reason, message, why.next)
}

fn with_compose() -> Problem {
    Problem::new(
        "no_updater",
        "This instance runs with Docker Compose, which only the person who runs it can update. \
         Nothing was changed.",
        "In the folder with compose.yaml, run docker compose pull, and then docker compose up \
         --detach --wait.",
    )
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn shown(answer: &Value, here: &Here) -> Text {
    let newest = &answer["newest"];
    let running = text(&answer["running"]);
    let mut said = Text::title(&format!("Snowblocks {running}"), "");
    let daily = if answer["daily"] == true { "on" } else { "off" };
    if answer["updated_by"] != "nobody" {
        said = said.rows(&[Row::new("Daily look", daily)]);
    }
    if answer["updating"] == true {
        return said
            .line("It is being updated.")
            .next(&here.command("version show"));
    }
    let last = &answer["last"];
    if last["problem"].is_object() {
        let to = last["to"].as_str().map(|to| format!(" to {to}"));
        said = said
            .line(&format!(
                "The last update{} did not work, and {running} runs with all data.",
                to.unwrap_or_default()
            ))
            .line(text(&last["problem"]["message"]))
            .line(text(&last["problem"]["next"]));
    }
    if newest.is_null() {
        return match (answer["updated_by"].as_str(), answer["daily"] == true) {
            (Some("nobody"), _) => {
                said.line("It was not installed from a release, so it does not look for one.")
            }
            (_, true) => said
                .line("No newer version is known.")
                .next(&here.command("version check")),
            _ => said.next(&here.command("version check")),
        };
    }
    said = said.line(&format!("{} is available.", text(&newest["version"])));
    let notes = newest["notes"].as_array().into_iter().flatten();
    for note in notes {
        said = said.line(text(note));
    }
    said = said.address(text(&newest["page"]));
    if answer["updated_by"] == "compose" {
        said.line("In the folder with compose.yaml, run:")
            .command("docker compose pull")
            .command("docker compose up --detach --wait")
    } else {
        said.next(&here.command("version update"))
    }
}

fn turned(answer: &Value, here: &Here) -> Text {
    let done = if answer["daily"] == true {
        Text::done("The server looks for a newer version once a day")
    } else {
        Text::done("The server does not look for newer versions by itself")
            .line("You can still look at any time.")
    };
    done.next(&here.command("version check"))
}

fn updated(answer: &Value, _: &Here) -> Text {
    let version = text(&answer["version"]);
    if answer["updated"] == true {
        Text::done(&format!("Snowblocks {version} runs, with all data."))
    } else {
        Text::done(&format!("Snowblocks {version} is the newest version."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_shows_what_is_new_as_text() {
        let mut answer = json!({
            "running": "0.1.0", "updated_by": "service", "daily": true, "updating": false,
            "last": null, "notice": "available 0.2.0",
            "newest": {
                "version": "0.2.0", "notes": ["Accounts have <b>names</b>.", "It is faster."],
                "page": "https://releases.example/tag/v0.2.0",
            },
        });
        let here = Here::named("snowblocks");
        assert_eq!(
            shown(&answer, &here).render(false),
            "
  Snowblocks 0.1.0

  Daily look  on

  0.2.0 is available.

  Accounts have <b>names</b>.

  It is faster.

  https://releases.example/tag/v0.2.0

  Next: snowblocks version update

"
        );
        answer["updated_by"] = "compose".into();
        let text = shown(&answer, &here).render(false);
        assert!(text.contains("docker compose pull"), "{text}");
        assert!(!text.contains("version update"), "{text}");
    }

    #[test]
    fn it_says_why_the_version_from_before_is_back() {
        let before = json!({ "running": "0.1.0" });
        let why =
            json!({ "error": "no_space", "message": "The disk is full.", "next": "Make room." });
        let after = json!({
            "running": "0.1.0", "last": { "ended": "returned", "began": 2, "problem": why },
        });
        let ended = ended(&before, &after, &Here::named("snowblocks")).unwrap_err();
        assert_eq!(ended.exit_code(), 1);
        let answer = ended.output(Some("version update"));
        assert_eq!(answer["error"], "returned");
        assert_eq!(answer["reason"], "no_space");
        assert_eq!(answer["version"], "0.1.0");
        let message = answer["message"].as_str().unwrap();
        assert!(message.contains("0.1.0 runs again. Nothing was lost. The disk is full."));
    }

    #[test]
    fn it_never_tells_how_the_update_before_went() {
        let before = json!({ "running": "0.1.0", "last": { "ended": "updated", "began": 1 } });
        let ended = ended(&before, &before, &Here::named("snowblocks")).unwrap_err();
        assert_eq!(ended.exit_code(), 2);
        assert_eq!(ended.output(None)["error"], "no_result");
    }
}
