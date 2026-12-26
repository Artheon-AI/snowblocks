//! The group `admin` in a terminal, with what only a terminal does: whatever decides who can sign in
//! as someone, most of which asks for a password.
use serde_json::{Value, json};
use snowblocks_actions::admin::{self as shared, accounts, named};
use snowblocks_actions::link::{self, unseen};

use crate::app::quoted;
use crate::ask::{Wanted, text};
use crate::link::for_whom;
use crate::meaning::once;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::person::{about, called};
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::words::time;
use crate::work::Work;

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(&shared::LIST, "", &[], listed),
        Entry::of(
            &shared::LINK,
            "In a terminal it asks for your own password. Elsewhere, write the password to \
             standard input and add a dash:\n  \
             NAME admin link mia - < FILE",
            &["person", "password"],
            linked,
        )
        .by(|work| Box::pin(link(work))),
        Entry::of(
            &shared::UNLINK,
            "Example:\n  NAME admin unlink mia",
            &["person"],
            unlinked,
        )
        .by(|work| Box::pin(unlink(work))),
        Entry::of(
            &shared::ADD,
            "In a terminal it asks for your own password. Elsewhere, write the password to \
             standard input and add a dash:\n  \
             NAME admin add mia - < FILE",
            &["person", "password"],
            changed,
        )
        .by(|work| Box::pin(change(work, true))),
        Entry::of(
            &shared::REMOVE,
            "In a terminal it asks for your own password. Elsewhere, write the password to \
             standard input and add a dash:\n  \
             NAME admin remove mia - < FILE",
            &["person", "password"],
            changed,
        )
        .by(|work| Box::pin(change(work, false))),
    ],
};

/// The administrator's own password, for what they do about this person.
fn own_password(work: &mut Work<'_>, command: &str, person: &Value) -> Result<String, Outcome> {
    let name = quoted(text(&person["username"]));
    Ok(work.password(&Wanted {
        what: "password of your own account",
        how: Wanted::HOW,
        example: format!("admin {command} {name} -"),
    })?)
}

/// Someone as an answer shows them.
fn shown(person: &Value) -> Value {
    json!({
        "account_id": person["account_id"], "username": person["username"], "name": person["name"],
    })
}

async fn link(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let accounts = accounts(work.shared()).await?;
    let person = named(&accounts, work.shared())?;
    if person["account_id"] == work.actor().await?["account_id"] {
        let problem = Problem::new(
            "forbidden",
            "Nobody makes a link for themselves.",
            "Change your own password, or ask another administrator for a link.",
        );
        let command = work.here().command("account password -");
        return Err(problem.with("next_command", command.into()).into());
    }
    let password = own_password(work, "link", &person)?;
    let secret = once()?;
    let values = json!({
        "account_id": person["account_id"], "password": password, "secret": secret,
    });
    let made = work.call("makeResetLink", values).await;
    let next = "If there is a new link, nobody has seen it. Run it again for one that works.";
    let made = made.map_err(|outcome| unseen(outcome, next))?;
    let instance_id = work.actor().await?["instance_id"].take();
    let link = link::link(&accounts["reset_address"], &instance_id, &secret);
    let mut answer = json!({
        "account": shown(&person), "link": link, "link_id": made["link_id"],
        "replaced": person["link_until"].is_string(),
        "next": "Send it only to them. It works once, for 24 hours.",
    });
    if let Some(next) = link::only_here(&link) {
        answer["next"] = format!("It works once, for 24 hours. {next}").into();
    }
    Ok(answer)
}

async fn unlink(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let accounts = accounts(work.shared()).await?;
    let person = named(&accounts, work.shared())?;
    let values = json!({ "account_id": person["account_id"] });
    work.call("cancelResetLink", values).await?;
    Ok(json!({ "account": shown(&person), "stopped": person["link_until"].is_string() }))
}

async fn change(work: &mut Work<'_>, administrator: bool) -> Result<Value, Outcome> {
    let accounts = accounts(work.shared()).await?;
    let person = named(&accounts, work.shared())?;
    let changes = person["instance_admin"] != administrator;
    if changes {
        let (command, operation) = if administrator {
            ("add", "makeAdministrator")
        } else {
            ("remove", "removeAdministrator")
        };
        let password = own_password(work, command, &person)?;
        let values = json!({ "account_id": person["account_id"], "password": password });
        work.call(operation, values).await?;
    }
    let mut account = shown(&person);
    account["current"] = (account["account_id"] == work.actor().await?["account_id"]).into();
    Ok(json!({ "account": account, "administrator": administrator, "changed": changes }))
}

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["accounts"].as_array().map_or(&[][..], Vec::as_slice);
    let rows: Vec<_> = all
        .iter()
        .map(|one| {
            let link = one["link_until"].as_str();
            let more = [
                (one["instance_admin"] == true).then(|| "instance administrator".to_owned()),
                (one["current"] == true).then(|| "you".to_owned()),
                link.map(|until| format!("link works until {}", time(until))),
            ];
            let more: Vec<_> = more.into_iter().flatten().collect();
            Row::new(text(&one["username"]), &about(one, &more.join(", ")))
        })
        .collect();
    Text::title("This instance", &counted(all.len(), "account"))
        .rows(&rows)
        .next(&here.command("admin link PERSON"))
}

fn linked(answer: &Value, here: &Here) -> Text {
    let name = called(&answer["account"]);
    let link = text(&answer["link"]);
    let before = if answer["replaced"] == true {
        ". The earlier link stopped working"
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
    let name = called(&answer["account"]);
    let done = if answer["stopped"] == true {
        format!("The link for {name} does not work any more")
    } else {
        format!("There was no link for {name}, and there is none now")
    };
    Text::done(&done).next(&here.command("admin list"))
}

fn changed(answer: &Value, here: &Here) -> Text {
    if answer["account"]["current"] == true && answer["administrator"] == false {
        return Text::done("You are no instance administrator any more")
            .line(
                "Your account and workspaces stay. Links that you made for a new password do not \
                 work any more.",
            )
            .next(&here.command("account show"));
    }
    let name = called(&answer["account"]);
    let (is, about) = if answer["administrator"] == true {
        (
            "is an instance administrator",
            "They have the same powers as you, and can also remove you. No workspace opens to \
             them that they are not in.",
        )
    } else {
        (
            "is no instance administrator",
            "Their account and workspaces stay. Links that they made for a new password do not \
             work any more.",
        )
    };
    let done = match (&answer["changed"], &answer["administrator"]) {
        (Value::Bool(false), _) => Text::done(&format!("{name} {is}, as before")),
        (_, Value::Bool(true)) => Text::done(&format!("{name} {is} now")).line(about),
        _ => Text::done(&format!("{name} {is} any more")).line(about),
    };
    done.next(&here.command("admin list"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_is_alone_on_its_line() {
        let answer = json!({
            "account": { "username": "mia", "name": "Mia Lind" }, "replaced": true,
            "link": "https://blocks.example.com/reset#0b9d7c1e-1111-4222-8333-444455556666.\
                     abababababababababababababababab",
        });
        assert_eq!(
            linked(&answer, &Here::default()).render(false),
            "
  ✓ Made a link for Mia Lind (mia). The earlier link stopped working

  https://blocks.example.com/reset#0b9d7c1e-1111-4222-8333-444455556666.abababababababababababababababab

  Whoever has it can set a new password for Mia Lind (mia), so send it to nobody
  else. It works once, for 24 hours, and signs Mia Lind (mia) out everywhere.

  Next:  admin list

"
        );
    }
}
