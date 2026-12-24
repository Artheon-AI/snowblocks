//! `login`: signs a terminal in with a link and a code that someone allows in a browser.
//!
//! It draws a secret and sends only its digest. The link and the code may be seen by anyone,
//! because only the secret collects the session, and that never leaves this program until then.
use std::io::{IsTerminal, stdin};
use std::process::{Command as Process, Stdio};
use std::time::Duration;

use clap::{Arg, ArgMatches, Command};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use snowblocks_local::InstanceAddress;
use tokio::sync::mpsc::{Receiver, channel};
use tokio::time::{Instant, sleep_until};

use crate::app::{App, Call};
use crate::commands::chosen;
use crate::meaning::once;
use crate::operations::{Operation, Values};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::session::{Session, SignIn};
use crate::text::{Row, Text};

pub(crate) const NAME: &str = "login";

/// How long it goes on asking an instance that does not answer, after the time ran out.
const GRACE: Duration = Duration::from_secs(30);

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Signs this terminal in. Someone allows it in a browser, on any device.")
        .arg(
            Arg::new("address")
                .value_name("ADDRESS")
                .conflicts_with("url")
                .help("The address of the instance, such as https://blocks.example.com"),
        )
}

/// A request that someone can allow now.
struct Asked {
    /// Only this collects the session.
    secret: String,
    link: String,
    code: String,
    until: Instant,
    pause: Duration,
}

pub(crate) async fn run(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let (_, options) = chosen(typed);
    let given = ["address", "url"].map(|name| options.get_one::<String>(name).cloned());
    let given = given.into_iter().flatten().next();
    let address = given.map_or_else(|| program.address(), Ok)?;
    let app = App::at(program, operations, &address, call)?;
    let store = program.store()?;
    store.prepare()?;
    let instance_id = app.identity().await?;
    let asked = match ask(&app, &instance_id).await? {
        Ok(asked) => asked,
        Err(refused) => return Ok(refused),
    };
    let browser = stdin().is_terminal() && has_browser();
    output::ask(&question(&asked, app.is_local(), browser));
    let (outcome, session) = wait(&app, &instance_id, &asked, browser).await?;
    let (Outcome::Done(answer), Some(Session::Token(token))) = (&outcome, session) else {
        return Ok(outcome);
    };
    let sign_in = SignIn {
        address: app.origin().to_owned(),
        instance_id,
        username: answer["username"].as_str().unwrap_or_default().to_owned(),
        token,
    };
    if let Err(problem) = store.keep(&sign_in) {
        return Ok(Outcome::Unknown(problem));
    }
    Ok(Outcome::Done(json!({
        "address": sign_in.address,
        "instance_id": sign_in.instance_id,
        "username": sign_in.username,
    })))
}

/// Ask for a link and a code, or say why the instance gives none.
async fn ask(app: &App<'_>, instance_id: &str) -> Result<Result<Asked, Outcome>, Problem> {
    let secret = once()?;
    let challenge = Sha256::digest(secret.as_bytes())
        .iter()
        .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
    let request = values(json!({
        "instance_id": instance_id, "challenge": challenge, "name": machine(),
    }));
    let asked_at = Instant::now();
    let start = app.operation("startTerminalSignIn")?;
    let answer = match app.send(start, &request, None).await.0 {
        Outcome::Done(answer) => answer,
        Outcome::NotRun(problem) => return Err(problem),
        refused @ Outcome::Refused { .. } => return Ok(Err(refused)),
        // Nobody is signed in by this, whatever became of it.
        Outcome::Wrong(problem) | Outcome::Unknown(problem) => {
            return Err(no_link(app, &problem.message));
        }
    };
    let text = |name: &str| answer[name].as_str().unwrap_or_default().to_owned();
    let seconds = |name: &str| Duration::from_secs(answer[name].as_u64().unwrap_or_default());
    let (link, code) = (text("link"), text("code"));
    let plain = |code: &str| code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if !leads_there(app, &link) || code.is_empty() || !plain(&code) {
        return Err(no_link(app, "Something else than this app answered."));
    }
    Ok(Ok(Asked {
        secret,
        link,
        code,
        until: asked_at + seconds("expires_in"),
        pause: pause(&answer),
    }))
}

