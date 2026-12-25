//! The group `member` in a terminal.
use clap::Arg;
use clap::builder::PossibleValuesParser;
use serde_json::Value;
use snowblocks_actions::member as shared;

use crate::ask::text;
use crate::client::options;
use crate::lookup::one;
use crate::outcome::Problem;
use crate::output::Here;
use crate::person::{about, called};
use crate::table::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::words::{role_name, time, with_article};

pub(crate) const GROUP: Group = Group {
    name: shared::GROUP.name,
    about: shared::GROUP.about,
    commands: &[
        Entry::of(&shared::LIST, "", Vec::new, listed),
        Entry::of(
            &shared::ROLE,
            "Example:\n  NAME member role nora admin",
            || options(&shared::ROLE, &["member", "role"]),
            changed,
        ),
        Entry::of(
            &shared::REMOVE,
            "In a terminal it asks for the name of the member. Elsewhere, give the \
             name with --confirm:\n  \
             NAME member remove nora --confirm nora",
            || options(&shared::REMOVE, &["member"]),
            removed,
        ),
    ],
    refusals: shared::GROUP.refusals,
};

// Until invitations and workspaces have moved as well.
pub(crate) use shared::{CHANGED, ROLES};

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
