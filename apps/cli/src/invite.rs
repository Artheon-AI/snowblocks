//! The group `invite`: links that let someone join a workspace.
//!
//! A link is `https://…/join#INSTANCE.SECRET`, as the app makes and reads it. Whoever makes one
//! draws the secret and is the only one who ever sees it, so a lost answer loses the link too.
use clap::Arg;
use serde_json::{Value, json};

use crate::ask::{Wanted, text};
use crate::lookup::{is_id, one};
use crate::meaning::once;
use crate::member::role;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text};
use crate::work::{Place, Work, role_name, with_article};

const MANAGERS: &str = "Admins can invite Editors and Viewers, and only the Owner can invite \
                        Admins.";
/// So much of an ID is enough to name an invitation.
const SHORT: usize = 8;

pub(crate) const GROUP: Group = Group {
    name: "invite",
    about: "Invites people to a workspace with a link, and joins one.",
    commands: &[
        Entry {
            name: "create",
            about: "Makes a link that lets one person join.",
            help: "It works once, for 7 days, and is shown only now. Whoever has it can join, so \
                   send it to nobody else.\n\n\
                   Example:\n  NAME invite create editor",
            operations: &["createInvitation"],
            who: MANAGERS,
            look: Some("invite list"),
            options: || vec![role("The role they get")],
            run: |work| Box::pin(create(work)),
            text: created,
        },
        Entry {
            name: "list",
            about: "Lists the open invitations and those that ended in the last week.",
            help: "Nobody can see a link again. invite renew makes a new one.",
            operations: &["listInvitations"],
            who: "Only the Owner and Admins of a workspace can see its invitations.",
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            name: "renew",
            about: "Makes a new link for an invitation and stops the one before.",
            help: "It has the same role and works for 7 days from now.",
            operations: &["replaceInvitation"],
            who: MANAGERS,
            look: Some("invite list"),
            options: || vec![which()],
            run: |work| Box::pin(renew(work)),
            text: renewed,
        },
        Entry {
            name: "revoke",
            about: "Stops the link of an invitation.",
            help: "Whoever joined with it already stays a member.",
            operations: &["revokeInvitation"],
            who: MANAGERS,
            look: Some("invite list"),
            options: || vec![which()],
            run: |work| Box::pin(revoke(work)),
            text: revoked,
        },
        Entry {
            name: "accept",
            about: "Joins a workspace with a link that someone sent you.",
            help: "In a terminal it asks for the link. Elsewhere, write the link to standard \
                   input and add a dash:\n  \
                   NAME invite accept - < FILE\n\n\
                   Someone without an account opens the link in a browser or in the app.",
            operations: &["acceptInvitation"],
            who: "Only someone with an account can accept an invitation here.",
            look: Some("workspace list"),
            // Its name keeps it out of the record, also when someone types the link here.
            options: || {
                let link = Arg::new("secret").value_name("-");
                vec![link.help("Read the link from standard input")]
            },
            run: |work| Box::pin(accept(work)),
            text: accepted,
        },
    ],
    refusals: &[
        Refusal {
            reason: "access_changed",
            message: "This invitation was used or renewed meanwhile, so nothing was changed.",
            next: "Look at the invitations again, then decide.",
        },
        Refusal {
            reason: "invitation_limit",
            message: "This workspace has 50 open invitations, and there cannot be more.",
            next: "Revoke one that nobody needs, then run it again.",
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

fn which() -> Arg {
    let arg = Arg::new("invitation").value_name("ID").required(true);
    arg.help("The start of its ID, as invite list shows it, or all of it")
}

async fn create(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    let values = json!({ "role": work.text("role") });
    made(work, "createInvitation", &place, &known, values).await
}

async fn renew(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let known = work.find("listInvitations", &place).await?;
    let id = invitation(&known, work)?["id"].clone();
    let values = json!({ "invitation_id": id });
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
    let invitation = work.call(operation, values).await.map_err(|outcome| {
        let Outcome::Unknown(problem) = outcome else {
            return outcome;
        };
        // Sending the same again needs the secret, which nobody has seen.
        let next =
            "If there is a new one, invite renew gives you its link. Otherwise run it again.";
        Outcome::Unknown(Problem::new(problem.error, problem.message, next))
    })?;
    let instance = text(&place.context["actor"]["instance_id"]);
    let link = format!("{}#{instance}.{secret}", text(&known["join_address"]));
    Ok(json!({ "workspace": place.shown, "invitation": invitation, "link": link }))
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
    let given = work.secret(&Wanted {
        option: "secret",
        what: "invitation link",
        how: Wanted::HOW,
        example: "invite accept -".to_owned(),
    })?;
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
        let next = link.address.map_or_else(
            || "Run it with the address of that instance in --on.".to_owned(),
            |address| format!("The link leads to {address}. Name that instance with --on."),
        );
        let message = "This invitation belongs to another instance, so nothing was sent.";
        return Err(Problem::new("other_instance", message, next).into());
    }
    let values = json!({ "secret": link.secret });
    work.call("acceptInvitation", values).await
}

/// What an invitation link says.
#[derive(Debug, PartialEq)]
struct Link {
    /// Whoever wrote the link chose it, so it is only shown.
    address: Option<String>,
    instance: String,
    secret: String,
}

impl Link {
    /// The first link in what someone pasted, which can be a whole message. The code has a fixed
    /// length, so whatever follows is left out.
    fn read(given: &str) -> Option<Self> {
        const PAGE: &str = "/join#";
        given.match_indices(PAGE).find_map(|(at, _)| {
            let code = given.get(at + PAGE.len()..)?;
            let (instance, secret) = (code.get(..36)?, code.get(37..69)?);
            let whole = is_id(instance)
                && code.get(36..37) == Some(".")
                && secret.bytes().all(|byte| byte.is_ascii_hexdigit());
            let before = given[..at]
                .split_whitespace()
                .next_back()
                .unwrap_or_default();
            let start = before.rfind("https://").or_else(|| before.rfind("http://"));
            whole.then(|| Self {
                address: start.map(|start| before[start..].to_owned()),
                instance: instance.to_lowercase(),
                secret: secret.to_lowercase(),
            })
        })
    }
}

/// The one invitation that was named, by the start of its ID or all of it.
fn invitation(known: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let all = known["invitations"].as_array().into_iter().flatten();
    let all: Vec<_> = all
        .map(|one| {
            json!({
                "id": one["invitation_id"], "name": short(one), "invited_as": one["role"],
                "about": about(one),
            })
        })
        .collect();
    let wanted = work.text("invitation").unwrap_or_default().to_lowercase();
    one("invitation", &wanted, &all, "id", "name")
}

fn short(invitation: &Value) -> &str {
    let id = text(&invitation["invitation_id"]);
    id.get(..SHORT).unwrap_or(id)
}

/// `2030-01-31T09:30:00.000Z` for people.
pub(crate) fn time(at: &str) -> String {
    match (at.get(..10), at.get(11..16)) {
        (Some(day), Some(time)) => format!("{day} {time} UTC"),
        _ => at.to_owned(),
    }
}

fn about(invitation: &Value) -> String {
    let field = |name: &str| text(&invitation[name]);
    let maker = field("invited_by");
    let state = match field("state") {
        "accepted" => format!(
            "accepted by {}",
            invitation["accepted_by"].as_str().unwrap_or("someone")
        ),
        "suspended" => format!("does not work, because {maker} cannot invite this role now"),
        "pending" => format!("works until {}", time(field("expires_at"))),
        ended => ended.to_owned(),
    };
    format!("{} from {maker}, {state}", role_name(field("role")))
}

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["invitations"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let count = match all.len() {
        0 => "no invitations".to_owned(),
        1 => "1 invitation".to_owned(),
        many => format!("{many} invitations"),
    };
    let rows: Vec<_> = all
        .iter()
        .map(|one| Row::new(short(one), &about(one)))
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
    link(&format!("Invited {role} to {workspace}"), answer, here)
}

fn renewed(answer: &Value, here: &Here) -> Text {
    let role = with_article(text(&answer["invitation"]["role"]));
    let workspace = text(&answer["workspace"]["name"]);
    let done = format!("Renewed the invitation for {role} to {workspace}. The link before stopped");
    link(&done, answer, here)
}

fn link(done: &str, answer: &Value, here: &Here) -> Text {
    let link = text(&answer["link"]);
    let until = time(text(&answer["invitation"]["expires_at"]));
    let made = Text::done(done).address(link).line(&format!(
        "It works once, until {until}. Send it only to the person you invite."
    ));
    for_whom(made, link).next(&here.command("invite list"))
}

/// Say so if nobody else can open a link.
pub(crate) fn for_whom(made: Text, link: &str) -> Text {
    let local = link.split_once("://").is_some_and(|(scheme, rest)| {
        let authority = rest.split('/').next().unwrap_or_default();
        snowblocks_local::is_local_authority(scheme, authority)
    });
    if local {
        made.line("Only this machine can open it, because the instance has no other address.")
    } else {
        made
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_is_found_in_a_message() {
        let (id, secret) = ("0b9d7c1e-1111-4222-8333-444455556666", "ab".repeat(16));
        let link = format!("https://blocks.example.com/join#{id}.{secret}");
        let found = |text: &str| Link::read(text);
        let expected = |address: Option<&str>| {
            Some(Link {
                address: address.map(str::to_owned),
                instance: id.to_owned(),
                secret: secret.clone(),
            })
        };
        let whole = expected(Some("https://blocks.example.com"));
        assert_eq!(found(&link), whole);
        assert_eq!(
            found(
                &link
                    .to_uppercase()
                    .replace("HTTPS", "https")
                    .replace("JOIN", "join")
            ),
            { expected(Some("https://BLOCKS.EXAMPLE.COM")) }
        );
        assert_eq!(found(&format!("Hi,\njoin here: <{link}>.\nNora")), whole);
        assert_eq!(
            found(&format!("https://x.example/join# or {link}Nora")),
            whole
        );
        assert_eq!(found(&format!("/join#{id}.{secret}")), expected(None));
        for wrong in [
            "",
            "https://blocks.example.com/join",
            &link[..link.len() - 1],
            &link.replace('.', "-"),
            &link.replace("/join", "/reset"),
        ] {
            assert_eq!(found(wrong), None, "{wrong}");
        }
        // A cut inside a letter of several bytes.
        assert_eq!(found(&format!("/join#{}é", &id[..35])), None);
    }

    #[test]
    fn an_invitation_says_what_it_is_worth() {
        let mut one = json!({
            "role": "editor", "invited_by": "nora", "state": "pending",
            "expires_at": "2030-01-31T09:30:00.000Z", "accepted_by": null,
        });
        assert_eq!(
            about(&one),
            "Editor from nora, works until 2030-01-31 09:30 UTC"
        );
        for (state, text) in [
            ("accepted", "Editor from nora, accepted by someone"),
            ("revoked", "Editor from nora, revoked"),
            ("expired", "Editor from nora, expired"),
            (
                "suspended",
                "Editor from nora, does not work, because nora cannot invite this role now",
            ),
        ] {
            one["state"] = state.into();
            assert_eq!(about(&one), text);
        }
    }
}
