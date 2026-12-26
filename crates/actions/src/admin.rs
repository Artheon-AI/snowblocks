//! The group `admin`: who administers the instance, and how they help someone who is locked out.
//!
//! A link is `https://…/reset#INSTANCE.SECRET`, as in `link.rs`.
use serde_json::{Value, json};

use crate::account::{OWN_PASSWORD, PASSWORD_FIRST, WRONG_PASSWORD};
use crate::action::{Action, Argument, Effect, Group, Need, Refusal, Run};
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::work::Work;

const WHO: &str = "Only an instance administrator can do this.";

pub const GROUP: Group = Group {
    name: "admin",
    about: "Lists all accounts, helps someone who is locked out, and says who administers the \
            instance.",
    actions: &[LIST, LINK, UNLINK, ADD, REMOVE],
    refusals: &[
        WRONG_PASSWORD,
        Refusal {
            reason: "last_administrator",
            message: "This is the only instance administrator, and one has to stay.",
            next: "Make someone else an administrator first.",
        },
        Refusal {
            reason: "access_changed",
            message: "Your password or this link changed meanwhile, so nothing was changed.",
            next: "Look at the accounts again with {admin list}, then decide.",
        },
    ],
};

pub const LIST: Action = Action {
    name: "list",
    about: "Lists every account of the instance.",
    more: "It says who administers the instance, and until when a link for a new password works \
           that someone was given. An administrator makes these links and other administrators in \
           the app, under Settings, Snowblocks instance.",
    arguments: &[],
    in_workspace: false,
    operations: &["listAccounts"],
    effect: Effect::Reads,
    who: "Only an instance administrator can see all accounts.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const LINK: Action = Action {
    name: "link",
    about: "Makes a link with which someone sets a new password.",
    more: "It works once, for 24 hours, and is shown only now. An earlier link stops working.",
    arguments: &[PERSON, OWN_PASSWORD],
    in_workspace: false,
    operations: &["makeResetLink"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("admin list"),
    run: Run::InATerminal(PASSWORD_FIRST),
};

pub const UNLINK: Action = Action {
    name: "unlink",
    about: "Stops the link that someone was given for a new password.",
    more: "Their password stays as it is.",
    arguments: &[PERSON],
    in_workspace: false,
    operations: &["cancelResetLink"],
    effect: Effect::Removes,
    who: WHO,
    look: Some("admin list"),
    run: Run::InATerminal(
        "Only people decide who can sign in as someone, and that includes stopping such a link.",
    ),
};

pub const ADD: Action = Action {
    name: "add",
    about: "Makes someone an instance administrator, with the same powers as you.",
    more: "They can then also remove you. Workspaces that they are not in stay closed to them.",
    arguments: &[PERSON, OWN_PASSWORD],
    in_workspace: false,
    operations: &["makeAdministrator"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("admin list"),
    run: Run::InATerminal(PASSWORD_FIRST),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Ends that someone is an instance administrator, also you yourself.",
    more: "Their account and workspaces stay. Links that they made for a new password stop \
           working. The last administrator cannot be removed.",
    arguments: &[PERSON, OWN_PASSWORD],
    in_workspace: false,
    operations: &["removeAdministrator"],
    effect: Effect::Removes,
    who: WHO,
    look: Some("admin list"),
    run: Run::InATerminal(PASSWORD_FIRST),
};

const PERSON: Argument =
    Argument::text("person", "PERSON", "Their username or ID").needed(Need::Required);

/// The answer to `listAccounts`. Before anyone types a password.
///
/// # Errors
/// Gives the refusal, or says that nothing was changed.
pub async fn accounts(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("listAccounts", actor).await
}

/// The one person that was named, in the answer to `listAccounts`.
///
/// # Errors
/// Names those that fit or come close, if there is not exactly one.
pub fn named(accounts: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let known = accounts["accounts"].as_array();
    let known = known.map_or(&[][..], Vec::as_slice);
    let wanted = work.text("person").unwrap_or_default();
    one("person", wanted, known, "account_id", "username")
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let me = work.actor().await?["account_id"].take();
    let mut accounts = accounts(work).await?["accounts"].take();
    for account in accounts.as_array_mut().into_iter().flatten() {
        account["current"] = (account["account_id"] == me).into();
    }
    Ok(json!({ "accounts": accounts }))
}
