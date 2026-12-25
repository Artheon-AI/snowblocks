//! `status`: every instance that this terminal is signed in to, and what a command would use now.
//! Without any command the program shows the same, with what is near, or how to sign in.
use clap::{ArgMatches, Command};
use serde_json::{Value, json};

use crate::app::{App, Call, NOT_SIGNED_IN};
use crate::choice::{self, NO_ADDRESS, UNCLEAR_INSTANCE, said};
use crate::client::Person;
use crate::keychain;
use crate::login;
use crate::lookup::Lookup;
use crate::operations::Operation;
use crate::outcome::{Outcome, PLACE, Problem};
use crate::output::{Here, listed};
use crate::person::called;
use crate::program::Program;
use crate::session::current;
use crate::setup;
use crate::text::{Row, Text};

pub(crate) const NAME: &str = "status";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Shows where you are signed in, as whom, and what a command would use now.")
}

pub(crate) async fn run(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let outcome = find_out(program, operations, typed, call).await;
    let waiting = waiting(program, call)?;
    if waiting.is_empty() {
        return outcome;
    }
    match outcome {
        Ok(Outcome::Done(mut answer)) => {
            answer["waiting"] = waiting.into();
            Ok(Outcome::Done(answer))
        }
        Err(problem) if [NO_ADDRESS, NOT_SIGNED_IN].contains(&problem.error) => {
            let problem = goes_on(problem, &waiting, call);
            Err(problem.with("waiting", waiting.into()))
        }
        failed => failed,
    }
}

/// Nobody is signed in, but a login waits, so that is what to go on with.
fn goes_on(mut problem: Problem, waiting: &[Value], call: &Call) -> Problem {
    let Some(last) = last_at(waiting, call) else {
        return problem;
    };
    let code = last["code"].as_str().unwrap_or_default();
    problem.next = format!("{} Go on with it.", login::still_waits(code));
    problem.with("next_command", last["next_command"].clone())
}

/// The same for a command that found no instance to go to.
pub(crate) fn no_instance(program: &dyn Program, problem: Problem, call: &Call) -> Problem {
    match waiting(program, call) {
        Ok(waiting) if problem.error == NO_ADDRESS => goes_on(problem, &waiting, call),
        _ => problem,
    }
}

/// The logins that wait. Whoever names an instance asks only about that one.
fn waiting(program: &dyn Program, call: &Call) -> Result<Vec<Value>, Problem> {
    let instance = call.here.instance();
    let mut waiting = login::waiting(program)?;
    if instance["because"] == "option" {
        waiting.retain(|one| one["address"] == instance["address"]);
    }
    Ok(waiting)
}

/// The last of them at the instance of the command, or of all if it has none.
fn last_at<'a>(waiting: &'a [Value], call: &Call) -> Option<&'a Value> {
    let instance = call.here.instance();
    let mut all = waiting.iter();
    all.rfind(|one| instance.is_null() || one["address"] == instance["address"])
}

async fn find_out(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let app = match App::connect(program, operations, typed, call) {
        // It is there to find out about this.
        Err(problem) if problem.error == UNCLEAR_INSTANCE => {
            let answer = json!({ "instances": instances(program)?, PLACE: null });
            return Ok(Outcome::Done(answer));
        }
        app => app?,
    };
    app.hurry();
    let outcome = look(program, &app, typed, call).await;
    let place = app.place();
    call.here = call.here.at(place.clone());
    // The others are still there for whoever cannot use this one now.
    let mut others = choice::saved(program)?;
    others.sign_ins.retain(|one| one.address != app.origin());
    let mut outcome = outcome.unwrap_or_else(Outcome::NotRun).at(place);
    if !others.sign_ins.is_empty() {
        outcome = outcome.with("choices", others.choices());
    }
    match outcome {
        Outcome::NotRun(problem) => Err(problem),
        outcome => Ok(outcome),
    }
}

