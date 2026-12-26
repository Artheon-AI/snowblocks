//! The session of whoever signed in with `login`, and how it ends.
use serde_json::{Value, json};

use crate::app::App;
use crate::levels::is_misfit;
use crate::outcome::{Outcome, Problem};
use crate::program::Caller;
use crate::store::{SignIn, Store};

pub const OTHER_INSTANCE: &str = "other_instance";

/// What shows the instance who asks. It opens the account, so it is never printed.
#[derive(Clone)]
pub enum Session {
    /// What a browser would send, as `name=value`.
    Cookie(String),
    /// What `login` collects. The instance knows by it that no browser asks.
    Token(String),
}

/// Whoever signed in with `login`, if that was at the instance that this command is for.
///
/// # Errors
/// Fails if the instance there is another one by now. The session is not sent to it.
pub async fn signed_in(app: &App<'_>, store: &Store) -> Result<Option<Caller>, Problem> {
    let Some(kept) = store.sign_in(app.origin())? else {
        return Ok(None);
    };
    let same = same_instance(app, &kept.instance_id).await;
    same.map_err(|problem| {
        let mut who = json!({ "address": kept.address, "username": kept.username });
        store.kept_in(&kept).describe(&mut who);
        problem.with("signed_in", who)
    })?;
    app.expect(&kept.instance_id);
    caller(store, &kept).map(Some)
}

fn caller(store: &Store, kept: &SignIn) -> Result<Caller, Problem> {
    Ok(Caller {
        name: kept.username.clone(),
        session: Session::Token(store.token(kept)?),
        option: None,
        kept_in: store.kept_in(kept),
    })
}

/// Make sure that nothing goes to whoever has the address now.
pub(crate) async fn same_instance(app: &App<'_>, instance_id: &str) -> Result<(), Problem> {
    if app.identity().await? == instance_id {
        return Ok(());
    }
    Err(another(app))
}

pub(crate) fn another(app: &App<'_>) -> Problem {
    Problem::new(
        OTHER_INSTANCE,
        format!(
            "Another instance answers at {} now, so your session was not sent to it.",
            app.origin()
        ),
        format!(
            "Sign in there with {} login {}.",
            app.words().name,
            app.origin()
        ),
    )
}

/// Whether asking again changes nothing until someone did something, because the versions do not fit
/// or another instance answers.
pub(crate) fn ends_waiting(problem: &Problem) -> bool {
    is_misfit(problem) || problem.error == OTHER_INSTANCE
}

/// What became of a session at the instance.
pub(crate) enum Ended {
    Now,
    /// Someone else ended it, or its time was over.
    Before,
    /// Nobody can tell, and this is why.
    Unknown(String),
}

/// End the session of a sign-in at the instance. It stays here.
pub(crate) async fn end(app: &App<'_>, store: &Store, kept: &SignIn) -> Ended {
    match try_to_end(app, store, kept).await {
        Ok(()) => Ended::Now,
        Err(Outcome::Refused { reason, .. }) if reason == "unauthorized" => Ended::Before,
        Err(
            Outcome::Refused { message, .. }
            | Outcome::Wrong(Problem { message, .. })
            | Outcome::NotRun(Problem { message, .. })
            | Outcome::Unknown(Problem { message, .. }),
        ) => Ended::Unknown(message),
        Err(Outcome::Done(_)) => Ended::Unknown("The answer was not expected.".to_owned()),
    }
}

async fn try_to_end(app: &App<'_>, store: &Store, kept: &SignIn) -> Result<(), Outcome> {
    same_instance(app, &kept.instance_id).await?;
    let caller = caller(store, kept)?;
    let current = current(app, &caller).await?;
    let id = json!({ "session_id": current["id"] });
    done(app, "revokeSession", &caller, id).await.map(drop)
}

/// The session of this caller, as the instance lists it.
pub(crate) async fn current(app: &App<'_>, caller: &Caller) -> Result<Value, Outcome> {
    let sessions = done(app, "listSessions", caller, json!({})).await?;
    let all = sessions.as_array().into_iter().flatten();
    let current = all.into_iter().find(|session| session["current"] == true);
    // The list always has it, or the instance refuses to give one.
    Ok(current.cloned().unwrap_or_default())
}

/// Do one operation as this caller, for what no person typed.
pub(crate) async fn done(
    app: &App<'_>,
    operation: &str,
    caller: &Caller,
    values: Value,
) -> Result<Value, Outcome> {
    let mut values = match values {
        Value::Object(values) => values,
        _ => crate::Values::new(),
    };
    let operation = app.operation(operation)?;
    match app.call(operation, Some(caller), &mut values).await? {
        Outcome::Done(answer) => Ok(answer),
        failed => Err(failed),
    }
}
