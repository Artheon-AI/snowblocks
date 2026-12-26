//! The group `account`: what someone sees and changes about their own account.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::lookup::{one, short};
use crate::outcome::{Outcome, Problem};
use crate::picture;
use crate::text;
use crate::words::time;
use crate::work::Work;

const WHO: &str = "Only the person themselves can do this with their account.";
/// Why no agent does what asks for a password.
pub(crate) const PASSWORD_FIRST: &str =
    "It asks for the password of the person, which belongs in no conversation with an agent.";

pub const WRONG_PASSWORD: Refusal = Refusal {
    reason: "wrong_password",
    message: "This is not your current password, so nothing was changed.",
    next: "Run it again with the password that you sign in with now.",
};

pub const GROUP: Group = Group {
    name: "account",
    about: "Shows and changes your own account, and ends sessions.",
    actions: &[SHOW, NAME, PHOTO, EMAIL, PASSWORD, SESSIONS, END],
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
            next: "Look at your account again with {account show}, then decide.",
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
            next: "Look at your account again with {account show}, then decide.",
        },
    ],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows your name, your email address and the recent changes to your account.",
    more: "It says who made a change if that was an instance administrator.",
    arguments: &[],
    in_workspace: false,
    operations: &["getAccount"],
    effect: Effect::Reads,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(own(work))),
};

pub const NAME: Action = Action {
    name: "name",
    about: "Changes your name, which everyone in your workspaces sees.",
    more: "It has 1 to 100 characters. You still sign in with your username, and that stays as it \
           is.",
    arguments: &[Argument::text("name", "NAME", "Your new name").needed(Need::Required)],
    in_workspace: false,
    operations: &["changeName"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("account show"),
    run: Run::Everywhere(|work| Box::pin(change_name(work))),
};

pub const PHOTO: Action = Action {
    name: "photo",
    about: "Sets or removes your photo.",
    more: "Whoever sees your name sees it too. Snowblocks keeps only a small square from the \
           middle, without what the file says about where it was taken.",
    arguments: picture::ARGUMENTS,
    in_workspace: false,
    operations: &["setPhoto", "removePhoto"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("account show"),
    run: Run::InATerminal(picture::FROM_A_FILE),
};

pub const EMAIL: Action = Action {
    name: "email",
    about: "Changes the email address that you sign in with.",
    more: "",
    arguments: &[
        Argument::text("email", "ADDRESS", "The new address").needed(Need::Required),
        OWN_PASSWORD,
    ],
    in_workspace: false,
    operations: &["changeEmail"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("account show"),
    run: Run::InATerminal(PASSWORD_FIRST),
};

pub const PASSWORD: Action = Action {
    name: "password",
    about: "Changes your password and signs you out everywhere else.",
    more: "",
    arguments: &[OWN_PASSWORD],
    in_workspace: false,
    operations: &["changePassword"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("account show"),
    run: Run::InATerminal(PASSWORD_FIRST),
};

pub const SESSIONS: Action = Action {
    name: "sessions",
    about: "Lists your sessions, which are the places where you are signed in.",
    more: "They are browsers, desktop apps and terminals. {agent list} has the agents.",
    arguments: &[],
    in_workspace: false,
    operations: &["listSessions"],
    effect: Effect::Reads,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(sessions(work))),
};

pub const END: Action = Action {
    name: "end",
    about: "Ends one of your sessions.",
    more: "Whoever uses it has to sign in again there.",
    arguments: &[Argument::text(
        "session",
        "SESSION",
        "Its name, or the start of its ID if several have that name",
    )
    .needed(Need::Required)],
    in_workspace: false,
    operations: &["revokeSession"],
    effect: Effect::Removes,
    who: WHO,
    look: Some("account sessions"),
    run: Run::Everywhere(|work| {
        Box::pin(async {
            let session = session(work).await?;
            end(work, &session).await
        })
    }),
};

/// The password of whoever acts.
pub(crate) const OWN_PASSWORD: Argument =
    Argument::new("password", "PASSWORD", Kind::Secret, "Your password").needed(Need::Required);

/// Your account. Before anyone types a password, this says whether their session ended.
///
/// # Errors
/// Gives the refusal, or says that nothing was changed.
pub async fn own(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("getAccount", actor).await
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

async fn all(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let actor = work.actor().await?;
    work.look("listSessions", actor).await
}

async fn sessions(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let sessions = all(work).await?;
    Ok(json!({ "username": work.username().await?, "sessions": sessions }))
}

/// The session that was named.
///
/// # Errors
/// Names those that fit or come close, if there is not exactly one.
pub async fn session(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let sessions = all(work).await?;
    Ok(find(&sessions, work.text("session").unwrap_or_default())?)
}

/// End a session that `session` found.
///
/// # Errors
/// Gives whatever became of it, if it was not done.
pub async fn end(work: &mut Work<'_>, session: &Value) -> Result<Value, Outcome> {
    let id = json!({ "session_id": session["id"] });
    work.call("revokeSession", id).await?;
    Ok(json!({ "ended": session }))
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
pub fn twice(sessions: &[Value], session: &Value) -> bool {
    let same = |one: &&Value| one["device"] == session["device"];
    sessions.iter().filter(same).count() > 1
}

/// What a list says beside its name.
pub fn about(session: &Value) -> String {
    let since = format!("since {}", time(text(&session["created_at"])));
    if session["current"] == true {
        since + ", this one"
    } else {
        since
    }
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
}
