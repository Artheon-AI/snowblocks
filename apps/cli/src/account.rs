//! The group `account` in a terminal, with what only a terminal does: reading a photo from a file and
//! asking for a password.
use serde_json::{Value, json};
use snowblocks_actions::account::{self as shared, about, own, twice};

use crate::app::quoted;
use crate::ask::{Given, Wanted, text};
use crate::client::options;
use crate::logout;
use crate::lookup::short;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::person::{self, called};
use crate::picture;
use crate::table::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::words::time;
use crate::work::Work;

pub(crate) const GROUP: Group = Group {
    name: shared::GROUP.name,
    about: shared::GROUP.about,
    commands: &[
        Entry::of(&shared::SHOW, "", Vec::new, shown),
        Entry::of(
            &shared::NAME,
            "Example:\n  NAME account name \"Nora Berg\"",
            || options(&shared::NAME, &["name"]),
            name_changed,
        ),
        Entry::of(
            &shared::PHOTO,
            "Examples:\n  NAME account photo portrait.jpg\n  NAME account photo --remove",
            || options(&shared::PHOTO, &["file"]),
            photo_changed,
        )
        .by(|work| Box::pin(change_photo(work))),
        Entry::of(
            &shared::EMAIL,
            "In a terminal it asks for your password. Elsewhere, write the password to \
             standard input and add a dash:\n  \
             NAME account email nora@example.com - < FILE",
            || options(&shared::EMAIL, &["email", "password"]),
            email_changed,
        )
        .by(|work| Box::pin(change_email(work))),
        Entry::of(
            &shared::PASSWORD,
            "In a terminal it asks for both passwords. Elsewhere, write the current one and \
             the new one to standard input, each on a line of its own, and add a dash:\n  \
             printf '%s\\n' \"$CURRENT\" \"$NEW\" | NAME account password -\n\n\
             The new password needs at least 15 characters.",
            || {
                let both = options(&shared::PASSWORD, &["password"]).into_iter();
                both.map(|one| one.help("Read both passwords from standard input"))
                    .collect()
            },
            password_changed,
        )
        .by(|work| Box::pin(change_password(work))),
        Entry::of(&shared::SESSIONS, "", Vec::new, listed),
        Entry::of(
            &shared::END,
            "Ending the session of this terminal is the same as NAME logout.\n\n\
             Example:\n  NAME account end \"Firefox on Linux\"",
            || options(&shared::END, &["session"]),
            ended,
        )
        .by(|work| Box::pin(end(work))),
    ],
    refusals: shared::GROUP.refusals,
};

async fn change_photo(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let image = picture::given(work)?;
    let account = own(work.shared()).await?;
    let from = &account["photo"];
    let photo = if let Some(image) = image {
        let values = json!({ "from": from, "image": image });
        work.call("setPhoto", values).await?;
        // The instance names the new one.
        own(work.shared())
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
    let from = own(work.shared()).await?["email"].take();
    let to = work.text("email").unwrap_or_default();
    let password = work.password(&Wanted {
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
    own(work.shared()).await?;
    let given = work.person.read_input(&Wanted {
        what: "current password",
        how: "Write the current password and the new one to standard input, each on a line of its \
              own, and add a dash.",
        example: "account password -".to_owned(),
    }, work.text("password"))?;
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

async fn end(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let found = shared::session(work.shared()).await?;
    // A session of --as is no sign-in of this terminal.
    if found["current"] == true && work.caller().option.is_none() {
        return match logout::leave(work.app).await? {
            Outcome::Done(answer) => Ok(json!({ "ended": found, "signed_out": answer })),
            failed => Err(failed),
        };
    }
    shared::end(work.shared(), &found).await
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