/// The same for whoever typed no command, and how to sign in if nobody is.
pub(crate) async fn home(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let mut answer = match run(program, operations, typed, call).await {
        Ok(Outcome::Done(answer)) => answer,
        Err(problem)
            if [NO_ADDRESS, NOT_SIGNED_IN].contains(&problem.error)
                && choice::saved(program)?.sign_ins.is_empty() =>
        {
            let mut command = format!("{} {}", program.words().name, login::NAME);
            // One that is no choice needs no name.
            if program.own_address()?.is_none() {
                command.push_str(" ADDRESS");
            }
            let mut answer = json!({ "signed_in": false, "next_command": command });
            let waiting = waiting(program, call)?;
            if let Some(last) = last_at(&waiting, call) {
                answer["next_command"] = last["next_command"].clone();
            } else {
                answer["next"] = format!(
                    "Sign in to a Snowblocks that runs already, or install one on this machine \
                     with {} {}.",
                    program.words().name,
                    setup::NAME
                )
                .into();
            }
            if !waiting.is_empty() {
                answer["waiting"] = waiting.into();
            }
            return Ok(Outcome::Done(answer));
        }
        failed => return failed,
    };
    answer["near"] = nearby(&answer)
        .iter()
        .map(|near| call.here.command(near))
        .collect();
    Ok(Outcome::Done(answer))
}

/// Only what this person can do from here.
fn nearby(answer: &Value) -> &'static [&'static str] {
    if answer[PLACE].is_null() {
        return &["instance use ADDRESS"];
    }
    match answer["workspace"]["role"].as_str() {
        Some("owner" | "admin") => &["block list", "member list", "workspace list"],
        Some(_) => &["block list", "workspace list"],
        None if answer["no_workspace"]["error"] == choice::NO_WORKSPACE => &["account show"],
        None => &["workspace list", "workspace use NAME"],
    }
}

async fn look(
    program: &dyn Program,
    app: &App<'_>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let Some(caller) = app.caller().await? else {
        return Err(app.not_signed_in());
    };
    call.here = Here::new(app.words().name, &caller, typed);
    // The instance has to say it, because the session can have ended since.
    let session = match current(app, &caller).await {
        Ok(session) => session,
        Err(Outcome::NotRun(problem)) => return Err(problem),
        Err(failed) => return Ok(failed),
    };
    let person = Person::new(app, Some(&caller));
    let mut lookup = Lookup::new(&person);
    let mut answer = json!({
        "address": app.origin(),
        "instance_id": app.identity().await?,
        "username": caller.name,
        "name": lookup.own_name().await?,
        "session": session["device"],
        "instances": instances(program)?,
    });
    caller.kept_in.describe(&mut answer);
    let named = typed.get_one::<String>("workspace").map(String::as_str);
    match lookup.workspace(named).await {
        Ok(found) => {
            answer["workspace"] = json!({
                "workspace_id": found["workspace_id"], "name": found["name"], "role": found["role"],
            });
        }
        // It is no failure of this command, which is there to find out about it.
        Err(problem) => {
            answer["workspace"] = Value::Null;
            let why = Outcome::NotRun(problem).output(None);
            answer["no_workspace"] = json!({
                "error": why["error"], "message": why["message"], "next": why["next"],
                "choices": why["choices"],
            });
        }
    }
    Ok(Outcome::Done(answer))
}

/// All that are saved. Only the one that a command would use is asked anything.
fn instances(program: &dyn Program) -> Result<Vec<Value>, Problem> {
    let saved = choice::saved(program)?;
    let all = saved.sign_ins.iter();
    Ok(all
        .map(|one| {
            json!({
                "address": one.address, "instance_id": one.instance_id, "username": one.username,
                "default": saved.default.as_ref() == Some(&one.address),
            })
        })
        .collect())
}

pub(crate) fn shown(answer: &Value, here: &Here) -> Text {
    login::still_waiting(signed_in(answer, here), answer)
}

