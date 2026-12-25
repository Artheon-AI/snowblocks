//! The group `admin`: who administers the instance, and how they help someone who is locked out.
//!
//! A link is `https://…/reset#INSTANCE.SECRET`, as in `link.rs`.
use clap::Arg;
use serde_json::{Value, json};
use snowblocks_actions::account::WRONG_PASSWORD;
use snowblocks_actions::link::{self, unseen};

use crate::app::quoted;
use crate::ask::{Wanted, text};
use crate::link::for_whom;
use crate::lookup::one;
use crate::meaning::once;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::person::{about, called};
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text, counted};
use crate::words::time;
use crate::work::Work;

const WHO: &str = "Only an instance administrator can do this.";

pub(crate) const GROUP: Group = Group {
    name: "admin",
    about: "Lists all accounts, helps someone who is locked out, and says who administers the instance.",
    commands: &[
        Entry {
            action: None,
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
            action: None,
            name: "link",
            about: "Makes a link with which someone sets a new password.",
            help: "It works once, for 24 hours, and is shown only now. An earlier link stops \
                   working.\n\n\
                   In a terminal it asks for your own password. Elsewhere, write the password to \
                   standard input and add a dash:\n  \
                   NAME admin link mia - < FILE",
            operations: &["makeResetLink"],
            who: WHO,
            look: Some("admin list"),
            options: || vec![who(), password()],
            run: |work| Box::pin(link(work)),
            text: linked,
        },
        Entry {
            action: None,
            name: "unlink",
            about: "Stops the link that someone was given for a new password.",
            help: "Their password stays as it is.\n\nExample:\n  NAME admin unlink mia",
            operations: &["cancelResetLink"],
            who: WHO,
            look: Some("admin list"),
            options: || vec![who()],
            run: |work| Box::pin(unlink(work)),
            text: unlinked,
        },
        Entry {
            action: None,
            name: "add",
            about: "Makes someone an instance administrator, with the same powers as you.",
            help: "They can then also remove you. Workspaces that they are not in stay closed to \
                   them.\n\n\
                   In a terminal it asks for your own password. Elsewhere, write the password to \
                   standard input and add a dash:\n  \
                   NAME admin add mia - < FILE",
            operations: &["makeAdministrator"],
            who: WHO,
            look: Some("admin list"),
            options: || vec![who(), password()],
            run: |work| Box::pin(change(work, true)),
            text: changed,
        },
        Entry {
            action: None,
            name: "remove",
            about: "Ends that someone is an instance administrator, also you yourself.",
            help: "Their account and workspaces stay. Links that they made for a new password stop \
                   working. The last administrator cannot be removed.\n\n\
                   In a terminal it asks for your own password. Elsewhere, write the password to \
                   standard input and add a dash:\n  \
                   NAME admin remove mia - < FILE",
            operations: &["removeAdministrator"],
            who: WHO,
            look: Some("admin list"),
            options: || vec![who(), password()],
            run: |work| Box::pin(change(work, false)),
            text: changed,
        },
    ],
    refusals: &[
        WRONG_PASSWORD,
        Refusal {
            reason: "last_administrator",
            message: "This is the only instance administrator, and one has to stay.",
            next: "Make someone else an administrator first.",
        },
        Refusal {
            reason: "access_changed",
            message: "Your password or this link changed meanwhile, so nothing was changed.",
            next: "Look at the accounts again, then decide.",
        },
    ],
};

fn who() -> Arg {
    let arg = Arg::new("person").value_name("PERSON").required(true);
    arg.help("Their username or ID")
}

/// Its name keeps it out of the record, also when someone types a password here.
fn password() -> Arg {
    let arg = Arg::new("password").value_name("-");
    arg.help("Read the password from standard input")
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

/// The one person with this name.
fn find(accounts: &Value, work: &Work<'_>) -> Result<Value, Problem> {
    let known = accounts["accounts"].as_array();
    let known = known.map_or(&[][..], Vec::as_slice);
    let wanted = work.text("person").unwrap_or_default();
    one("person", wanted, known, "account_id", "username")
}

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
    let accounts = accounts(work).await?;
    let person = find(&accounts, work)?;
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

async fn change(work: &mut Work<'_>, administrator: bool) -> Result<Value, Outcome> {
    let accounts = accounts(work).await?;
    let person = find(&accounts, work)?;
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
