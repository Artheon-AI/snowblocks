//! The group `invite` in a terminal.
use serde_json::Value;
use snowblocks_actions::invite::{self as shared, about};

use crate::ask::text;
use crate::client::options;
use crate::link::for_whom;
use crate::lookup::short;
use crate::output::Here;
use crate::table::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::words::{time, with_article};

pub(crate) const GROUP: Group = Group {
    name: shared::GROUP.name,
    about: shared::GROUP.about,
    commands: &[
        Entry::of(
            &shared::CREATE,
            "Example:\n  NAME invite create editor",
            || options(&shared::CREATE, &["role"]),
            created,
        ),
        Entry::of(
            &shared::LIST,
            "Nobody can see a link again. invite renew makes a new one.",
            Vec::new,
            listed,
        ),
        Entry::of(
            &shared::RENEW,
            "",
            || options(&shared::RENEW, &["invitation"]),
            renewed,
        ),
        Entry::of(
            &shared::REVOKE,
            "",
            || options(&shared::REVOKE, &["invitation"]),
            revoked,
        ),
        Entry::of(
            &shared::ACCEPT,
            "In a terminal it asks for the link. Elsewhere, write the link to standard \
             input and add a dash:\n  \
             NAME invite accept - < FILE\n\n\
             Someone without an account opens the link in a browser or in the app.",
            || options(&shared::ACCEPT, &["link"]),
            accepted,
        ),
    ],
    refusals: shared::GROUP.refusals,
};

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["invitations"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let count = match all.len() {
        0 => "no invitations".to_owned(),
        many => counted(many, "invitation"),
    };
    let rows: Vec<_> = all
        .iter()
        .map(|one| Row::new(short(&one["invitation_id"]), &about(one)))
        .collect();
    let next = if all.iter().any(|one| one["manageable"] == true) {
        "invite renew ID"
    } else {
        "invite create ROLE"
    };
    Text::title(text(&answer["workspace"]["name"]), &count)
        .rows(&rows)
        .next(&here.command(next))
}

fn created(answer: &Value, here: &Here) -> Text {
    let role = with_article(text(&answer["invitation"]["role"]));
    let workspace = text(&answer["workspace"]["name"]);
    with_link(&format!("Invited {role} to {workspace}"), answer, here)
}

fn renewed(answer: &Value, here: &Here) -> Text {
    let role = with_article(text(&answer["invitation"]["role"]));
    let workspace = text(&answer["workspace"]["name"]);
    let done = format!(
        "Renewed the invitation for {role} to {workspace}. The earlier link stopped working"
    );
    with_link(&done, answer, here)
}

fn with_link(done: &str, answer: &Value, here: &Here) -> Text {
    let link = text(&answer["link"]);
    let until = time(text(&answer["invitation"]["expires_at"]));
    let made = Text::done(done).address(link).line(&format!(
        "It works once, until {until}. Send it only to the person you invite."
    ));
    for_whom(made, link).next(&here.command("invite list"))
}

fn revoked(answer: &Value, here: &Here) -> Text {
    let role = with_article(text(&answer["revoked"]["role"]));
    let workspace = text(&answer["workspace"]["name"]);
    Text::done(&format!("Revoked the invitation for {role} to {workspace}"))
        .next(&here.command("invite list"))
}

fn accepted(answer: &Value, here: &Here) -> Text {
    let workspace = &answer["workspace"];
    let (name, role) = (
        text(&workspace["name"]),
        with_article(text(&workspace["role"])),
    );
    let text = if answer["joined"] == true {
        Text::done(&format!("Joined {name} as {role}"))
    } else {
        Text::done(&format!("You are {role} in {name} already"))
            .line("The invitation still works for someone else.")
    };
    text.next(&here.command_in(name, "block list"))
}
