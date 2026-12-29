//! The group `member` in a terminal.
use serde_json::Value;
use snowblocks_actions::member as shared;

use crate::ask::text;
use crate::output::Here;
use crate::person::{about, called};
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::words::{role_name, time, with_article};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME invite create brings in somebody new. NAME admin add makes someone an \
           administrator of the whole instance, which is more than an Admin of one workspace.",
    commands: &[
        Entry::of(&shared::LIST, "", &[], listed),
        Entry::of(
            &shared::ROLE,
            "An Admin manages blocks, invitations, Editors and Viewers here, and is no \
             administrator \
             of the instance. NAME workspace transfer makes someone the Owner.\n\n\
             Example:\n  NAME member role nora admin",
            &["member", "role"],
            changed,
        ),
        Entry::of(
            &shared::REMOVE,
            "In a terminal it asks for the name of the member. Elsewhere, give the \
             name with --confirm:\n  \
             NAME member remove nora --confirm nora",
            &["member"],
            removed,
        ),
    ],
};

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
            let more = format!("{}, {role}", text(&member["email"]));
            Row::new(text(&member["username"]), &about(member, &more))
        })
        .collect();
    let list = Text::title(
        text(&answer["workspace"]["name"]),
        &counted(team.len(), "member"),
    )
    .rows(&rows);
    let me = team.iter().find(|member| member["current"] == true);
    if !me.is_some_and(|me| ["owner", "admin"].contains(&text(&me["role"]))) {
        return list;
    }
    let next = if team.len() > 1 {
        "member role MEMBER ROLE"
    } else {
        "invite create ROLE"
    };
    list.next(&here.command(next))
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
