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
        Entry::of(
            &shared::LIST,
            "Count records and open tasks before or after a removal with NAME member list --records-of nora.",
            &[],
            listed,
        ),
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
             NAME member remove nora --records-to mara --confirm nora\n\n\
             Access ends first. Run the same command to finish a handover or give someone the \
             records of a person who left earlier. Finished tasks and records in the trash stay \
             with them. Won and lost deals go over too. The history keeps who owned them before.",
            &["member"],
            removed,
        )
        .with(crate::job::options)
        .by(|work| Box::pin(crate::job::follow(work))),
    ],
};

fn listed(answer: &Value, here: &Here) -> Text {
    if answer["counts"].is_object() {
        let how_many = total(&answer["counts"]);
        return Text::title(
            &called(&answer["person"]),
            &format!("{how_many} records and open tasks"),
        );
    }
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
    let left = answer["left_with_records"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let list = if let [first, ..] = left {
        let rows: Vec<_> = left
            .iter()
            .map(|one| {
                let how_many = format!("{} records and open tasks", total(&one["counts"]));
                Row::new(text(&one["username"]), &about(one, &how_many))
            })
            .collect();
        let name = text(&first["username"]);
        list.line("Left, and nobody took these over:")
            .rows(&rows)
            .line(&format!(
                "Hand them over with {}",
                here.command(&format!("member remove {name} --records-to me"))
            ))
    } else {
        list
    };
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
    if answer["handover"].is_object() {
        return crate::job::shown(answer, here);
    }
    let name = called(&answer["removed"]);
    let workspace = text(&answer["workspace"]["name"]);
    let mut done = if answer["already_left"] == true {
        Text::done(&format!("{name} had already left {workspace}"))
    } else {
        Text::done(&format!("{name} has no access to {workspace} any more"))
    };
    let left = total(&answer["left"]);
    if answer["records_to"].is_object() {
        let moved = total(&answer["moved"]);
        let to = called(&answer["records_to"]);
        done = done.line(&format!(
            "{moved} records and open tasks went to {to}. {left} left."
        ));
    } else {
        done = done.line(&format!(
            "{left} records and open tasks stayed with {name}."
        ));
    }
    if let Some(command) = answer["next_command"].as_str() {
        return done
            .line("This gives them to you. Write another member instead of me to choose somebody else")
            .command(command);
    }
    done.next(&here.command("member list"))
}

fn total(counts: &Value) -> u64 {
    counts
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(Value::as_u64)
        .sum()
}
