//! The group `invite`: links that let someone join a workspace.
//!
//! A link is `https://…/join#INSTANCE.SECRET`, as in `link.rs`.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::link::{Link, link, only_here, unseen};
use crate::lookup::{one, short};
use crate::meaning::once;
use crate::member::role;
use crate::outcome::{Outcome, Problem};
use crate::person::called;
use crate::text;
use crate::words::{role_name, time};
use crate::work::{Place, Work};

const MANAGERS: &str = "Admins can invite Editors and Viewers, and only the Owner can invite \
                        Admins.";

pub const GROUP: Group = Group {
    name: "invite",
    about: "Invites people to a workspace with a link, and joins one.",
    actions: &[CREATE, LIST, RENEW, REVOKE, ACCEPT],
    refusals: &[
        Refusal {
            reason: "access_changed",
            message: "This invitation was already used or renewed, so nothing was changed.",
            next: "{invite list} says which. Whoever joined with it stays until {member remove}.",
        },
        Refusal {
            reason: "invitation_limit",
            message: "This workspace has 50 open invitations, and there cannot be more.",
            next: "Stop one that nobody needs with {invite revoke}, then run it again.",
        },
        Refusal {
            reason: "invitation_unknown",
            message: "This invitation link does not work here.",
            next: "Part of it may be missing. Copy the whole link, or ask for a new one.",
        },
        Refusal {
            reason: "invitation_used",
            message: "This invitation was already used.",
            next: "If that was you with another account, use that one. Otherwise ask for a new \
                   link.",
        },
        Refusal {
            reason: "invitation_revoked",
            message: "This invitation was withdrawn.",
            next: "Ask for a new link if you still need one.",
        },
        Refusal {
            reason: "invitation_replaced",
            message: "This invitation was replaced by a newer one.",
            next: "Use the latest link that you were sent.",
        },
        Refusal {
            reason: "invitation_expired",
            message: "This invitation has expired.",
            next: "Ask for a new link.",
        },
    ],
};

pub const CREATE: Action = Action {
    name: "create",
    about: "Makes a link that lets one person join.",
    more: "It works once, for 7 days, and is shown only now. Whoever has it can join, so send it \
           to nobody else.",
    arguments: &[role("The role they get")],
    in_workspace: true,
    operations: &["createInvitation"],
    effect: Effect::LetsIn,
    who: MANAGERS,
    look: Some("invite list"),
    run: Run::Everywhere(|work| Box::pin(create(work))),
};

pub const LIST: Action = Action {
    name: "list",
    about: "Lists the open invitations and those that ended in the last week.",
    more: "It says who made each, who joined with it, and until when it works.",
    arguments: &[],
    in_workspace: true,
    operations: &["listInvitations"],
    effect: Effect::Reads,
    who: "Only the Owner and Admins of a workspace can see its invitations.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const RENEW: Action = Action {
    name: "renew",
    about: "Makes a new link for an invitation and stops the earlier one.",
    more: "It has the same role and works for 7 days from now.",
    arguments: &[INVITATION],
    in_workspace: true,
    operations: &["replaceInvitation"],
    effect: Effect::LetsIn,
    who: MANAGERS,
    look: Some("invite list"),
    run: Run::Everywhere(|work| Box::pin(renew(work))),
};

pub const REVOKE: Action = Action {
    name: "revoke",
    about: "Stops the link of an invitation.",
    more: "Whoever joined with it already stays a member.",
    arguments: &[INVITATION],
    in_workspace: true,
    operations: &["revokeInvitation"],
    effect: Effect::Removes,
    who: MANAGERS,
    look: Some("invite list"),
    run: Run::Everywhere(|work| Box::pin(revoke(work))),
};

pub const ACCEPT: Action = Action {
    name: "accept",
    about: "Joins a workspace with a link that someone sent you.",
    more: "You get the role that the link was made for.",
    // Its name keeps it out of every record.
    arguments: &[Argument::new(
        "link",
        "LINK",
        Kind::Secret,
        "The whole link, also what stands behind its #",
    )
    .needed(Need::Required)],
    in_workspace: false,
    operations: &["acceptInvitation"],
    effect: Effect::Changes,
    who: "Only someone with an account can accept an invitation here.",
    look: Some("workspace list"),
    run: Run::Everywhere(|work| Box::pin(accept(work))),
};

const INVITATION: Argument = Argument::text(
    "invitation",
    "ID",
    "Its ID, or the first 8 characters of it",
)
.needed(Need::Required);

