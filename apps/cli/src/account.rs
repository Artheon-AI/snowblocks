//! The group `account`: what someone sees and changes about their own account.
use clap::Arg;
use serde_json::{Value, json};

use crate::app::quoted;
use crate::ask::{Given, Wanted, text};
use crate::logout;
use crate::lookup::{one, short};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::person::{self, called};
use crate::picture;
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text, counted};
use crate::words::time;
use crate::work::Work;

const WHO: &str = "Only the person themselves can do this with their account.";

pub(crate) const WRONG_PASSWORD: Refusal = Refusal {
    reason: "wrong_password",
    message: "This is not your current password, so nothing was changed.",
    next: "Run it again with the password that you sign in with now.",
};

pub(crate) const GROUP: Group = Group {
    name: "account",
    about: "Shows and changes your own account, and ends sessions.",
    commands: &[
        Entry {
            action: None,
            name: "show",
            about: "Shows your name, your email address and the recent changes to your account.",
            help: "",
            operations: &["getAccount"],
            who: WHO,
            look: None,
            options: Vec::new,
            run: |work| Box::pin(show(work)),
            text: shown,
        },
        Entry {
            action: None,
            name: "name",
            about: "Changes your name, which everyone in your workspaces sees.",
            help: "It has 1 to 100 characters. You still sign in with your username, and that \
                   stays as it is.\n\n\
                   Example:\n  NAME account name \"Nora Berg\"",
            operations: &["changeName"],
            who: WHO,
            look: Some("account show"),
            options: || {
                let name = Arg::new("name").value_name("NAME").required(true);
                vec![name.help("Your new name")]
            },
            run: |work| Box::pin(change_name(work)),
            text: name_changed,
        },
        Entry {
            action: None,
            name: "photo",
            about: "Sets or removes your photo.",
            help: "Whoever sees your name sees it too. Snowblocks keeps only a small square from \
                   the middle, without what the file says about where it was taken.\n\n\
                   Examples:\n  NAME account photo portrait.jpg\n  NAME account photo --remove",
            operations: &["setPhoto", "removePhoto"],
            who: WHO,
            look: Some("account show"),
            options: picture::options,
            run: |work| Box::pin(change_photo(work)),
            text: photo_changed,
        },
        Entry {
            action: None,
            name: "email",
            about: "Changes the email address that you sign in with.",
            help: "In a terminal it asks for your password. Elsewhere, write the password to \
                   standard input and add a dash:\n  \
                   NAME account email nora@example.com - < FILE",
            operations: &["changeEmail"],
            who: WHO,
            look: Some("account show"),
            options: || {
                let email = Arg::new("email").value_name("ADDRESS").required(true);
                vec![email.help("The new address"), password()]
            },
            run: |work| Box::pin(change_email(work)),
            text: email_changed,
        },
        Entry {
            action: None,
            name: "password",
            about: "Changes your password and signs you out everywhere else.",
            help: "In a terminal it asks for both passwords. Elsewhere, write the current one and \
                   the new one to standard input, each on a line of its own, and add a dash:\n  \
                   printf '%s\\n' \"$CURRENT\" \"$NEW\" | NAME account password -\n\n\
                   The new password needs at least 15 characters.",
            operations: &["changePassword"],
            who: WHO,
            look: Some("account show"),
            options: || vec![password().help("Read both passwords from standard input")],
            run: |work| Box::pin(change_password(work)),
            text: password_changed,
        },
        Entry {
            action: None,
            name: "sessions",
            about: "Lists your sessions, which are the places where you are signed in.",
            help: "",
            operations: &["listSessions"],
            who: WHO,
            look: None,
            options: Vec::new,
            run: |work| Box::pin(sessions(work)),
            text: listed,
        },
        Entry {
            action: None,
            name: "end",
            about: "Ends one of your sessions.",
            help: "Ending the session of this terminal is the same as NAME logout.\n\n\
                   Example:\n  NAME account end \"Firefox on Linux\"",
            operations: &["revokeSession"],
            who: WHO,
            look: Some("account sessions"),
            options: || {
                let arg = Arg::new("session").value_name("SESSION").required(true);
                vec![arg.help("Its name, or the start of its ID if several have that name")]
            },
            run: |work| Box::pin(end(work)),
            text: ended,
        },
    ],
    refusals: &[
        WRONG_PASSWORD,
        picture::CHANGED,
        picture::INVALID,
        picture::TOO_LARGE,
        picture::TOO_MANY_PIXELS,
        Refusal {
            reason: "invalid_name",
            message: "This cannot be your name, so nothing was changed.",
            next: "Use 1 to 100 characters that people can see, on one line and without \
                   characters that turn text around.",
        },
        Refusal {
            reason: "name_changed",
            message: "Your name was changed meanwhile, so nothing was changed.",
            next: "Look at your account again, then decide.",
        },
        Refusal {
            reason: "invalid_password",
            message: "The new password is too easy to guess, or not of the right length.",
            next: "Use 15 to 256 characters, and nothing like a common password, your username or \
                   your email address.",
        },
        Refusal {
            reason: "invalid_email",
            message: "This is not a whole email address.",
            next: "Give one such as name@example.com.",
        },
        Refusal {
            reason: "email_taken",
            message: "Someone here has this email address already, so nothing was changed.",
            next: "Use another one.",
        },
        Refusal {
            reason: "access_changed",
            message: "Your email address was changed meanwhile, so nothing was changed.",
            next: "Look at your account again, then decide.",
        },
    ],
};

