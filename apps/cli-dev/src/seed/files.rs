//! Use the same transfer as `file add`. An agent with a local document works in a terminal.
use serde_json::{Value, json};
use snowblocks_cli::{Caller, Outcome, Session};

use super::records::{record, save_as};
use super::{Seed, agents};

pub(super) async fn upload(
    seed: &Seed<'_>,
    person: &'static str,
    workspace: &'static str,
    name: &str,
    about: Vec<Value>,
    assisted: bool,
) -> Result<String, Outcome> {
    let within = seed.within(person, workspace).await?;
    let mut caller = seed.ours.seat(seed.app, person).await?;
    if assisted {
        caller.session = terminal(seed, person).await?;
    }
    let saved = async {
        let path = format!("{}/src/seed/files/{name}", env!("CARGO_MANIFEST_DIR"));
        let (name, upload) =
            snowblocks_cli::upload(seed.app, &caller.session, &json!(within), &path).await?;
        let mut file = record("file", None, &json!({"name": name, "about":about}));
        file.upload = Some(upload);
        let agent = assisted.then(|| agents::NAME.to_owned());
        save_as(seed, &caller, within, vec![file], agent).await
    }
    .await;
    if assisted {
        sign_out(seed, &caller).await?;
    }
    saved
}

async fn terminal(seed: &Seed<'_>, person: &str) -> Result<Session, Outcome> {
    let (link, secret) = snowblocks_cli::start_terminal(seed.app).await?;
    let answer = json!({
        "actor":seed.actor(person).await?, "request":link.rsplit('/').next(), "allow":true,
    });
    seed.call::<()>("answerTerminalSignIn", Some(person), &answer)
        .await?;
    let collect = seed.app.operation("collectTerminalSession")?;
    let request = serde_json::Map::from_iter([
        ("instance_id".to_owned(), json!(seed.instance_id)),
        ("secret".to_owned(), secret.into()),
    ]);
    match seed.app.send(collect, &request, None).await {
        (Outcome::Done(_), Some(session)) => Ok(session),
        (Outcome::Done(_), None) => Err(super::deals::wrong("The terminal got no session.")),
        (failed, _) => Err(failed),
    }
}

async fn sign_out(seed: &Seed<'_>, caller: &Caller) -> Result<(), Outcome> {
    let sessions: Vec<Value> = seed
        .call_as("listSessions", Some(caller), &json!({}))
        .await?;
    let current = sessions
        .iter()
        .find(|s| s["current"] == true)
        .ok_or_else(|| super::deals::wrong("The terminal has no current session."))?;
    seed.call_as(
        "revokeSession",
        Some(caller),
        &json!({"session_id":current["id"]}),
    )
    .await
}
