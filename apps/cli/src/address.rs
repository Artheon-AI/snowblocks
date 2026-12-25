//! The group `address`: where people open the instance, and the domain that an administrator sets.
//!
//! The instance connects to nothing. This program fetches the proof at the domain, as everyone
//! else will reach it, and brings it back.
use std::net::Ipv4Addr;
use std::time::Duration;

use clap::Arg;
use serde_json::{Value, json};
use tokio::time::{Instant, sleep};

use crate::app::App;
use crate::choice::Choice;
use crate::instance;
use crate::login;
use crate::logout;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::session;
use crate::store::{SignIn, Store};
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text};
use crate::work::Work;

const WHO: &str = "Only an instance administrator can change the domain.";
/// The proxy gets its certificate while the first connection waits.
const PATIENCE: Duration = Duration::from_secs(20);

pub(crate) const GROUP: Group = Group {
    name: "address",
    about: "Shows where people open the instance, and sets its own domain.",
    commands: &[
        Entry {
            action: None,
            name: "show",
            about: "Shows the address of the server and the domain.",
            help: "",
            operations: &["getAddress"],
            who: "Only someone who is signed in can see this.",
            look: None,
            options: Vec::new,
            run: |work| Box::pin(show(work)),
            text: shown,
        },
        Entry {
            action: None,
            name: "use",
            about: "Uses a domain beside the address of the server.",
            help: "First add an A record for it at your domain provider, with the IP address of \
                   the server. The server answers at both, and new links lead to the domain.\n\n\
                   Example:\n  NAME address use crm.example.com",
            operations: &["checkDomain", "setDomain"],
            who: WHO,
            look: Some("address show"),
            options: || {
                let arg = Arg::new("domain").value_name("DOMAIN").required(true);
                vec![arg.help("Such as crm.example.com")]
            },
            run: |work| Box::pin(use_domain(work)),
            text: used,
        },
        Entry {
            action: None,
            name: "remove",
            about: "Stops using the domain. The address of the server still works.",
            help: "",
            operations: &["removeDomain"],
            who: WHO,
            look: Some("address show"),
            options: Vec::new,
            run: |work| Box::pin(remove(work)),
            text: removed,
        },
    ],
    refusals: &[
        Refusal {
            reason: "invalid_domain",
            message: "This is no domain, so nothing was changed.",
            next: "Give one such as crm.example.com.",
        },
        Refusal {
            reason: "domain_unproven",
            message: "This domain does not lead to this instance, so nothing was changed.",
            next: "Correct its record at your domain provider, then run it again.",
        },
        Refusal {
            reason: "domain_needs_ip",
            message: "Only an instance at an IP address can have a domain beside it, so nothing \
                      was changed.",
            next: "The operator chooses the address of this one, with SNOWBLOCKS_PUBLIC_ORIGIN.",
        },
        Refusal {
            reason: "domain_changed",
            message: "Someone set another domain meanwhile, so nothing was changed.",
            next: "Run it again to remove that one.",
        },
    ],
};

/// As someone opens it.
fn https(domain: &str) -> String {
    format!("https://{domain}")
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.call("getAddress", actor).await
}

async fn use_domain(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let before = known(work).await?;
    let typed = work.text("domain").unwrap_or_default();
    // In every way to write it. The instance says what is no domain.
    let origin = instance::address(typed).map(|place| place.origin);
    let domain = match &origin {
        Ok(origin) => origin.trim_start_matches("https://"),
        Err(_) => typed,
    };
    work.call("checkDomain", json!({ "domain": domain }))
        .await?;
    if !work.is_for_programs() {
        output::ask(&Text::default().waiting(&format!("Looking for {domain}…")));
    }
    let proof = match proof(work.app, domain).await? {
        Ok(proof) => proof,
        Err(why) => return Err(not_ready(&before, domain, &why).into()),
    };
    let values = json!({ "domain": domain, "proof": proof });
    work.call("setDomain", values).await?;
    let mut answer = json!({ "domain": domain });
    if before["domain"] != domain {
        leave(work, &before, &https(domain), &mut answer);
    }
    Ok(answer)
}

/// The addresses before a change.
async fn known(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("getAddress", actor).await
}

/// The instance does not answer at its domain from before any more. If this command went there,
/// the next ones go to `to`, which the instance has just named.
fn leave(work: &Work<'_>, before: &Value, to: &str, answer: &mut Value) {
    let (app, name) = (work.app, work.app.words().name);
    if app.origin() != https(text(&before["domain"])) {
        return;
    }
    let Ok(store) = app.store() else { return };
    let signed_in = matches!(store.sign_in(to), Ok(Some(_)));
    answer["next_command"] = if signed_in {
        format!("{name} address show --on {to}").into()
    } else {
        format!("{name} {} {to}", login::NAME).into()
    };
    // The change is done, also when nothing can be saved here.
    if let Ok(Some(old)) = store.sign_in(app.origin())
        && store.go_on_at(&old, to).is_ok()
        && let Ok(Some(entry)) = store.remove(&old)
    {
        answer[logout::LEFT] = entry.into();
    }
}