/// Its name keeps it out of the record, also when someone types a password here.
pub(crate) fn password() -> Arg {
    let arg = Arg::new("password").value_name("-");
    arg.help("Read the password from standard input")
}

/// Your account, or the refusal that says that your session ended. Before anyone types a password.
async fn own(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("getAccount", actor).await
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    own(work).await
}

async fn change_name(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let account = own(work).await?;
    let values = json!({ "from": account["name"], "name": work.text("name") });
    work.call("changeName", values).await?;
    // As the instance keeps it, which leaves out the spaces around it.
    let saved = own(work).await.ok();
    let name = saved.map_or_else(|| work.text("name").into(), |saved| saved["name"].clone());
    Ok(json!({
        "username": account["username"], "name": name, "was": { "name": account["name"] },
    }))
}

async fn change_photo(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let image = picture::given(work)?;
    let account = own(work).await?;
    let from = &account["photo"];
    let photo = if let Some(image) = image {
        let values = json!({ "from": from, "image": image });
        work.call("setPhoto", values).await?;
        // The instance names the new one.
        own(work)
            .await
            .map_or(Value::Null, |mut saved| saved["photo"].take())
    } else {
        if !from.is_null() {
            work.call("removePhoto", json!({ "from": from })).await?;
        }
        Value::Null
    };
    Ok(json!({
        "username": account["username"], "name": account["name"], "photo": photo,
        "removed": work.text("file").is_none(), "was": { "photo": from },
    }))
}

async fn change_email(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let from = own(work).await?["email"].take();
    let to = work.text("email").unwrap_or_default();
    let password = work.secret(&Wanted {
        option: "password",
        what: "current password",
        how: Wanted::HOW,
        example: format!("account email {} -", quoted(to)),
    })?;
    let values = json!({ "from": from, "email": to, "password": password });
    work.call("changeEmail", values).await?;
    let name = &work.caller().name;
    Ok(json!({ "username": name, "email": to, "was": { "email": from } }))
}

