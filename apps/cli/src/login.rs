//! `login`: signs a terminal in with a link and a code that someone allows in a browser.
//!
//! It draws a secret and sends only its digest. The link and the code may be seen by anyone,
//! because only the secret collects the session. Without a terminal, one command asks and the
//! next one waits, and in between the secret is in the file of `store`, which only this user can
//! read.
use std::io::{IsTerminal, stdin};
use std::time::{Duration, SystemTime};

use clap::{Arg, ArgAction, ArgMatches, Command};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use snowblocks_local::InstanceAddress;
use tokio::sync::mpsc::{Receiver, channel};
use tokio::time::{Instant, sleep_until};

use crate::app::{App, Call};
use crate::browser::{has_browser, open_link};
use crate::choice::{self, Choice, UNCLEAR_INSTANCE};
use crate::commands::chosen;
use crate::meaning::once;
use crate::operations::{Operation, Values};
use crate::outcome::{Outcome, PLACE, Problem};
use crate::output::{self, Here, note_text};
use crate::person::called;
use crate::program::Program;
use crate::session::{self, Ended, Session, ends_waiting, same_instance};
use crate::store::{New, Store, Waiting};
use crate::text::{Row, Text, counted};
use crate::{address, keychain, logout, status};

pub(crate) const NAME: &str = "login";

/// For how many seconds it goes on asking an instance that does not answer, once the time is over.
const GRACE: u64 = 30;
/// Why the instance does not even look at a request. It says nothing about this one.
const CROWDED: [&str; 2] = ["rate_limited", "busy"];

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Signs this terminal in. Someone allows it in a browser, on any device.")
        .after_help(
            "In a terminal it waits for the answer. Elsewhere, or with --json, it gives a link, a \
             code and next_command, and ends. Hand the link and the code to your person, then run \
             next_command. It waits until they answered, for at most 10 minutes, and can be run \
             again if it was cut off. Several logins can wait side by side.",
        )
        .args([
            Arg::new("address")
                .value_name("ADDRESS")
                .help("The address of the instance, such as https://blocks.example.com"),
            Arg::new("wait")
                .long("wait")
                .action(ArgAction::SetTrue)
                .help("Wait for the answer to a login"),
            Arg::new("code")
                .long("code")
                .value_name("CODE")
                .requires("wait")
                .help("Which login to wait for, if there are several"),
        ])
}

pub(crate) async fn run(
    program: &dyn Program,
    operations: Vec<Operation>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let (_, options) = chosen(typed);
    let store = program.store()?;
    let waits = options.get_flag("wait");
    let code = options.get_one::<String>("code").map(String::as_str);
    let given = given_address(options)?;
    let picked = if waits && given.is_none() {
        pick(store.waiting()?, code)?
    } else {
        None
    };
    let choice = match &picked {
        Some(request) => Choice::named(&request.address),
        None => choice::instance(program, given.as_deref())?,
    };
    let app = App::at(program, operations, choice, call)?;
    let request = if waits {
        Request::Picked(picked, code)
    } else {
        Request::New
    };
    let outcome = sign_in(program, &app, &store, request, call).await;
    let place = app.place();
    outcome
        .map(|outcome| outcome.at(place.clone()))
        .map_err(|problem| problem.with(PLACE, place))
}

/// Which request to wait for.
enum Request<'a> {
    New,
    /// This one, or else the one at the address of the command, with this code if there is one.
    Picked(Option<Waiting>, Option<&'a str>),
}

