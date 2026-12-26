//! The group `member`: who belongs to a workspace, and what they may do there.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::client::Risk;
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::person::called;
use crate::text;
use crate::work::Work;

const MANAGERS: &str = "The Owner can change and remove everyone else in a workspace. Admins can \
                        do that with Editors and Viewers.";
/// Those that someone can be given. A workspace is handed over to make someone its Owner.
pub const ROLES: [&str; 3] = [ADMIN, "editor", "viewer"];
/// The one that no agent gives. See `Work::gives`.
pub const ADMIN: &str = "admin";

pub const CHANGED: Refusal = Refusal {
    reason: "access_changed",
    message: "This member left or has another role by now, so nothing was changed.",
    next: "Look at the members again with {member list}, then decide.",
};

pub const GROUP: Group = Group {
    name: "member",
    about: "Lists the members of a workspace, changes their roles and removes them.",
    actions: &[LIST, ROLE, REMOVE],
    refusals: &[CHANGED],
};

pub const LIST: Action = Action {
    name: "list",
    about: "Lists who belongs to a workspace.",
    more: "In JSON, assignable_roles are the roles that you can give someone. Without any, you \
           can neither change their role nor remove them.",
    arguments: &[],
    in_workspace: true,
    operations: &["listMembers"],
    effect: Effect::Reads,
    who: "Only the Owner and Admins of a workspace can see who is in it.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const ROLE: Action = Action {
    name: "role",
    about: "Gives a member another role.",
    more: "It counts at once. An Admin manages blocks, invitations, Editors and Viewers here, and \
           is no administrator of the instance. To make someone the Owner: {workspace transfer}.",
    arguments: &[MEMBER, role("Their new role")],
    in_workspace: true,
    operations: &["changeMemberRole"],
    effect: Effect::LetsIn,
    who: MANAGERS,
    look: Some("member list"),
    run: Run::Everywhere(|work| Box::pin(change(work))),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Removes a member from a workspace.",
    more: "They lose access at once, and need a new invitation to come back. Their rail and their \
           personal blocks there are deleted. Their account and the blocks that everyone has \
           stay.",
    arguments: &[MEMBER],
    in_workspace: true,
    operations: &["removeMember"],
    effect: Effect::CannotBeUndone,
    who: MANAGERS,
    look: Some("member list"),
    run: Run::Everywhere(|work| Box::pin(remove(work))),
};

pub(crate) const MEMBER: Argument =
    Argument::text("member", "MEMBER", "Their username or ID").needed(Need::Required);

pub(crate) const fn role(about: &'static str) -> Argument {
    Argument::new("role", "ROLE", Kind::Choice(&ROLES), about).needed(Need::Required)
}

/// The one member that was named, in the answer to `listMembers`.
pub(crate) fn named(team: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let known = team.as_array().map_or(&[][..], Vec::as_slice);
    let wanted = work.text("member").unwrap_or_default();
    one("member", wanted, known, "membership_id", "username")
}

/// Everyone but the person who asks.
pub(crate) fn others(team: &Value) -> Vec<String> {
    let all = team.as_array().into_iter().flatten();
    all.filter(|member| member["current"] != true)
        .map(called)
        .collect()
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    Ok(json!({ "workspace": place.shown, "members": team }))
}

/// Someone as an answer shows them.
fn shown(member: &Value, role: &Value) -> Value {
    json!({
        "membership_id": member["membership_id"], "username": member["username"],
        "name": member["name"], "role": role,
    })
}

async fn change(work: &mut Work<'_>) -> Result<Value, Outcome> {
    work.gives(work.text("role").unwrap_or_default(), "member role")?;
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    let member = named(&team, work)?;
    let to = Value::from(work.text("role"));
    let values = json!({
        "workspace": place.context, "membership_id": member["membership_id"],
        "from": member["role"], "to": to,
    });
    work.call("changeMemberRole", values).await?;
    Ok(json!({
        "workspace": place.shown,
        "member": shown(&member, &to),
        "was": { "role": member["role"] },
    }))
}

async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    let member = named(&team, work)?;
    let name = text(&member["username"]);
    if !work.confirms(name) {
        // The instance says whom this person manages.
        if member["assignable_roles"]
            .as_array()
            .is_none_or(Vec::is_empty)
        {
            work.only(&[], &place, MANAGERS)?;
        }
        work.ask(&Risk {
            happens: format!(
                "{} loses access to {} at once. Their account stays, and they need a new \
                 invitation to come back.",
                called(&member),
                text(&place.shown["name"])
            ),
            name,
            command: "member remove",
            what: name,
        })?;
    }
    let values = json!({
        "workspace": place.context, "membership_id": member["membership_id"],
    });
    work.call("removeMember", values).await?;
    Ok(json!({ "workspace": place.shown, "removed": shown(&member, &member["role"]) }))
}