async fn change_password(work: &mut Work<'_>) -> Result<Value, Outcome> {
    own(work).await?;
    let given = work.given(&Wanted {
        option: "password",
        what: "current password",
        how: "Write the current password and the new one to standard input, each on a line of its \
              own, and add a dash.",
        example: "account password -".to_owned(),
    })?;
    let (current, new) = match given {
        Given::Input(text) => two(&text)?,
        Given::Typed(unseen) => {
            let first = "This signs you out everywhere else, and you stay signed in here.";
            output::ask(&Text::default().line(first));
            let current = unseen.ask("current password", "")?;
            let new = unseen.ask("new password", " of at least 15 characters")?;
            if unseen.ask("new password", " once more")? != new {
                return Err(Problem::new(
                    "passwords_differ",
                    "The new password was not the same both times, so nothing was changed.",
                    "Run it again.",
                )
                .into());
            }
            (current, new)
        }
    };
    let values = json!({ "current": current, "password": new });
    work.call("changePassword", values).await?;
    let name = &work.caller().name;
    Ok(json!({ "username": name, "changed": "password", "other_sessions": "ended" }))
}

/// The current password and the new one, each on a line of its own.
fn two(input: &str) -> Result<(String, String), Problem> {
    let lines: Vec<_> = input.lines().collect();
    if let [current, new] = lines[..]
        && !current.is_empty()
        && !new.is_empty()
    {
        return Ok((current.to_owned(), new.to_owned()));
    }
    let count = counted(lines.len(), "line");
    Err(Problem::new(
        "no_input",
        format!("Standard input has {count} instead of two passwords, so nothing was changed."),
        "Write the current password on the first line and the new one on the second.",
    ))
}

async fn all(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("listSessions", actor).await
}

async fn sessions(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let sessions = all(work).await?;
    Ok(json!({ "username": work.caller().name, "sessions": sessions }))
}

async fn end(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let sessions = all(work).await?;
    let found = find(&sessions, work.text("session").unwrap_or_default())?;
    // A session of --as is no sign-in of this terminal.
    if found["current"] == true && work.caller().option.is_none() {
        return match logout::leave(work.app).await? {
            Outcome::Done(answer) => Ok(json!({ "ended": found, "signed_out": answer })),
            failed => Err(failed),
        };
    }
    let id = json!({ "session_id": found["id"] });
    work.call("revokeSession", id).await?;
    Ok(json!({ "ended": found }))
}

/// The one session with this name or ID, or with an ID that starts like this.
fn find(sessions: &Value, wanted: &str) -> Result<Value, Problem> {
    let sessions = sessions.as_array().map_or(&[][..], Vec::as_slice);
    let id = wanted.to_lowercase();
    let whole = |session: &&Value| text(&session["id"]) == id;
    if let Some(session) = sessions.iter().find(whole) {
        return Ok(session.clone());
    }
    let known: Vec<_> = sessions
        .iter()
        .map(|session| {
            // Where the ID stands in for the name, someone still wants to read that.
            let about = if twice(sessions, session) {
                format!("{}, {}", text(&session["device"]), about(session))
            } else {
                about(session)
            };
            json!({
                "id": short(&session["id"]), "name": session["device"], "about": about, "whole": session,
            })
        })
        .collect();
    let by_id = known.iter().any(|one| one["id"] == id.as_str());
    let wanted = if by_id { &id } else { wanted };
    Ok(one("session", wanted, &known, "id", "name")?["whole"].take())
}

/// Whether another session has the same name.
fn twice(sessions: &[Value], session: &Value) -> bool {
    let same = |one: &&Value| one["device"] == session["device"];
    sessions.iter().filter(same).count() > 1
}

fn about(session: &Value) -> String {
    let since = format!("since {}", time(text(&session["created_at"])));
    if session["current"] == true {
        since + ", this one"
    } else {
        since
    }
}

fn shown(answer: &Value, here: &Here) -> Text {
    let events = answer["events"].as_array().into_iter().flatten();
    let events: Vec<_> = events
        .map(|event| {
            Row::new(
                &time(text(&event["at"])),
                &happened(event, text(&answer["username"])),
            )
        })
        .collect();
    let mut about = vec![
        Row::new("Name", text(&answer["name"])),
        Row::new("Email address", text(&answer["email"])),
    ];
    if !answer["photo"].is_null() {
        about.push(Row::new("Photo", "Set"));
    }
    let account = Text::title(text(&answer["username"]), "").rows(&about);
    if events.is_empty() {
        return account.next(&here.command("account sessions"));
    }
    account
        .rows(&events)
        .line("If one of these was not you, change your password.")
        .next(&here.command("account password"))
}