async fn sign_in(
    program: &dyn Program,
    app: &App<'_>,
    store: &Store,
    request: Request<'_>,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let waits = matches!(request, Request::Picked(..));
    let request = if let Request::Picked(picked, code) = request {
        let picked = picked.map_or_else(
            || {
                let mut waiting = store.waiting()?;
                waiting.retain(|one| one.address == app.origin());
                pick(waiting, code)
            },
            |request| Ok(Some(request)),
        );
        let Some(request) = picked? else {
            return Err(nothing(app));
        };
        same_instance(app, &request.instance_id).await?;
        request
    } else {
        store.prepare()?;
        let request = match ask(app).await? {
            Ok(request) => request,
            Err(refused) => return Ok(refused),
        };
        store.wait_for(&request, now())?;
        if call.json {
            return Ok(Outcome::Done(handed_over(app, &request)));
        }
        request
    };
    app.expect(&request.instance_id);
    let browser = !call.json && stdin().is_terminal() && has_browser();
    if !call.json {
        output::ask(&question(&request, app.is_local(), browser));
    }
    let mut outcome = wait(app, store, &request, waits, browser, call.json).await?;
    if matches!(outcome, Outcome::Refused { .. }) {
        store.stop_waiting(&request)?;
    }
    if let Outcome::Done(answer) = &mut outcome {
        let before = address::moved(app, store).await;
        // What the next command finds by itself.
        match choice::instance(program, None) {
            Err(problem) if problem.error == UNCLEAR_INSTANCE => answer["needs_on"] = true.into(),
            Ok(next) if next.what == app.origin() => {
                let instance = Choice::instance(&next.what, &next.because);
                call.here = call.here.at(json!({ "instance": instance }));
                if let Some(before) = before {
                    answer["instead_of"] = before.into();
                }
            }
            _ => call.here = call.here.at(app.place()),
        }
    }
    Ok(outcome)
}

/// Keep the session, and end the one that it replaces.
async fn keep(
    app: &App<'_>,
    store: &Store,
    request: &Waiting,
    username: &str,
    token: String,
) -> Result<Outcome, Problem> {
    let (sign_in, new) = match store.keep(request, username, token) {
        Ok(kept) => kept,
        Err(problem) => return Ok(Outcome::Unknown(problem)),
    };
    let earlier = match new {
        New::Kept(earlier) => earlier,
        New::Unwanted => {
            let ended = session::end(app, store, &sign_in).await;
            let left = store.forget(&sign_in);
            if let Ended::Unknown(why) = ended {
                return Ok(logout::may_be_open(&sign_in, left, &why));
            }
            let mut problem = nothing(app);
            if let Some(entry) = left {
                problem.message = format!("{} {}", problem.message, keychain::left(entry));
            }
            return Err(problem);
        }
    };
    let mut answer = json!({
        "address": sign_in.address,
        "instance_id": sign_in.instance_id,
        "username": sign_in.username,
    });
    store.kept_in(&sign_in).describe(&mut answer);
    if let Some(earlier) = earlier {
        if let Ended::Unknown(_) = session::end(app, store, &earlier).await {
            answer["earlier_session"] = "may_be_open".into();
        }
        if let Some(entry) = store.forget(&earlier) {
            answer[logout::LEFT] = entry.into();
        }
    }
    Ok(Outcome::Done(answer))
}

/// The one request that someone means. Nobody guesses between several, because each can belong to
/// another person.
fn pick(mut waiting: Vec<Waiting>, code: Option<&str>) -> Result<Option<Waiting>, Problem> {
    waiting.retain(|one| code.is_none_or(|code| one.code.eq_ignore_ascii_case(code)));
    // One that is over is only good for hearing how it ended.
    if waiting.iter().any(|one| one.until > now()) {
        waiting.retain(|one| one.until > now());
    }
    if waiting.len() < 2 {
        return Ok(waiting.pop());
    }
    let one = |one: &Waiting| json!({ "id": one.code, "name": one.code, "about": one.address });
    Err(Problem::new(
        "unclear_login",
        "It is not clear which login you mean, because several wait for an answer.",
        "Name it with --code, as the next_command of each login does.",
    )
    .with("choices", waiting.iter().map(one).collect()))
}

/// The logins that someone can still allow, each with the command that goes on with it.
pub(crate) fn waiting(program: &dyn Program) -> Result<Vec<Value>, Problem> {
    let name = program.words().name;
    let all = program
        .store()
        .map_or_else(|_| Ok(Vec::new()), |s| s.waiting())?;
    let live = all.iter().filter(|one| one.until > now());
    Ok(live
        .map(|one| {
            json!({
                "address": one.address,
                "code": one.code,
                "expires_in": one.until - now(),
                "next_command": goes_on(name, one),
            })
        })
        .collect())
}

/// The logins that wait, for a person.
pub(crate) fn still_waiting(text: Text, answer: &Value) -> Text {
    let waiting = answer["waiting"].as_array().into_iter().flatten();
    waiting.fold(text, |text, one| {
        let said = |field: &str| one[field].as_str().unwrap_or_default();
        text.line(&still_waits(said("code")))
            .command(said("next_command"))
    })
}