fn no_link(app: &App<'_>, why: &str) -> Problem {
    Problem::new(
        "no_link",
        format!("{} gave no link to sign in. {why}", app.origin()),
        "Check the address, and that Snowblocks there is up to date.",
    )
}

/// A person opens this link and may type a password there, so it has to lead to the instance.
/// On this machine the web client can have another port.
fn leads_there(app: &App<'_>, link: &str) -> bool {
    let Some((origin, request)) = link.split_once("/connect/") else {
        return false;
    };
    let hex = |b| matches!(b, b'0'..=b'9' | b'a'..=b'f');
    request.len() == 32
        && request.bytes().all(hex)
        && InstanceAddress::parse(origin).is_ok_and(|place| {
            place.origin == origin && (origin == app.origin() || (app.is_local() && place.local))
        })
}

/// Collect the session once someone allowed it. Pressing Enter opens the link meanwhile.
async fn wait(
    app: &App<'_>,
    instance_id: &str,
    asked: &Asked,
    browser: bool,
) -> Result<(Outcome, Option<Session>), Problem> {
    let collect = app.operation("collectTerminalSession")?;
    let request = values(json!({ "instance_id": instance_id, "secret": asked.secret }));
    let mut presses = browser.then(enter);
    let mut pause = asked.pause;
    let mut next = Instant::now() + pause;
    loop {
        tokio::select! {
            () = sleep_until(next) => {}
            Some(()) = pressed(&mut presses) => {
                if !open_link(&asked.link) {
                    let text = "No browser opened here. Open the link yourself.";
                    output::ask(&Text::default().line(text));
                }
                continue;
            }
        }
        let (outcome, session) = app.send(collect, &request, None).await;
        match outcome {
            Outcome::Done(answer) if answer["status"] == "waiting" => pause = self::pause(&answer),
            Outcome::Refused { reason, .. }
                if ["rate_limited", "busy"].contains(&reason.as_str())
                    && Instant::now() < asked.until =>
            {
                pause = (pause * 2).min(Duration::from_secs(60));
            }
            Outcome::NotRun(problem) if problem.is_misfit() => return Err(problem),
            // The answer may come the next time. If this one held the session, that ends it, and
            // the instance says so.
            Outcome::NotRun(_) | Outcome::Unknown(_) if Instant::now() < asked.until + GRACE => {}
            Outcome::NotRun(_) | Outcome::Unknown(_) => {
                let problem = Problem::new(
                    "no_answer",
                    "The instance stopped answering, so nobody is signed in here.",
                    format!("Look for this terminal in Settings, and {}", again(app)),
                );
                return Ok((Outcome::Unknown(problem), None));
            }
            Outcome::Refused { reason, status, .. } => {
                return Ok((refusal(app, reason, status), None));
            }
            ended => return Ok((ended, session)),
        }
        next = Instant::now() + pause;
    }
}

/// How long the instance wants to be left alone.
fn pause(answer: &Value) -> Duration {
    Duration::from_secs(answer["ask_again_in"].as_u64().unwrap_or(5).clamp(1, 60))
}

fn refusal(app: &App<'_>, reason: String, status: u16) -> Outcome {
    let message = match reason.as_str() {
        "sign_in_refused" => "Someone chose not to allow it, so nobody is signed in.",
        "sign_in_expired" => "Nobody allowed it in time, so nobody is signed in.",
        "sign_in_used" => {
            "It was collected a second time, so its session has ended. The first answer may have \
             got lost on the way."
        }
        "sign_in_unknown" => {
            "The instance does not know this sign-in any more. Whoever allowed it may have signed \
             out."
        }
        _ => "The instance refused it, so nobody is signed in.",
    };
    let next = again(app);
    let next = next[..1].to_uppercase() + &next[1..];
    Outcome::Refused {
        reason,
        status,
        message: message.to_owned(),
        next,
        more: serde_json::Map::new(),
    }
}