fn signed_in(answer: &Value, here: &Here) -> Text {
    let said_in = |field: &str| answer[field].as_str().unwrap_or_default();
    let all = answer["instances"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let row = |one: &Value| {
        let text = |field: &str| one[field].as_str().unwrap_or_default();
        Row::new(text("address"), text("username"))
    };
    let Some(place) = said(&answer[PLACE]) else {
        let rows: Vec<_> = all.iter().map(row).collect();
        return Text::title("Signed in at several instances", &rows.len().to_string())
            .rows(&rows)
            .line("None is your default, so commands stop until you name one with --on.")
            .next(&here.command("instance use ADDRESS"));
    };
    let file = answer["file"].as_str();
    let kept = file.map_or(keychain::NAME, |_| "a file that only you can read");
    let mut text = Text::title(&format!("Signed in as {}", called(answer)), "").rows(&[
        Row::address("Instance", said_in("address")),
        Row::new("Session", said_in("session")),
        Row::new("Kept in", kept),
    ]);
    if let Some(file) = file {
        text = text.address(file);
    }
    text = text.line(&format!("Commands use {place}."));
    let why = &answer["no_workspace"];
    if let (Some(message), Some(next)) = (why["message"].as_str(), why["next"].as_str()) {
        text = text.line(message).line(next);
        if let Some(choices) = why["choices"].as_array() {
            text = text.rows(&listed(choices));
        }
    }
    let others = all.iter().filter(|one| one["address"] != answer["address"]);
    let others: Vec<_> = others.map(row).collect();
    if others.is_empty() {
        text
    } else {
        text.line("Also signed in at").rows(&others)
    }
}

pub(crate) fn near(answer: &Value, here: &Here) -> Text {
    if let Some(login) = answer["next_command"].as_str() {
        let nobody = Text::title("Nobody is signed in here yet", "");
        if answer["waiting"].is_array() {
            return login::still_waiting(nobody, answer);
        }
        return nobody
            .line("Sign in with a link that you allow in a browser, on any device:")
            .command(login)
            .line("Or install a Snowblocks on this machine, for you or for others too:")
            .command(&here.elsewhere(setup::NAME));
    }
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let near = answer["near"].as_array().into_iter().flatten();
    if answer[PLACE].is_null() {
        return shown(answer, here);
    }
    near.fold(shown(answer, here).line("From here:"), |all, command| {
        all.command(&text(command))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nora() -> Value {
        json!({
            "address": "https://blocks.example.com", "username": "nora", "name": "Nora Berg",
            "session": "CLI on aspen-vps", "kept_in": "file",
            "file": "/home/nora/.config/snowblocks/sign-ins.json",
            "instances": [
                { "address": "https://blocks.example.com", "username": "nora", "default": true },
            ],
            "workspace": { "name": "North" },
            "where": {
                "instance": { "address": "https://blocks.example.com", "because": "default" },
                "workspace": { "name": "North", "because": "only" },
            },
        })
    }

    #[test]
    fn it_says_where_the_session_is_and_what_a_command_would_use() {
        let mut answer = nora();
        assert_eq!(
            shown(&answer, &Here::default()).render(false),
            "
  Signed in as Nora Berg (nora)

  Instance  https://blocks.example.com
  Session   CLI on aspen-vps
  Kept in   a file that only you can read

  /home/nora/.config/snowblocks/sign-ins.json

  Commands use North (the only one) at blocks.example.com (your default).

"
        );
        answer.as_object_mut().unwrap().remove("file");
        let text = shown(&answer, &Here::default()).render(false);
        assert!(
            text.contains(&format!("Kept in   {}\n\n", keychain::NAME)),
            "{text}"
        );
    }

    #[test]
    fn it_suggests_only_what_this_person_can_do() {
        let near = |workspace: Value, error: &str| {
            nearby(&json!({
                "where": {}, "workspace": workspace, "no_workspace": { "error": error },
            }))
        };
        assert!(near(json!({ "role": "admin" }), "").contains(&"member list"));
        assert!(!near(json!({ "role": "editor" }), "").contains(&"member list"));
        assert!(near(Value::Null, "unclear_workspace").contains(&"workspace use NAME"));
        assert_eq!(near(Value::Null, "no_workspace"), ["account show"]);
    }

    #[test]
    fn it_lists_the_other_instances_and_what_is_not_clear() {
        let mut answer = nora();
        let other = json!({ "address": "https://client.example", "username": "n.berg" });
        answer["instances"].as_array_mut().unwrap().push(other);
        answer["where"].as_object_mut().unwrap().remove("workspace");
        answer["workspace"] = Value::Null;
        answer["no_workspace"] = json!({
            "message": "It is not clear which workspace you mean.", "next": "Name one with -w.",
            "choices": [
                { "id": "1", "name": "North", "about": "owner" },
                { "id": "2", "name": "South", "about": "viewer" },
            ],
        });
        let text = shown(&answer, &Here::default()).render(false);
        assert!(
            text.ends_with(
                "
  Commands use blocks.example.com (your default).

  It is not clear which workspace you mean.

  Name one with -w.

  North  owner
  South  viewer

  Also signed in at

  https://client.example  n.berg

"
            ),
            "{text}"
        );
        answer["where"] = Value::Null;
        let text = shown(&answer, &Here::default()).render(false);
        assert!(text.contains("None is your default"), "{text}");
    }
}