pub(crate) fn still_waits(code: &str) -> String {
    format!("A login with the code {code} still waits for an answer.")
}

/// The command that waits for this request and for no other.
fn goes_on(program: &str, request: &Waiting) -> String {
    let Waiting { address, code, .. } = request;
    format!("{program} {NAME} --wait {address} --code {code}")
}

/// The address that someone typed, in either way. The option can stand before the command, where
/// clap does not see that they conflict.
pub(crate) fn given_address(options: &ArgMatches) -> Result<Option<String>, Problem> {
    let given = |name| options.get_one::<String>(name).cloned();
    match (given("address"), given("on")) {
        (Some(_), Some(_)) => Err(Problem::new(
            "usage",
            "There are two addresses, so nothing was done.",
            "Give one of them, either behind the command or with --on.",
        )),
        (address, on) => Ok(address.or(on)),
    }
}

/// What an agent needs to hand the link to its person and go on after they answered.
fn handed_over(app: &App<'_>, request: &Waiting) -> Value {
    let only_here = if app.is_local() {
        " The link works only on this machine. For a person at another one, start again with the \
         address that others use for this instance."
    } else {
        ""
    };
    json!({
        "status": "waiting",
        "address": request.address,
        "link": request.link,
        "code": request.code,
        "expires_in": request.until.saturating_sub(now()),
        "next": format!(
            "Give the link and the code to your person. They compare the code and allow it in a \
             browser. Then run next_command, which waits for their answer.{only_here}"
        ),
        "next_command": goes_on(app.words().name, request),
    })
}

fn nothing(app: &App<'_>) -> Problem {
    let (name, origin) = (app.words().name, app.origin());
    let status = app.here().command(status::NAME);
    Problem::new(
        "nothing_to_wait_for",
        format!(
            "No login at {origin} waits here. If there was one, another command finished it, or \
             someone signed out."
        ),
        format!("{status} shows who is signed in. Start again with {name} {NAME} {origin}."),
    )
}

/// Start a terminal sign-in without keeping it on disk. Give the link to the browser
/// and keep the secret only until collecting the session.
///
/// # Errors
/// Returns the refusal or connection problem of the sign-in request.
pub async fn start_terminal(app: &App<'_>) -> Result<(String, String), Outcome> {
    let request = ask(app).await??;
    Ok((request.link, request.secret))
}

/// Ask for a link and a code, or say why the instance gives none.
async fn ask(app: &App<'_>) -> Result<Result<Waiting, Outcome>, Problem> {
    let instance_id = app.identity().await?;
    let secret = once()?;
    let challenge = Sha256::digest(secret.as_bytes())
        .iter()
        .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
    let request = values(json!({
        "instance_id": instance_id, "challenge": challenge, "name": machine(),
    }));
    let readiness = app.operation("getReadiness")?;
    let readiness = app.send(readiness, &Map::new(), None).await.0;
    if matches!(&readiness, Outcome::Done(answer) if answer["status"] == "setup_required") {
        return Err(nobody_can_allow_it(app));
    }
    let asked_at = now();
    let start = app.operation("startTerminalSignIn")?;
    let answer = match app.send(start, &request, None).await.0 {
        Outcome::Done(answer) => answer,
        Outcome::NotRun(problem) => return Err(problem),
        Outcome::Refused {
            reason,
            status,
            more,
            ..
        } if CROWDED.contains(&&*reason) => {
            let origin = app.origin();
            return Ok(Err(Outcome::Refused {
                reason,
                status,
                message: format!("Too many terminals ask {origin} for a sign-in at the moment."),
                next: "Wait a minute and run it again. Whoever is signed in can go on working."
                    .to_owned(),
                more,
            }));
        }
        refused @ Outcome::Refused { .. } => return Ok(Err(refused)),
        // Nobody is signed in by this, whatever became of it.
        Outcome::Wrong(problem) | Outcome::Unknown(problem) => {
            return Err(no_link(app, &problem.message));
        }
    };
    let text = |name: &str| answer[name].as_str().unwrap_or_default().to_owned();
    let (link, code) = (text("link"), text("code"));
    let plain = |code: &str| code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if !leads_there(app, &link) || code.is_empty() || !plain(&code) {
        return Err(no_link(app, "Something other than Snowblocks answered."));
    }
    Ok(Ok(Waiting {
        address: app.origin().to_owned(),
        instance_id,
        secret,
        link,
        code,
        until: asked_at + answer["expires_in"].as_u64().unwrap_or_default().min(3600),
        pause: pause(&answer),
    }))
}

