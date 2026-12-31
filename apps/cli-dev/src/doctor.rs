//! Says whether the instance of this checkout is worth using. It only reads.
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

use clap::{Arg, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use snowblocks_cli::{App, NEEDS_ATTENTION, Outcome, Problem, STARTING, Values};
use snowblocks_server::api::Readiness;
use snowblocks_server::{CODE, DEFAULT_WEB_PORT};
use tokio::time::{Instant, sleep};

use crate::checkout::Checkout;

pub(crate) const NAME: &str = "doctor";
const PAUSE: Duration = Duration::from_millis(500);
/// Starts an instance over, whatever is wrong with it.
pub(crate) const AFRESH: &str = "Run just stop, then just fresh.";
/// Starts it from the code of now.
const RESTART: &str = "Run just stop, then just dev to keep the data or just fresh to start over.";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Says whether the instance of this checkout is ready to use, and what to do if not.")
        .after_help(
            "The state is ready (exit code 0), not_running, starting or needs_attention \
             (2), or one of other_checkout, real_instance, old_code and not_seeded (1).",
        )
        .arg(
            Arg::new("wait")
                .long("wait")
                .value_name("SECONDS")
                .value_parser(value_parser!(u64).range(1..=3600))
                .help("Look again until it is ready, for up to this long"),
        )
}

/// What there is. Everything but the first two is a reason not to use it as it is.
pub(crate) enum Found {
    Ready(Option<snowblocks_server::FileProblem>),
    /// Nobody made an account yet.
    Empty(String),
    /// It has accounts, and this checkout did not finish a seed in it.
    Filled,
    Unusable(Outcome),
}

pub(crate) async fn run(app: &App<'_>, checkout: &Checkout, typed: &ArgMatches) -> Outcome {
    let seconds = typed.get_one::<u64>("wait").copied().unwrap_or_default();
    let until = Instant::now() + Duration::from_secs(seconds);
    loop {
        let outcome = say(app, checkout, look(app, checkout).await);
        if matches!(outcome, Outcome::Done(_)) || Instant::now() >= until {
            return outcome;
        }
        sleep(PAUSE).await;
    }
}

fn say(app: &App<'_>, checkout: &Checkout, found: Found) -> Outcome {
    let not_seeded = |message, next| wrong("not_seeded", message, next);
    match found {
        Found::Ready(files) => {
            let web = web();
            let mut next = "just snowblocks dev people lists who you can act as.".to_owned();
            if let Some(why) = files {
                next = format!("{} Check .data/files. {next}", why.advice());
            }
            if web.is_none() {
                next.push_str(
                    " The web client does not answer. It starts a few seconds after the server. If \
                     it stays away, run just stop, then just dev.",
                );
            }
            Outcome::Done(json!({
                "state": "ready",
                "checkout": checkout.root(),
                "server": format!("http://{}", app.authority()),
                "web": web,
                "next": next,
            }))
        }
        Found::Empty(_) => not_seeded("The instance is empty.", "Run just snowblocks dev seed."),
        Found::Filled => not_seeded("The instance holds other data than the seed.", AFRESH),
        Found::Unusable(outcome) => outcome,
    }
}

/// Where the web client is, if something answers there. `just server` runs without it.
pub(crate) fn web() -> Option<String> {
    let port = snowblocks_local::env("SNOWBLOCKS_WEB_PORT");
    let port = port.map_or(Some(DEFAULT_WEB_PORT), |port| port.parse().ok())?;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    TcpStream::connect_timeout(&address, Duration::from_secs(1)).ok()?;
    Some(format!("http://{address}"))
}

pub(crate) async fn look(app: &App<'_>, checkout: &Checkout) -> Found {
    let health = match ask(app, "getHealth").await {
        Ok(health) => health,
        Err(Outcome::NotRun(_)) => {
            let message = format!("Nobody answers at http://{}.", app.authority());
            let next = "Run just fresh for a new, seeded instance, or just dev to keep the data.";
            let problem = Problem::new("not_running", message, next);
            return Found::Unusable(Outcome::NotRun(problem).with("state", "not_running".into()));
        }
        Err(other) => return Found::Unusable(other),
    };
    let readiness = match ask(app, "getReadiness").await {
        Ok(readiness) => serde_json::from_value(readiness).unwrap_or(Readiness::NeedsAttention),
        // It answered a moment ago, so it was started from code that does not fit any more.
        Err(Outcome::NotRun(problem)) if problem.error.ends_with("_too_old") => {
            return Found::Unusable(wrong("old_code", problem.message, RESTART));
        }
        Err(Outcome::NotRun(problem)) if problem.error == STARTING => Readiness::Starting,
        Err(_) => Readiness::NeedsAttention,
    };
    let (instance, empty, files) = match readiness {
        Readiness::SetupRequired { instance_id, files } => (instance_id, true, files),
        Readiness::Claimed {
            instance_id, files, ..
        }
        | Readiness::SessionEnded {
            instance_id, files, ..
        }
        | Readiness::SignedIn {
            instance_id, files, ..
        }
        | Readiness::ResumeSetup {
            instance_id, files, ..
        } => (instance_id, false, files),
        Readiness::Starting | Readiness::Updating { .. } => {
            return Found::Unusable(without_database(
                STARTING,
                "The server is starting. It waits for its database.",
                "It goes on by itself, so look again with just snowblocks dev doctor --wait 60. If \
                 it stays like this, run just stop and just dev, which keep the data.",
            ));
        }
        Readiness::NeedsAttention => {
            return Found::Unusable(without_database(
                NEEDS_ATTENTION,
                "The server needs attention. It cannot use its database.",
                "The log of the server says why and what to do. Waiting does not help.",
            ));
        }
    };
    if health["code"].is_null() {
        return Found::Unusable(wrong(
            "real_instance",
            "The server does not say which code it runs, as one with a public address does. This \
             may be a real instance.",
            "Leave it as it is. Use another checkout for development.",
        ));
    }
    if !checkout.holds(&instance).await {
        return Found::Unusable(wrong(
            "other_checkout",
            format!(
                "The instance at http://{} does not use the database of {}.",
                app.authority(),
                checkout.root().display()
            ),
            "Leave it alone. If .env has the ports of another checkout, change SNOWBLOCKS_PORT and \
             SNOWBLOCKS_WEB_PORT there, then run just fresh.",
        ));
    }
    if let Err(problem) = checkout.only_for_development() {
        return Found::Unusable(Outcome::Wrong(problem).with("state", "real_instance".into()));
    }
    if health["code"] != CODE {
        return Found::Unusable(wrong(
            "old_code",
            "The server was started before the code last changed.",
            RESTART,
        ));
    }
    if checkout.seeded().as_ref() == Some(&instance) {
        Found::Ready(files)
    } else if empty {
        Found::Empty(instance)
    } else {
        Found::Filled
    }
}

async fn ask(app: &App<'_>, id: &str) -> Result<Value, Outcome> {
    let operation = app.operation(id).map_err(Outcome::NotRun)?;
    match app.send(operation, &Values::new(), None).await.0 {
        Outcome::Done(answer) => Ok(answer),
        other => Err(other),
    }
}

fn without_database(state: &'static str, message: &str, next: &str) -> Outcome {
    Outcome::Unknown(Problem::new(state, message, next)).with("state", state.into())
}

fn wrong(state: &'static str, message: impl Into<String>, next: impl Into<String>) -> Outcome {
    Outcome::Wrong(Problem::new(state, message, next)).with("state", state.into())
}