async fn create(work: &mut Work<'_>) -> Result<Value, Outcome> {
    work.gives(work.text("role").unwrap_or_default(), "invite create")?;
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    let values = json!({ "role": work.text("role") });
    made(work, "createInvitation", &place, &known, values).await
}

async fn renew(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    let found = invitation(&known, work)?;
    work.gives(text(&found["invited_as"]), "invite renew")?;
    let values = json!({ "invitation_id": found["id"] });
    made(work, "replaceInvitation", &place, &known, values).await
}

/// Draw a secret, have an invitation made for it and put both into a link.
async fn made(
    work: &mut Work<'_>,
    operation: &str,
    place: &Place,
    known: &Value,
    mut values: Value,
) -> Result<Value, Outcome> {
    let secret = once()?;
    values["workspace"] = place.context.clone();
    values["secret"] = secret.as_str().into();
    let next = "If there is a new one, {invite renew} gives you its link. Otherwise run it again.";
    let invitation = work.call(operation, values).await;
    let invitation = invitation.map_err(|outcome| unseen(outcome, &work.said(next)))?;
    let instance_id = &place.context["actor"]["instance_id"];
    let link = link(&known["join_address"], instance_id, &secret);
    let mut answer = json!({ "workspace": place.shown, "invitation": invitation, "link": link });
    if let Some(next) = only_here(&link) {
        answer["next"] = next.into();
    }
    Ok(answer)
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    Ok(json!({ "workspace": place.shown, "invitations": known["invitations"] }))
}

async fn revoke(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    let found = invitation(&known, work)?;
    let values = json!({ "workspace": place.context, "invitation_id": found["id"] });
    work.call("revokeInvitation", values).await?;
    let revoked = json!({ "invitation_id": found["id"], "role": found["invited_as"] });
    Ok(json!({ "workspace": place.shown, "revoked": revoked }))
}

async fn accept(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let given = work.secret("link", "invitation link")?;
    let Some(link) = Link::read(&given) else {
        return Err(Problem::new(
            "no_link",
            "There is no invitation link in this text.",
            "Copy the whole link. It has /join# in it, and a long code after that.",
        )
        .into());
    };
    // The secret goes to no other instance than the one that it belongs to.
    if work.actor().await?["instance_id"] != link.instance.as_str() {
        let message = "This invitation belongs to another instance, so nothing was sent.";
        let next = work.elsewhere(link.address.as_deref());
        return Err(Problem::new("other_instance", message, next).into());
    }
    let values = json!({ "secret": link.secret });
    work.call("acceptInvitation", values).await
}

/// The one invitation that was named, by the start of its ID or all of it.
fn invitation(known: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let all = known["invitations"].as_array().into_iter().flatten();
    let all: Vec<_> = all
        .map(|one| {
            json!({
                "id": one["invitation_id"], "name": short(&one["invitation_id"]), "invited_as": one["role"],
                "about": about(one),
            })
        })
        .collect();
    let wanted = work.text("invitation").unwrap_or_default().to_lowercase();
    one("invitation", &wanted, &all, "id", "name")
}

/// What a list says beside its ID.
pub fn about(invitation: &Value) -> String {
    let field = |name: &str| text(&invitation[name]);
    let maker = called(&invitation["invited_by"]);
    let state = match field("state") {
        "accepted" => format!("accepted by {}", called(&invitation["accepted_by"])),
        "suspended" => format!("does not work, because {maker} cannot invite this role now"),
        "pending" => format!("works until {}", time(field("expires_at"))),
        ended => ended.to_owned(),
    };
    format!("{} from {maker}, {state}", role_name(field("role")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_invitation_says_what_it_is_worth() {
        let mut one = json!({
            "role": "editor", "state": "pending", "expires_at": "2030-01-31T09:30:00.000Z",
            "invited_by": { "username": "nora", "name": "Nora Berg" },
            "accepted_by": { "username": "felix", "name": "felix" },
        });
        assert_eq!(
            about(&one),
            "Editor from Nora Berg (nora), works until 2030-01-31 09:30 UTC"
        );
        for (state, text) in [
            (
                "accepted",
                "Editor from Nora Berg (nora), accepted by felix",
            ),
            ("revoked", "Editor from Nora Berg (nora), revoked"),
            ("expired", "Editor from Nora Berg (nora), expired"),
            (
                "suspended",
                "Editor from Nora Berg (nora), does not work, because Nora Berg (nora) cannot \
                 invite this role now",
            ),
        ] {
            one["state"] = state.into();
            assert_eq!(about(&one), text);
        }
    }
}
