//! The group `version`: which version of Snowblocks the instance runs, and how an administrator
//! gets the next one.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::outcome::Outcome;
use crate::work::Work;

const WHO: &str = "Only an instance administrator can see or change the version.";

pub const NO_UPDATER: Refusal = Refusal {
    reason: "no_updater",
    message: "Nothing here can update this instance, because it was not installed with snowblocks \
              setup.",
    next: "Ask the person who runs it.",
};

pub const GROUP: Group = Group {
    name: "version",
    about: "Shows which version the instance runs, and updates the instance.",
    actions: &[SHOW, CHECK, DAILY, UPDATE],
    refusals: &[
        NO_UPDATER,
        Refusal {
            reason: "no_releases",
            message: "Nothing answered where the releases are, so nobody knows whether there is a \
                      newer version.",
            next: "Check that the server has a connection to the internet, then run it again.",
        },
        Refusal {
            reason: "release_refused",
            message: "What answered where the releases are is not signed by Snowblocks, so nothing \
                      in it was used.",
            next: "Look again later. If it stays like this, something between the server and \
                   GitHub changes what it gets.",
        },
    ],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows the version, a newer one, and how the last update went.",
    more: "An administrator gets a newer one in the app, under Settings, Snowblocks instance. In \
           JSON, newest is null if none is known.",
    arguments: &[],
    in_workspace: false,
    operations: &["getVersion"],
    effect: Effect::Reads,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(ask(work, "getVersion"))),
};

pub const CHECK: Action = Action {
    name: "check",
    about: "Looks for a newer version now.",
    more: "In JSON, newest is null if there is none. {version show} says how to get one. The \
           server asks GitHub, where the releases are. It says nothing about itself, and \
           GitHub sees its address.",
    arguments: &[],
    in_workspace: false,
    operations: &["checkVersion"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("version show"),
    run: Run::Everywhere(|work| Box::pin(ask(work, "checkVersion"))),
};

pub const DAILY: Action = Action {
    name: "daily",
    about: "Lets the server look for a newer version once a day, or not.",
    more: "It does unless you turn it off. The server asks GitHub, where the releases are. It \
           says nothing about itself, and GitHub sees its address.",
    arguments: &[Argument::new(
        "wanted",
        "WANTED",
        Kind::Choice(&["on", "off"]),
        "Whether it looks",
    )
    .needed(Need::Required)],
    in_workspace: false,
    operations: &["setDailyCheck"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("version show"),
    run: Run::InATerminal(
        "It decides whether the server connects to GitHub by itself, which is for a person to say.",
    ),
};

pub const UPDATE: Action = Action {
    name: "update",
    about: "Updates the instance to the newest version.",
    more: "Nobody can use Snowblocks for about a minute. If the update does not work, the version \
           from before comes back with all data.",
    arguments: &[Argument::flag("yes", "Do it without asking")],
    in_workspace: false,
    operations: &["startUpdate"],
    effect: Effect::CannotBeUndone,
    who: WHO,
    look: Some("version show"),
    run: Run::InATerminal(
        "It interrupts everyone who uses Snowblocks, also the agent that asks for it, so a person \
         has to start it.",
    ),
};

/// Both answer with everything that is known about the version.
async fn ask(work: &mut Work<'_>, id: &str) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.call(id, json!({ "actor": actor })).await
}