/// As the app says it.
fn happened(event: &Value, username: &str) -> String {
    let by = |nobody: &str| {
        if event["by"].is_null() {
            nobody.to_owned()
        } else {
            called(&event["by"])
        }
    };
    let what = match text(&event["what"]) {
        "password_changed" => "You changed your password".to_owned(),
        "password_reset" => format!(
            "A new password was set with a link from {}",
            by("an administrator")
        ),
        "password_recovered" => {
            "Your password was replaced on the machine that runs Snowblocks".to_owned()
        }
        "email_changed" => "You changed your email address".to_owned(),
        "link_made" => format!("{} made a link for a new password", by("An administrator")),
        "link_cancelled" => format!(
            "{} stopped a link for a new password",
            by("An administrator")
        ),
        "administrator_made" => {
            format!("{} made you an administrator", by("An administrator"))
        }
        "administrator_removed" if event["by"]["username"] == username => {
            "You stopped being an administrator".to_owned()
        }
        "administrator_removed" => {
            format!("{} removed you as an administrator", by("An administrator"))
        }
        other => other.replace('_', " "),
    };
    match event["times"].as_i64() {
        Some(times) if times > 1 => format!("{what}, {times} times that day"),
        _ => what,
    }
}

fn name_changed(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["name"]);
    let done = Text::done(&format!("Your name is {name} now"));
    let done = if person::name(answer).is_some() {
        let username = text(&answer["username"]);
        done.line(&format!("You still sign in as {username}."))
    } else {
        done
    };
    done.next(&here.command("account show"))
}

fn photo_changed(answer: &Value, here: &Here) -> Text {
    let done = match (&answer["removed"], &answer["was"]["photo"]) {
        (Value::Bool(true), Value::Null) => "You have no photo",
        (Value::Bool(true), _) => "Your photo is removed",
        _ => "Your photo is saved",
    };
    Text::done(done).next(&here.command("account show"))
}

fn email_changed(answer: &Value, here: &Here) -> Text {
    let email = text(&answer["email"]);
    Text::done(&format!("Your email address is {email} now"))
        .line("Sign in with it or with your username.")
        .next(&here.command("account show"))
}

fn password_changed(_: &Value, here: &Here) -> Text {
    Text::done("Your password is changed")
        .line("You are signed out everywhere else, and you stay signed in here.")
        .next(&here.command("account sessions"))
}

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["sessions"].as_array().map_or(&[][..], Vec::as_slice);
    let count = counted(all.len(), "session");
    let rows: Vec<_> = all
        .iter()
        .map(|one| {
            let mut about = about(one);
            // What to type, where the name is not enough.
            if twice(all, one) {
                about = format!("{}, {about}", short(&one["id"]));
            }
            Row::new(text(&one["device"]), &about)
        })
        .collect();
    Text::title(text(&answer["username"]), &count)
        .rows(&rows)
        .next(&here.command("account end SESSION"))
}