fn nobody_can_allow_it(app: &App<'_>) -> Problem {
    Problem::new(
        "no_account_yet",
        format!(
            "Nobody has an account at {} yet, so nobody could allow this terminal.",
            app.origin()
        ),
        "Create the first account in a browser, with the link that setup gave. On the machine \
         where Snowblocks runs, snowblocks server setup-code gives a new one.",
    )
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
    is_secret(request)
        && InstanceAddress::parse(origin).is_ok_and(|place| {
            place.origin == origin && (origin == app.origin() || (app.is_local() && place.local))
        })
}

/// As an instance writes the secrets of links and sessions.
fn is_secret(text: &str) -> bool {
    let hex = |b| matches!(b, b'0'..=b'9' | b'a'..=b'f');
    text.len() == 32 && text.bytes().all(hex)
}

/// Collect the session once someone allowed it, and keep it. Pressing Enter opens the link
/// meanwhile. `at_once` is for someone who had time to answer already. Whatever comes back, this
/// ends soon after the link does. A program did not see the question, so `for_program` says what
/// this waits for once it has to.
async fn wait(
    app: &App<'_>,
    store: &Store,
    asked: &Waiting,
    at_once: bool,
    browser: bool,
    for_program: bool,
) -> Result<Outcome, Problem> {
    let collect = app.operation("collectTerminalSession")?;
    let request = values(json!({ "instance_id": asked.instance_id, "secret": asked.secret }));
    let mut unsaid = for_program;
    let mut presses = browser.then(enter);
    let mut pause = asked.pause;
    let mut next = Instant::now() + Duration::from_secs(if at_once { 0 } else { pause });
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
        // Held until the session is kept.
        let turn = store.collecting()?;
        if turn.is_none() && now() < asked.until + GRACE {
            next = Instant::now() + Duration::from_secs(1);
            continue;
        }
        if turn.is_none() {
            return Ok(no_answer(app));
        }
        if !store.still_waits(asked)? {
            return Err(nothing(app));
        }
        let (outcome, session) = app.send(collect, &request, None).await;
        match outcome {
            Outcome::Done(answer) if answer["status"] == "waiting" => {
                pause = self::pause(&answer);
                if std::mem::take(&mut unsaid) {
                    let minutes = asked.until.saturating_sub(now()).div_ceil(60);
                    let minutes = counted(usize::try_from(minutes).unwrap_or_default(), "minute");
                    note_text(&Text::default().line(&format!(
                        "Waiting for someone to allow {}, for {minutes} at most.",
                        asked.code
                    )));
                }
            }
            Outcome::Done(answer) => {
                if let Some((username, token)) = allowed(asked, &answer, session) {
                    let kept = keep(app, store, asked, &username, token).await?;
                    return Ok(match kept {
                        Outcome::Done(mut said) => {
                            said["name"] = answer["name"].clone();
                            Outcome::Done(said)
                        }
                        other => other,
                    });
                }
            }
            Outcome::Refused { reason, .. }
                if CROWDED.contains(&&*reason) && now() < asked.until =>
            {
                pause = (pause * 2).min(60);
            }
            Outcome::Refused { reason, status, .. } => {
                return Ok(refusal(app, reason, status));
            }
            Outcome::NotRun(problem) if ends_waiting(&problem) => return Err(problem),
            // The answer may come the next time. If this one held the session, that ends it, and
            // the instance says so.
            Outcome::NotRun(_) | Outcome::Unknown(_) | Outcome::Wrong(_) => {}
        }
        if now() >= asked.until + GRACE {
            return Ok(no_answer(app));
        }
        next = Instant::now() + Duration::from_secs(pause);
    }
}

