//! `logout`: ends the session of this terminal at the instance and forgets it here.
use clap::{Arg, ArgMatches, Command};
use serde_json::{Value, json};

use crate::app::{App, Call};
use crate::commands::chosen;
use crate::login::given_address;
use crate::operations::Operation;
use crate::outcome::{Outcome, PLACE, Problem};
use crate::output::Here;
use crate::program::Program;
use crate::session::{self, Ended};
use crate::store::SignIn;
use crate::text::Text;
use crate::{choice, keychain};

pub(crate) const NAME: &str = "logout";
/// Nothing is kept here any more, and nobody knows whether the instance ended the session.
pub(crate) const MAY_BE_OPEN: &str = "session_may_be_open";

/// In an answer, the entry that the keychain did not let go of.
pub(crate) const LEFT: &str = "left_in_keychain";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Signs this terminal out, here and at the instance.")
        .arg(
            Arg::new("address")
                .value_name("ADDRESS")
                .help("The address of the instance, if it is not the one that commands use"),
        )
}

pub(crate) async fn run(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let (_, options) = chosen(typed);
    let choice = choice::instance(program, given_address(options)?.as_deref())?;
    let app = App::at(program, operations, choice, call)?;
    let outcome = leave(&app).await;
    let place = app.place();
    outcome
        .map(|outcome| outcome.at(place.clone()))
        .map_err(|problem| problem.with(PLACE, place))
}

/// End the session that this terminal has there, and forget it here. Whoever calls this says where.
pub(crate) async fn leave(app: &App<'_>) -> Result<Outcome, Problem> {
    let store = app.store()?;
    store.stop_waiting_at(app.origin())?;
    let Some(kept) = store.sign_in(app.origin())? else {
        return Err(app.not_signed_in());
    };
    let ended = session::end(app, &store, &kept).await;
    // Whoever signs out of a shared machine wants it gone, also when nobody answers.
    let left = store.remove(&kept)?;
    let mut said = json!({ "address": kept.address, "username": kept.username });
    if let Some(entry) = left {
        said[LEFT] = entry.into();
    }
    let with = |session: &str| {
        let mut said = said.clone();
        said["session"] = session.into();
        Outcome::Done(said)
    };
    Ok(match ended {
        Ended::Now => with("ended"),
        Ended::Before => with("had_ended"),
        Ended::Unknown(why) => may_be_open(&kept, left, &why),
    })
}

/// Nobody knows whether this session ended. `left` is the entry of it that the keychain still has.
pub(crate) fn may_be_open(session: &SignIn, left: Option<&str>, why: &str) -> Outcome {
    let here = left.map_or_else(
        || "Nothing is kept here any more, but the session".to_owned(),
        |entry| format!("The session stays in {} as {entry}, and", keychain::NAME),
    );
    let problem = Problem::new(
        MAY_BE_OPEN,
        format!("{here} may still be open at {}. {why}", session.address),
        "End it in the app, under Settings, You. Otherwise it ends by itself 30 days after it \
         began.",
    );
    let problem = problem.with("address", session.address.as_str().into());
    Outcome::Unknown(problem.with("username", session.username.as_str().into()))
}

pub(crate) fn signed_out(answer: &Value, _: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let before = if answer["session"] == "had_ended" {
        ". The session had ended before"
    } else {
        ""
    };
    let done = Text::done(&format!("Signed out {}{before}", said("username")));
    still_kept(done.address(said("address")), answer)
}

/// Say it if the keychain did not let go of a session.
pub(crate) fn still_kept(text: Text, answer: &Value) -> Text {
    match answer[LEFT].as_str() {
        Some(entry) => text.line(&keychain::left(entry)),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn someone_hears_what_the_keychain_still_has() {
        let mut answer = json!({
            "address": "https://blocks.example.com", "username": "nora", "session": "ended",
        });
        let text = |answer: &Value| {
            let text = signed_out(answer, &Here::default()).render(false);
            text.split_whitespace().collect::<Vec<_>>().join(" ")
        };
        assert!(!text(&answer).contains(keychain::NAME));
        answer[LEFT] = "https://blocks.example.com 01234567".into();
        let said = text(&answer);
        assert!(said.contains(keychain::NAME), "{said}");
        assert!(
            said.contains("https://blocks.example.com 01234567"),
            "{said}"
        );
    }
}
