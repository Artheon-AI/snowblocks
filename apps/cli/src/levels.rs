//! What a person reads when this program and the server do not fit. The rules are in
//! `snowblocks_local::levels`, which the desktop app uses too, and `App::send` asks them.
use serde_json::Value;
use snowblocks_local::levels::{Lack, Misfit};

use crate::outcome::Problem;
use crate::update;

const CLIENT: &str = "client_too_old";
const SERVER: &str = "server_too_old";

pub(crate) fn misfit(origin: &str, misfit: Misfit) -> Problem {
    match misfit {
        Misfit::ClientTooOld => {
            let message = format!(
                "This program is too old for Snowblocks at {origin}, so it stopped and changed \
                 nothing."
            );
            update::needed(Problem::new(CLIENT, message, ""), "run it again")
        }
        Misfit::ServerTooOld => Problem::new(
            SERVER,
            format!(
                "Snowblocks at {origin} is too old for this program, so it stopped and changed \
                 nothing."
            ),
            "An administrator of the instance has to update the server. Then run it again.",
        ),
        Misfit::Stranger => Problem::new(
            "not_ready",
            format!("{origin} does not answer as Snowblocks does, so nothing was sent."),
            "Check that Snowblocks runs there, and try again in a moment.",
        ),
    }
}

pub(crate) fn lacking(origin: &str, lack: Lack) -> Problem {
    let (what, next, field) = match lack {
        Lack::Operation => ("this command", "The other commands work.", None),
        Lack::Field(field) => (
            "all that this command sends",
            "Leave out what field names to run it now.",
            Some(field),
        ),
    };
    let problem = Problem::new(
        "needs_newer_server",
        format!("Snowblocks at {origin} does not know {what} yet, so nothing was changed."),
        format!(
            "It needs a newer server, and an administrator of the instance can update it. {next}"
        ),
    );
    match field {
        Some(field) => problem.with("field", Value::from(field)),
        None => problem,
    }
}

/// Whether this program has to be updated first.
pub(crate) fn is_behind(problem: &Problem) -> bool {
    problem.error == CLIENT
}

/// Whether someone has to update something first. Asking again changes nothing then.
pub(crate) fn is_misfit(problem: &Problem) -> bool {
    [CLIENT, SERVER].contains(&problem.error)
}