fn again(app: &App<'_>) -> String {
    format!(
        "start again with {} {NAME} {}",
        app.words().name,
        app.origin()
    )
}

fn values(fields: Value) -> Values {
    match fields {
        Value::Object(fields) => fields.into_iter().collect(),
        _ => Values::new(),
    }
}

// What a person reads.

fn question(asked: &Asked, local: bool, browser: bool) -> Text {
    let device = if local {
        "on this machine"
    } else {
        "on any device"
    };
    let enter = if browser {
        "Press Enter to open it here. "
    } else {
        ""
    };
    Text::default()
        .line(&format!("Open this link {device}:"))
        .address(&asked.link)
        // As an address, because it is compared letter by letter.
        .rows(&[Row::address("Code", &asked.code)])
        .waiting(&format!("{enter}Waiting…"))
}

pub(crate) fn signed_in(answer: &Value, _: &Here) -> Text {
    let name = answer["username"].as_str().unwrap_or_default();
    Text::done(&format!("Signed in as {name}"))
}

// This machine.

/// The first part of its name. The instance shows it as what this terminal claims to be.
fn machine() -> String {
    let system = rustix::system::uname();
    let name = system.nodename().to_string_lossy();
    let name = name.split('.').next().unwrap_or_default();
    if name.is_empty() {
        "unnamed machine".to_owned()
    } else {
        name.to_owned()
    }
}

/// Whoever comes through SSH sits at another machine, unless their editor passes links on.
fn has_browser() -> bool {
    let set = |name| std::env::var_os(name).is_some_and(|value| !value.is_empty());
    set("BROWSER")
        || (!set("SSH_CONNECTION")
            && !set("SSH_TTY")
            && (cfg!(target_os = "macos") || set("DISPLAY") || set("WAYLAND_DISPLAY")))
}

fn open_link(link: &str) -> bool {
    let Some(browser) = std::env::var_os("BROWSER").filter(|value| !value.is_empty()) else {
        return open::that_detached(link).is_ok();
    };
    let quiet = Stdio::null;
    let started = Process::new(browser)
        .arg(link)
        .stdin(quiet())
        .stdout(quiet())
        .stderr(quiet())
        .spawn();
    started.is_ok()
}

/// Tells of every Enter. The thread waits for a key that may never come, so it ends with the
/// program and nothing waits for it.
fn enter() -> Receiver<()> {
    let (sender, receiver) = channel(1);
    std::thread::spawn(move || {
        let mut line = String::new();
        while stdin().read_line(&mut line).is_ok_and(|read| read > 0) {
            line.clear();
            if sender.blocking_send(()).is_err() {
                return;
            }
        }
    });
    receiver
}

async fn pressed(presses: &mut Option<Receiver<()>>) -> Option<()> {
    match presses {
        Some(presses) => presses.recv().await,
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_question_and_the_answer_look_like_this() {
        let asked = Asked {
            secret: String::new(),
            link: "https://blocks.example.com/connect/00112233445566778899aabbccddeeff".to_owned(),
            code: "BXKR-PMTW".to_owned(),
            until: Instant::now(),
            pause: Duration::from_secs(3),
        };
        assert_eq!(
            question(&asked, false, true).render(false),
            "
  Open this link on any device:

  https://blocks.example.com/connect/00112233445566778899aabbccddeeff

  Code  BXKR-PMTW

  Press Enter to open it here. Waiting…

"
        );
        let elsewhere = question(&asked, true, false).render(false);
        assert!(elsewhere.contains("\n  Open this link on this machine:\n"));
        assert!(elsewhere.ends_with("\n\n  Waiting…\n\n"), "{elsewhere}");

        let done = signed_in(&json!({ "username": "nora\u{1b}[2J" }), &Here::default());
        assert_eq!(done.render(false), "\n  ✓ Signed in as nora[2J\n\n");
    }
}
