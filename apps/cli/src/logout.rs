//! `logout`: ends the session of this terminal at the instance and forgets it here.
use clap::{Arg, ArgMatches, Command};
use serde_json::{Value, json};

use crate::app::{App, Call};
use crate::choice;
use crate::commands::chosen;
use crate::login::given_address;
use crate::operations::Operation;
use crate::outcome::{Outcome, PLACE, Problem};
use crate::output::Here;
use crate::program::Program;
use crate::session::{self, Ended};
use crate::text::Text;

pub(crate) const NAME: &str = "logout";
/// Nothing is kept here any more, and nobody knows whether the instance ended the session.
pub(crate) const MAY_BE_OPEN: &str = "session_may_be_open";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Signs this terminal out, here and at the instance.")
        .arg(
            Arg::new("address")
                .value_name("ADDRESS")
                .conflicts_with("on")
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
    let choice = choice::instance(program, given_address(options).as_deref())?;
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
    if let Some(request) = store.waiting(Some(app.origin()))? {
        store.stop_waiting(&request)?;
    }
    let Some(kept) = store.sign_in(app.origin())? else {
        return Err(Problem::new(
            "not_signed_in",
            format!("Nobody is signed in at {} from here.", app.origin()),
            app.words().nobody_acts,
        ));
    };
    let ended = session::end(app, &store, &kept).await;
    // Whoever signs out of a shared machine wants it gone, also when nobody answers.
    store.remove(&kept)?;
    let said = json!({ "address": kept.address, "username": kept.username });
    let with = |session: &str| {
        let mut said = said.clone();
        said["session"] = session.into();
        Outcome::Done(said)
    };
    Ok(match ended {
        Ended::Now => with("ended"),
        Ended::Before => with("had_ended"),
        Ended::Unknown(why) => Outcome::Unknown(
            Problem::new(
                MAY_BE_OPEN,
                format!(
                    "Nothing is kept here any more, but the session may still be open at {}. {why}",
                    kept.address
                ),
                "End it in the app, under Settings, You. Otherwise it ends by itself 30 days after \
                 it began.",
            )
            .with("address", said["address"].clone())
            .with("username", said["username"].clone()),
        ),
    })
}

pub(crate) fn signed_out(answer: &Value, _: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let before = if answer["session"] == "had_ended" {
        ". The session had ended before"
    } else {
        ""
    };
    Text::done(&format!("Signed out {}{before}", said("username"))).address(said("address"))
}