fn ended(answer: &Value, here: &Here) -> Text {
    let signed_out = &answer["signed_out"];
    if signed_out.is_object() {
        return logout::signed_out(signed_out, here);
    }
    let device = text(&answer["ended"]["device"]);
    let done = Text::done(&format!("Ended the session {device}"));
    if answer["ended"]["current"] == true {
        return done;
    }
    done.next(&here.command("account sessions"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn some_sessions() -> Value {
        let session = |id: &str, device, current| {
            json!({
                "id": format!("{id}-1111-4222-8333-444455556666"), "device": device,
                "current": current, "created_at": "2030-01-31T09:30:00.000Z",
            })
        };
        json!([
            session("0b9d7c1e", "CLI on aspen-vps", true),
            session("1c0e8d2f", "Chrome on Mac", false),
            session("2d1f9e30", "Chrome on Mac", false),
        ])
    }

    #[test]
    fn a_session_is_known_by_its_name_or_the_start_of_its_id() {
        let sessions = some_sessions();
        let id = |wanted| find(&sessions, wanted).map(|one| one["id"].clone());
        assert_eq!(id("CLI on aspen-vps").unwrap(), sessions[0]["id"]);
        assert_eq!(id("2d1f9e30").unwrap(), sessions[2]["id"]);
        assert_eq!(id("2D1F9E30").unwrap(), sessions[2]["id"]);
        assert_eq!(id(text(&sessions[1]["id"])).unwrap(), sessions[1]["id"]);

        // Two have this name, so someone has to choose.
        let both = Outcome::from(id("Chrome on Mac").unwrap_err()).output(None);
        assert_eq!(both["error"], "ambiguous_name");
        assert_eq!(
            both["choices"],
            json!([
                { "id": "1c0e8d2f", "name": "Chrome on Mac", "about": "Chrome on Mac, since 2030-01-31 09:30 UTC" },
                { "id": "2d1f9e30", "name": "Chrome on Mac", "about": "Chrome on Mac, since 2030-01-31 09:30 UTC" },
            ])
        );
        // One that ended is not another one that starts alike.
        let gone = "2d1f9e30-9999-4222-8333-444455556666";
        assert_eq!(id(gone).unwrap_err().error, "unknown_name");
    }

    #[test]
    fn a_list_marks_this_session_and_tells_the_same_names_apart() {
        let answer = json!({ "username": "nora", "sessions": some_sessions() });
        assert_eq!(
            listed(&answer, &Here::default()).render(false),
            "
  nora  3 sessions

  CLI on aspen-vps  since 2030-01-31 09:30 UTC, this one
  Chrome on Mac     1c0e8d2f, since 2030-01-31 09:30 UTC
  Chrome on Mac     2d1f9e30, since 2030-01-31 09:30 UTC

  Next:  account end SESSION

"
        );
    }

    #[test]
    fn an_account_says_what_happened_to_it() {
        let event = |what, by, times| json!({ "what": what, "by": by, "times": times, "at": "2030-01-31T09:30:00.000Z" });
        let adam = json!({ "username": "adam", "name": "Adam West" });
        let nora = json!({ "username": "nora", "name": "Nora Berg" });
        let mut answer = json!({
            "username": "nora", "name": "Nora Berg", "email": "nora@example.com",
            "events": [
                event("password_reset", &adam, 1),
                event("link_made", &adam, 2),
                event("administrator_made", &adam, 1),
                event("administrator_removed", &nora, 1),
                event("administrator_removed", &adam, 1),
            ],
        });
        assert_eq!(
            shown(&answer, &Here::default()).render(false),
            "
  nora

  Name           Nora Berg
  Email address  nora@example.com

  2030-01-31 09:30 UTC  A new password was set with a link from Adam West (adam)
  2030-01-31 09:30 UTC  Adam West (adam) made a link for a new password, 2 times
                        that day
  2030-01-31 09:30 UTC  Adam West (adam) made you an administrator
  2030-01-31 09:30 UTC  You stopped being an administrator
  2030-01-31 09:30 UTC  Adam West (adam) removed you as an administrator

  If one of these was not you, change your password.

  Next:  account password

"
        );
        answer["events"] = json!([]);
        let text = shown(&answer, &Here::default()).render(false);
        assert!(
            text.ends_with("nora@example.com\n\n  Next:  account sessions\n\n"),
            "{text}"
        );
    }

    #[test]
    fn two_passwords_have_a_line_each() {
        let pair = |input| two(input).ok();
        let expected = Some(("one word".to_owned(), " two ".to_owned()));
        assert_eq!(pair("one word\n two "), expected);
        assert_eq!(pair("one word\r\n two "), expected);
        for wrong in ["", "one", "one\n", "\ntwo", "one\ntwo\nthree"] {
            assert_eq!(pair(wrong), None, "{wrong:?}");
        }
    }
}
