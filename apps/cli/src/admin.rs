//! The group `admin`: how an instance administrator helps someone who is locked out.
//!
//! A link is `https://…/reset#INSTANCE.SECRET`, as the app makes and reads it. Only whoever makes
//! one ever sees the secret, as with an invitation.
use clap::Arg;
use serde_json::{Value, json};

use crate::account::{WRONG_PASSWORD, password};
use crate::app::quoted;
use crate::ask::{Wanted, text};
use crate::invite::{for_whom, time};
use crate::lookup::one;
use crate::meaning::once;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text};
use crate::work::Work;

const HELPERS: &str = "Only an instance administrator can do this, and not for another one.";

pub(crate) const GROUP: Group = Group {
    name: "admin",
    about: "Lists all accounts and helps someone who is locked out. For administrators.",
    commands: &[
        Entry {
            name: "list",
            about: "Lists every account of the instance.",
            help: "",
            operations: &["listAccounts"],
            who: "Only an instance administrator can see all accounts.",
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            name: "link",
            about: "Makes a link with which someone sets a new password.",
            help: "It works once, for 24 hours, and is shown only now. A link from before stops \
                   working.\n\n\
                   In a terminal it asks for your own password. Elsewhere, write the password to \
                   standard input and add a dash:\n  \
                   NAME admin link mia - < FILE",
            operations: &["makeResetLink"],
            who: HELPERS,
            look: Some("admin list"),
            options: || vec![who(), password()],
            run: |work| Box::pin(link(work)),
            text: linked,
        },
        Entry {
            name: "unlink",
            about: "Stops the link that someone was given for a new password.",
            help: "Their password stays as it is.\n\nExample:\n  NAME admin unlink mia",
            operations: &["cancelResetLink"],
            who: HELPERS,
            look: Some("admin list"),
            options: || vec![who()],
            run: |work| Box::pin(unlink(work)),
            text: unlinked,
        },
    ],
    refusals: &[
        WRONG_PASSWORD,
        Refusal {
            reason: "access_changed",
            message: "Your password or this link changed meanwhile, so nothing was changed.",
            next: "Look at the accounts again, then decide.",
        },
    ],
};

fn who() -> Arg {
    let arg = Arg::new("person").value_name("PERSON").required(true);
    arg.help("Their username")
}

/// The answer to `listAccounts`, or its refusal. Before anyone types a password.
async fn accounts(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("listAccounts", actor).await
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let me = work.actor().await?["account_id"].take();
    let mut accounts = accounts(work).await?["accounts"].take();
    for account in accounts.as_array_mut().into_iter().flatten() {
        account["current"] = (account["account_id"] == me).into();
    }
    Ok(json!({ "accounts": accounts }))
}

/// The one person with this name whom an administrator can help.
fn find(accounts: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let known = accounts["accounts"].as_array();
    let known = known.map_or(&[][..], Vec::as_slice);
    let wanted = work.text("person").unwrap_or_default();
    let person = one("person", wanted, known, "account_id", "username")?;
    if person["instance_admin"] == true {
        let name = text(&person["username"]);
        return Err(Problem::new(
            "forbidden",
            format!("{name} is an instance administrator, and nobody can make a link for one."),
            "Whoever runs the machine with Snowblocks can set a new password for them there.",
        ));
    }
    Ok(person)
}

/// Someone as an answer shows them.
fn shown(person: &Value) -> Value {
    json!({ "account_id": person["account_id"], "username": person["username"] })
}

async fn link(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let accounts = accounts(work).await?;
    let person = find(&accounts, work)?;
    let password = work.secret(&Wanted {
        option: "password",
        what: "password of your own account",
        how: Wanted::HOW,
        example: format!("admin link {} -", quoted(text(&person["username"]))),
    })?;
    let secret = once()?;
    let values = json!({
        "account_id": person["account_id"], "password": password, "secret": secret,
    });
    let made = work.call("makeResetLink", values).await;
    let made = made.map_err(|outcome| {
        let Outcome::Unknown(problem) = outcome else {
            return outcome;
        };
        // Sending the same again needs the secret, which nobody has seen.
        let next = "If there is a new link, nobody has seen it. Run it again for one that works.";
        Outcome::Unknown(Problem::new(problem.error, problem.message, next))
    })?;
    let instance = work.actor().await?["instance_id"].take();
    let link = format!(
        "{}#{}.{secret}",
        text(&accounts["reset_address"]),
        text(&instance)
    );
    Ok(json!({
        "account": shown(&person), "link": link, "link_id": made["link_id"],
        "replaced": person["link_until"].is_string(),
    }))
}

async fn unlink(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let accounts = accounts(work).await?;
    let person = find(&accounts, work)?;
    let values = json!({ "account_id": person["account_id"] });
    work.call("cancelResetLink", values).await?;
    Ok(json!({ "account": shown(&person), "stopped": person["link_until"].is_string() }))
}

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["accounts"].as_array().map_or(&[][..], Vec::as_slice);
    let count = match all.len() {
        1 => "1 account".to_owned(),
        many => format!("{many} accounts"),
    };
    let rows: Vec<_> = all
        .iter()
        .map(|one| {
            let link = one["link_until"].as_str();
            let about = [
                (one["instance_admin"] == true).then(|| "instance administrator".to_owned()),
                (one["current"] == true).then(|| "you".to_owned()),
                link.map(|until| format!("link works until {}", time(until))),
            ];
            let about: Vec<_> = about.into_iter().flatten().collect();
            Row::new(text(&one["username"]), &about.join(", "))
        })
        .collect();
    Text::title("This instance", &count)
        .rows(&rows)
        .next(&here.command("admin link PERSON"))
}

fn linked(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["account"]["username"]);
    let link = text(&answer["link"]);
    let before = if answer["replaced"] == true {
        ". The link before stopped"
    } else {
        ""
    };
    let made = Text::done(&format!("Made a link for {name}{before}"))
        .address(link)
        .line(&format!(
            "Whoever has it can set a new password for {name}, so send it to nobody else. It \
             works once, for 24 hours, and signs {name} out everywhere."
        ));
    for_whom(made, link).next(&here.command("admin list"))
}

fn unlinked(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["account"]["username"]);
    let done = if answer["stopped"] == true {
        format!("The link for {name} does not work any more")
    } else {
        format!("There was no link for {name}, and there is none now")
    };
    Text::done(&done).next(&here.command("admin list"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_is_alone_on_its_line() {
        let answer = json!({
            "account": { "username": "mia" }, "replaced": true,
            "link": "https://blocks.example.com/reset#0b9d7c1e-1111-4222-8333-444455556666.\
                     abababababababababababababababab",
        });
        assert_eq!(
            linked(&answer, &Here::default()).render(false),
            "
  ✓ Made a link for mia. The link before stopped

  https://blocks.example.com/reset#0b9d7c1e-1111-4222-8333-444455556666.abababababababababababababababab

  Whoever has it can set a new password for mia, so send it to nobody else. It
  works once, for 24 hours, and signs mia out everywhere.

  Next:  admin list

"
        );
    }
}