/// Whose session it is, and the session. None if something other than this instance answered, or
/// if there is no whole session in it, which would take the place of one that works.
fn allowed(asked: &Waiting, answer: &Value, session: Option<Session>) -> Option<(String, String)> {
    let username = answer["username"]
        .as_str()
        .filter(|name| !name.is_empty())?;
    match session? {
        Session::Token(token)
            if answer["status"] == "allowed"
                && answer["instance_id"] == asked.instance_id
                && is_secret(&token) =>
        {
            Some((username.to_owned(), token))
        }
        _ => None,
    }
}

fn no_answer(app: &App<'_>) -> Outcome {
    Outcome::Unknown(Problem::new(
        "no_answer",
        "The instance gave no answer that says who signed in, so nothing changed here.",
        format!(
            "Look for this terminal in the app, under Settings, You, and {}",
            again(app)
        ),
    ))
}

/// In seconds since 1970, because another command can go on with it.
fn now() -> u64 {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    now.unwrap_or_default().as_secs()
}

/// How many seconds the instance wants to be left alone.
fn pause(answer: &Value) -> u64 {
    answer["ask_again_in"].as_u64().unwrap_or(5).clamp(1, 60)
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
             out or changed their password."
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

fn question(asked: &Waiting, local: bool, browser: bool) -> Text {
    let device = if local {
        "on this machine"
    } else {
        "on any device"
    };
    let start = "On another one, start again with the address that others use for this instance.";
    let enter = if browser {
        "Press Enter to open it here. "
    } else {
        ""
    };
    let mut text = Text::default()
        .line(&format!("Open this link {device}:"))
        .address(&asked.link);
    if local && !browser {
        text = text.line(start);
    }
    // As an address, because it is compared letter by letter.
    text.rows(&[Row::address("Code", &asked.code)])
        .waiting(&format!("{enter}Waiting…"))
}

pub(crate) fn signed_in(answer: &Value, here: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let mut text = Text::done(&format!("Signed in as {}", called(answer)));
    if answer["earlier_session"] == "may_be_open" {
        let earlier = "The session that this terminal had before may still be open. You can end it \
                       in the app, under Settings, You.";
        text = text.line(earlier);
    }
    text = logout::still_kept(text, answer);
    if answer["instead_of"].is_string() {
        text = text.line(&format!(
            "This is the instance that you know as {}. Commands use the new address from now on, \
             and both work.",
            said("instead_of")
        ));
    }
    if answer["needs_on"] == true {
        let several = "You are signed in at several instances, and none is your default. Name one \
                       in each command with --on, or choose one for all of them.";
        let choose = format!("instance use {}", said("address"));
        return text.line(several).next(&here.command(&choose));
    }
    text.next(&here.command("workspace list"))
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

    /// Anything else would take the place of a session that works.
    #[test]
    fn only_a_whole_session_signs_in() {
        let asked = Waiting {
            address: String::new(),
            instance_id: "a1".to_owned(),
            secret: String::new(),
            link: String::new(),
            code: String::new(),
            until: 0,
            pause: 3,
        };
        let signs_in = |username: &str, token: &str| {
            let answer = json!({ "status": "allowed", "instance_id": "a1", "username": username });
            allowed(&asked, &answer, Some(Session::Token(token.to_owned()))).is_some()
        };
        let whole = "0123456789abcdef0123456789abcdef";
        assert!(signs_in("nora", whole));
        assert!(!signs_in("", whole));
        for token in ["", " ", "(hidden)", &whole[1..], &whole.to_uppercase()] {
            assert!(!signs_in("nora", token), "{token:?}");
        }
    }

    #[test]
    fn the_question_and_the_answer_look_like_this() {
        let asked = Waiting {
            address: String::new(),
            instance_id: String::new(),
            secret: String::new(),
            link: "https://blocks.example.com/connect/00112233445566778899aabbccddeeff".to_owned(),
            code: "BXKR-PMTW".to_owned(),
            until: 0,
            pause: 3,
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
        assert!(
            elsewhere.contains("the address that others use"),
            "{elsewhere}"
        );
        let here = question(&asked, true, true).render(false);
        assert!(!here.contains("others"), "{here}");

        let done = signed_in(&json!({ "username": "nora\u{1b}[2J" }), &Here::default());
        let done = done.render(false);
        assert!(done.starts_with("\n  ✓ Signed in as nora[2J\n"), "{done}");
        assert!(done.contains(" workspace list\n"), "{done}");
    }
}
