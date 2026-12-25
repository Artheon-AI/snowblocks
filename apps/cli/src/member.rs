//! The group `member`: who belongs to a workspace, and what they may do there.
use clap::Arg;
use clap::builder::PossibleValuesParser;
use serde_json::{Value, json};

use crate::ask::{Risk, text};
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::person::{about, called};
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text, counted, time};
use crate::work::{Work, role_name, with_article};

const MANAGERS: &str = "The Owner can change and remove everyone else in a workspace. Admins can \
                        do that with Editors and Viewers.";
/// Those that someone can be given. A workspace is handed over to make someone its Owner.
pub(crate) const ROLES: [&str; 3] = ["admin", "editor", "viewer"];

pub(crate) const CHANGED: Refusal = Refusal {
    reason: "access_changed",
    message: "This member left or has another role by now, so nothing was changed.",
    next: "Look at the members again, then decide.",
};

pub(crate) const GROUP: Group = Group {
    name: "member",
    about: "Lists the members of a workspace, changes their roles and removes them.",
    commands: &[
        Entry {
            action: None,
            name: "list",
            about: "Lists who belongs to a workspace.",
            help: "",
            operations: &["listMembers"],
            who: "Only the Owner and Admins of a workspace can see who is in it.",
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            action: None,
            name: "role",
            about: "Gives a member another role.",
            help: "It counts at once. An Admin manages blocks, invitations, Editors and Viewers.\n\n\
                   Example:\n  NAME member role nora admin",
            operations: &["changeMemberRole"],
            who: MANAGERS,
            look: Some("member list"),
            options: || vec![which(), role("Their new role")],
            run: |work| Box::pin(change(work)),
            text: changed,
        },
        Entry {
            action: None,
            name: "remove",
            about: "Removes a member from a workspace.",
            help: "In a terminal it asks for the name of the member. Elsewhere, give the \
                   name with --confirm:\n  \
                   NAME member remove nora --confirm nora",
            operations: &["removeMember"],
            who: MANAGERS,
            look: Some("member list"),
            options: || vec![which()],
            run: |work| Box::pin(remove(work)),
            text: removed,
        },
    ],
    refusals: &[CHANGED],
};

pub(crate) fn which() -> Arg {
    let arg = Arg::new("member").value_name("MEMBER").required(true);
    arg.help("Their username or ID")
}

pub(crate) fn role(help: &'static str) -> Arg {
    let arg = Arg::new("role").value_name("ROLE").required(true);
    arg.help(help)
        .value_parser(PossibleValuesParser::new(ROLES))
}

/// The one member with this name, in the answer to `listMembers`.
pub(crate) fn find(team: &Value, wanted: &str) -> Result<Value, Problem> {
    let known = team.as_array().map_or(&[][..], Vec::as_slice);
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
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    let member = find(&team, work.text("member").unwrap_or_default())?;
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
    let member = find(&team, work.text("member").unwrap_or_default())?;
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
            command: format!("member remove {name}"),
        })?;
    }
    let values = json!({
        "workspace": place.context, "membership_id": member["membership_id"],
    });
    work.call("removeMember", values).await?;
    Ok(json!({ "workspace": place.shown, "removed": shown(&member, &member["role"]) }))
}

fn listed(answer: &Value, here: &Here) -> Text {
    let team = answer["members"].as_array().map_or(&[][..], Vec::as_slice);
    let rows: Vec<_> = team
        .iter()
        .map(|member| {
            let mut role = role_name(text(&member["role"])).to_owned();
            if member["current"] == true {
                role.push_str(", you");
            }
            // It could have let another person in, so those who answer for the workspace see it.
            let reset = &member["password_reset"];
            if let Some(at) = reset["at"].as_str() {
                let how = if reset["by"].is_null() {
                    "on the machine that runs Snowblocks".to_owned()
                } else {
                    format!("with a link from {}", called(&reset["by"]))
                };
                role = format!("{role}, new password on {} {how}", time(at));
            }
            Row::new(text(&member["username"]), &about(member, &role))
        })
        .collect();
    let next = if team.len() > 1 {
        "member role MEMBER ROLE"
    } else {
        "invite create ROLE"
    };
    Text::title(
        text(&answer["workspace"]["name"]),
        &counted(team.len(), "member"),
    )
    .rows(&rows)
    .next(&here.command(next))
}

fn changed(answer: &Value, here: &Here) -> Text {
    let member = &answer["member"];
    let (name, role) = (called(member), text(&member["role"]));
    let workspace = text(&answer["workspace"]["name"]);
    Text::done(&format!(
        "{name} is {} in {workspace} now",
        with_article(role)
    ))
    .next(&here.command("member list"))
}

fn removed(answer: &Value, here: &Here) -> Text {
    let name = called(&answer["removed"]);
    let workspace = text(&answer["workspace"]["name"]);
    Text::done(&format!("{name} has no access to {workspace} any more"))
        .next(&here.command("member list"))
}