/// What the instance says at this domain, or why nothing came from there.
async fn proof(app: &App<'_>, domain: &str) -> Result<Result<Value, String>, Problem> {
    let until = Instant::now() + PATIENCE;
    loop {
        let why = match app.ask_at(&https(domain), "proveDomain").await? {
            Outcome::Done(mut answer) if answer["proof"].is_string() => {
                return Ok(Ok(answer["proof"].take()));
            }
            Outcome::Done(_) => "Something other than Snowblocks answered.".to_owned(),
            Outcome::NotRun(problem) | Outcome::Unknown(problem) | Outcome::Wrong(problem) => {
                problem.message
            }
            Outcome::Refused { message, .. } => message,
        };
        if Instant::now() >= until {
            return Ok(Err(why));
        }
        sleep(Duration::from_secs(2)).await;
    }
}

fn not_ready(addresses: &Value, domain: &str, why: &str) -> Problem {
    let ip = text(&addresses["address"]).trim_start_matches("https://");
    Problem::new(
        "domain_not_ready",
        format!("This instance does not answer at {domain} yet, so nothing was changed. {why}"),
        format!(
            "Add an A record for {domain} with the value {ip} at your domain provider, then run it \
             again. A new record can take a while."
        ),
    )
}

async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let before = known(work).await?;
    let mut answer = json!({
        "domain": null, "was": before["domain"], "address": before["address"],
    });
    if !before["domain"].is_null() {
        let seen = json!({ "domain": before["domain"] });
        work.call("removeDomain", seen).await?;
        leave(work, &before, text(&before["address"]), &mut answer);
    }
    Ok(answer)
}

/// After a login at a second address of an instance: the first one, if commands used that until
/// now. They use the new one from here on, so nobody has to say which of the two they mean.
///
/// The new address cannot claim this. The sign-in from before is asked, at its own address.
pub(crate) async fn moved(app: &App<'_>, store: &Store) -> Option<String> {
    let new = store.sign_in(app.origin()).ok()??;
    let saved = store.saved().ok()?;
    let same = |one: &&SignIn| {
        one.address != new.address
            && one.instance_id == new.instance_id
            && one.username.eq_ignore_ascii_case(&new.username)
    };
    let old = match &saved.default {
        Some(default) => saved.sign_ins.iter().find(|one| one.address == *default)?,
        None if saved.sign_ins.len() == 2 => saved.sign_ins.iter().find(same)?,
        None => return None,
    };
    let old = Some(old).filter(same)?;
    let there = app.beside(Choice::named(&old.address)).ok()?;
    let caller = session::signed_in(&there, store).await.ok()??;
    let known = session::done(&there, "getAddress", &caller, json!({})).await;
    let known = known.ok()?;
    let domain = known["domain"].as_str().map(https);
    if domain.as_deref() != Some(&new.address) && known["address"] != new.address {
        return None;
    }
    store.go_on_at(old, &new.address).ok()?;
    Some(old.address.clone())
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn shown(answer: &Value, here: &Here) -> Text {
    let domain = answer["domain"].as_str().map(https);
    let address = answer["address"].as_str();
    let rows = [
        domain.map(|domain| Row::address("Domain", &domain)),
        address.map(|address| Row::address("Server", address)),
    ];
    let rows: Vec<_> = rows.into_iter().flatten().collect();
    let title = Text::title("Address", "");
    if rows.is_empty() {
        return title.line("Only the machine that runs this instance can open it.");
    }
    let text = title.rows(&rows);
    let host = address.unwrap_or_default().trim_start_matches("https://");
    let ip = host.parse::<Ipv4Addr>().is_ok();
    if ip && answer["domain"].is_null() {
        text.next(&here.command("address use DOMAIN"))
    } else {
        text
    }
}

fn used(answer: &Value, here: &Here) -> Text {
    let address = https(text(&answer["domain"]));
    let done = Text::done("People can open this instance at its own domain now")
        .address(&address)
        .line("The address of the server still works. Sign in at the domain to use it here.");
    logout::still_kept(done, answer).next(&here.elsewhere(&format!("{} {address}", login::NAME)))
}

fn removed(answer: &Value, here: &Here) -> Text {
    let Some(domain) = answer["was"].as_str() else {
        return Text::done("There was no domain, and there is none now")
            .next(&here.command("address show"));
    };
    let done = Text::done(&format!("{domain} does not lead here any more"));
    let done = done.line(&format!("{} still works.", text(&answer["address"])));
    match answer["next_command"].as_str() {
        Some(next) => logout::still_kept(done, answer).next(next),
        None => done.next(&here.command("address show")),
    }
}
