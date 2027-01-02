//! The group `member`: who belongs to a workspace, and what they may do there.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::person::called;
use crate::work::{MEMBERS, Work};

mod removal;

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
    refusals: &[
        CHANGED,
        Refusal {
            reason: "recipient_unavailable",
            message: "The new owner must be another member who can edit records.",
            next: "Choose an Owner, Admin or Editor with {member list}.",
        },
    ],
};

pub const LIST: Action = Action {
    name: "list",
    about: "Lists who belongs to a workspace.",
    more: "In JSON, assignable_roles are the roles that you can give someone. Without any, you \
           cannot change or remove them.",
    arguments: &[Argument::text(
        "records_of",
        "MEMBER",
        "Count what they can hand over (managers only)",
    )],
    in_workspace: true,
    operations: &["listMembers", "countAssigned", "listLeft"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const ROLE: Action = Action {
    name: "role",
    about: "Gives a member another role.",
    more: "It counts at once.",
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
           stay. Records and open tasks stay with them unless you give {records_to}. Over 500 records start one job. Repeat after stopping to hand over the rest.",
    arguments: &[
        MEMBER,
        Argument::text(
            "records_to",
            "MEMBER",
            "New owner by username, ID or me. No Viewers",
        ),
    ],
    in_workspace: true,
    operations: &["removeMember", "handOverRecords"],
    effect: Effect::CannotBeUndone,
    who: MANAGERS,
    look: Some("member list"),
    run: Run::Everywhere(|work| Box::pin(removal::remove(work))),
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

fn all_of(team: &Value) -> impl Iterator<Item = &Value> {
    team.as_array().into_iter().flatten()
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
    if let Some(wanted) = work.text("records_of") {
        work.only(&["owner", "admin"], &place, MANAGERS)?;
        // The instance says whom this person manages.
        if removal::member(&team, wanted).is_ok_and(|one| one["assignable_roles"] == json!([])) {
            work.only(&[], &place, MANAGERS)?;
        }
        let assigned = removal::count(work, &place, &team, wanted, true).await?;
        return Ok(
            json!({"workspace":place.shown,"person":assigned["person"],"counts":assigned["counts"]}),
        );
    }
    let mut said = json!({ "workspace": place.shown, "members": team });
    let me = all_of(&said["members"]).find(|one| one["current"] == true);
    if me.is_some_and(|me| me["role"] == "owner" || me["role"] == ADMIN) {
        // Work that nobody took over is seen wherever somebody looks at the team.
        said["left_with_records"] = work.find("listLeft", &place).await?;
    }
    Ok(said)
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
