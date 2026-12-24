//! Says whether the instance of this checkout is worth using. It only reads.
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

use clap::{Arg, ArgMatches, Command, value_parser};
use serde_json::{Map, Value, json};
use snowblocks_server::api::Readiness;
use snowblocks_server::{CODE, DEFAULT_WEB_PORT};
use tokio::time::{Instant, sleep};

use crate::app::App;
use crate::outcome::{Outcome, Problem};

pub(crate) const NAME: &str = "doctor";
const PAUSE: Duration = Duration::from_millis(500);
/// Starts an instance over, whatever is wrong with it.
pub(crate) const AFRESH: &str = "Run just stop, then just fresh.";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Says whether the instance of this checkout is ready to use, and what to do if not.")
        .after_help(
            "The state is ready (exit code 0), not_running or no_database (2), or one of \
             other_checkout, real_instance, old_code and not_seeded (1).",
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
    Ready,
    /// Nobody made an account yet.
    Empty(String),
    /// It has accounts, and this checkout did not finish a seed in it.
    Filled,
    Unusable(Outcome),
}

pub(crate) async fn run(app: &App, typed: &ArgMatches) -> Outcome {
    let seconds = typed.get_one::<u64>("wait").copied().unwrap_or_default();
    let until = Instant::now() + Duration::from_secs(seconds);
    loop {
        let outcome = say(app, look(app).await);
        if matches!(outcome, Outcome::Done(_)) || Instant::now() >= until {
            return outcome;
        }
        sleep(PAUSE).await;
    }
}

fn say(app: &App, found: Found) -> Outcome {
    let not_seeded = |message, next| wrong("not_seeded", message, next);
    match found {
        Found::Ready => {
            let web = web();
            let mut next = "just snowctl people lists who you can act as.".to_owned();
            if web.is_none() {
                next.push_str(
                    " The web client does not run. Start it with just stop, then just dev.",
                );
            }
            Outcome::Done(json!({
                "state": "ready",
                "checkout": app.checkout.root(),
                "server": format!("http://{}", app.instance.authority()),
                "web": web,
                "next": next,
            }))
        }
        Found::Empty(_) => not_seeded("The instance is empty.", "Run just snowctl seed."),
        Found::Filled => not_seeded("The instance holds other data than the seed.", AFRESH),
        Found::Unusable(outcome) => outcome,
    }
}

/// Where the web client is, if something answers there. `just server` runs without it.
fn web() -> Option<String> {
    let port = snowblocks_local::env("SNOWBLOCKS_WEB_PORT");
    let port = port.map_or(Some(DEFAULT_WEB_PORT), |port| port.parse().ok())?;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    TcpStream::connect_timeout(&address, Duration::from_secs(1)).ok()?;
    Some(format!("http://{address}"))
}

pub(crate) async fn look(app: &App) -> Found {
    let health = match ask(app, "getHealth").await {
        Ok(health) => health,
        Err(Outcome::NotRun(_)) => {
            let message = format!("Nobody answers at http://{}.", app.instance.authority());
            let next = "Run just fresh for a new, seeded instance, or just dev to keep the data.";
            let problem = Problem::new("not_running", message, next);
            return Found::Unusable(Outcome::NotRun(problem).with("state", "not_running".into()));
        }
        Err(other) => return Found::Unusable(other),
    };
    let readiness = match ask(app, "getReadiness").await {
        Ok(readiness) => serde_json::from_value(readiness).unwrap_or(Readiness::NeedsAttention),
        Err(_) => Readiness::NeedsAttention,
    };
    let (instance, empty) = match readiness {
        Readiness::SetupRequired { instance_id } => (instance_id, true),
        Readiness::Claimed { instance_id }
        | Readiness::SessionEnded { instance_id }
        | Readiness::SignedIn { instance_id, .. }
        | Readiness::ResumeSetup { instance_id, .. } => (instance_id, false),
        Readiness::Starting | Readiness::NeedsAttention => {
            let problem = Problem::new(
                "no_database",
                "The server runs without its database. It is starting, or needs attention.",
                "Look again with just snowctl doctor --wait 60. If it stays like this, read the \
                 log of the server, then run just stop and just dev, which keep the data.",
            );
            return Found::Unusable(Outcome::Unknown(problem).with("state", "no_database".into()));
        }
    };
    let own = match app.checkout.socket() {
        Some(socket) => snowblocks_server::installed(&socket).await.ok(),
        None => None,
    };
    if own.as_ref() != Some(&instance) {
        return Found::Unusable(wrong(
            "other_checkout",
            format!(
                "The instance at http://{} does not use the database of {}.",
                app.instance.authority(),
                app.checkout.root().display()
            ),
            "Leave it alone. If .env has the ports of another checkout, delete it and run just \
             setup, then just fresh.",
        ));
    }
    if let Err(problem) = app.checkout.only_for_development() {
        return Found::Unusable(Outcome::Wrong(problem).with("state", "real_instance".into()));
    }
    if health["code"].is_null() {
        return Found::Unusable(wrong(
            "real_instance",
            "The server does not say which code it runs, as one with a public address does. This \
             may be a real instance.",
            "Leave it as it is. Use another checkout for development.",
        ));
    }
    if health["code"] != CODE {
        return Found::Unusable(wrong(
            "old_code",
            "The server was started before the code last changed.",
            "Run just stop, then just dev to keep the data or just fresh to start over.",
        ));
    }
    if app.checkout.seeded().as_ref() == Some(&instance) {
        Found::Ready
    } else if empty {
        Found::Empty(instance)
    } else {
        Found::Filled
    }
}

async fn ask(app: &App, id: &str) -> Result<Value, Outcome> {
    let operation = app.operation(id).map_err(Outcome::NotRun)?;
    match app.send(operation, &Map::new(), None).await.0 {
        Outcome::Done(answer) => Ok(answer),
        other => Err(other),
    }
}

fn wrong(state: &'static str, message: impl Into<String>, next: impl Into<String>) -> Outcome {
    Outcome::Wrong(Problem::new(state, message, next)).with("state", state.into())
}
