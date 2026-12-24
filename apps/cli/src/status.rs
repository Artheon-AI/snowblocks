//! `status`: where this terminal is signed in, as whom, and where the session is kept.
use clap::Command;
use serde_json::{Value, json};

use crate::app::App;
use crate::keychain;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::session::current;
use crate::text::{Row, Text};

pub(crate) const NAME: &str = "status";

pub(crate) fn command() -> Command {
    Command::new(NAME).about("Shows where you are signed in, as whom, and where that is kept.")
}

pub(crate) async fn run(app: &App<'_>) -> Result<Outcome, Problem> {
    let Some(caller) = app.caller().await? else {
        let message = format!("Nobody is signed in at {} from here.", app.origin());
        let next = app.words().nobody_acts;
        return Err(Problem::new("not_signed_in", message, next));
    };
    // The instance has to say it, because the session can have ended since.
    let session = match current(app, &caller).await {
        Ok(session) => session,
        Err(failed) => return Ok(failed),
    };
    let mut answer = json!({
        "address": app.origin(),
        "instance_id": app.identity().await?,
        "username": caller.name,
        "session": session["device"],
    });
    caller.kept_in.describe(&mut answer);
    Ok(Outcome::Done(answer))
}

pub(crate) fn shown(answer: &Value, _: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let file = answer["file"].as_str();
    let place = file.map_or(keychain::NAME, |_| "a file that only you can read");
    let text = Text::title(&format!("Signed in as {}", said("username")), "").rows(&[
        Row::address("Instance", said("address")),
        Row::new("Session", said("session")),
        Row::new("Kept in", place),
    ]);
    match file {
        Some(file) => text.address(file),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_says_where_the_session_is() {
        let mut answer = json!({
            "address": "https://blocks.example.com", "username": "nora",
            "session": "CLI on aspen-vps", "kept_in": "file",
            "file": "/home/nora/.config/snowblocks/sign-ins.json",
        });
        assert_eq!(
            shown(&answer, &Here::default()).render(false),
            "
  Signed in as nora

  Instance  https://blocks.example.com
  Session   CLI on aspen-vps
  Kept in   a file that only you can read

  /home/nora/.config/snowblocks/sign-ins.json

"
        );
        answer.as_object_mut().unwrap().remove("file");
        let text = shown(&answer, &Here::default()).render(false);
        assert!(
            text.ends_with(&format!("Kept in   {}\n\n", keychain::NAME)),
            "{text}"
        );
    }
}
