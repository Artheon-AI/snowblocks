//! The group `address`: where people open the instance, and the domain that an administrator sets.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Need, Refusal, Run};
use crate::outcome::Outcome;
use crate::work::Work;

const WHO: &str = "Only an instance administrator can change the domain.";

pub const GROUP: Group = Group {
    name: "address",
    about: "Shows where people open the instance, and sets its own domain.",
    actions: &[SHOW, USE, REMOVE],
    refusals: &[
        Refusal {
            reason: "invalid_domain",
            message: "This is no domain, so nothing was changed.",
            next: "Give one such as crm.example.com.",
        },
        Refusal {
            reason: "domain_unproven",
            message: "This domain does not lead to this instance, so nothing was changed.",
            next: "Correct its record at your domain provider, then run it again.",
        },
        Refusal {
            reason: "domain_needs_ip",
            message: "Only an instance at an IP address can have a domain beside it, so nothing \
                      was changed.",
            next: "The operator chooses the address of this one, with SNOWBLOCKS_PUBLIC_ORIGIN.",
        },
        Refusal {
            reason: "domain_changed",
            message: "Someone set another domain meanwhile, so nothing was changed.",
            next: "Run it again to remove that one.",
        },
    ],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows the address of the server and the domain.",
    more: "If there is no address, only the machine that runs the instance can open it.",
    arguments: &[],
    in_workspace: false,
    operations: &["getAddress"],
    effect: Effect::Reads,
    who: "Only someone who is signed in can see this.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(show(work))),
};

pub const USE: Action = Action {
    name: "use",
    about: "Uses a domain beside the address of the server.",
    more: "First add an A record for it at your domain provider, with the IP address of the \
           server. The server answers at both, and new links lead to the domain.",
    arguments: &[
        Argument::text("domain", "DOMAIN", "Such as crm.example.com").needed(Need::Required),
    ],
    in_workspace: false,
    operations: &["checkDomain", "setDomain"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("address show"),
    run: Run::InATerminal(
        "Someone has to open the domain from outside to prove that it leads here, and the server \
         connects to nothing by itself.",
    ),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Stops using the domain. The address of the server still works.",
    more: "Whoever comes through the domain, person or agent, has to use the address of the \
           server from then on, and to sign in or connect there.",
    arguments: &[],
    in_workspace: false,
    operations: &["removeDomain"],
    effect: Effect::Removes,
    who: WHO,
    look: Some("address show"),
    run: Run::Everywhere(|work| Box::pin(remove(work))),
};

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.call("getAddress", actor).await
}

/// The addresses before a change.
///
/// # Errors
/// Gives the refusal, or says that nothing was changed.
pub async fn known(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("getAddress", actor).await
}

async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let before = known(work).await?;
    if !before["domain"].is_null() {
        let seen = json!({ "domain": before["domain"] });
        work.call("removeDomain", seen).await?;
    }
    Ok(json!({ "domain": null, "was": before["domain"], "address": before["address"] }))
}
