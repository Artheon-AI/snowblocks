#![expect(clippy::unwrap_used, reason = "what a test needs fails at once")]
//! What a command does on a server that is older than this program. No command of today needs a
//! newer server, so this is a program of tomorrow, with the same commands and one level more.
//! `apps/web/test/levels.mts` tries the built program, also where the two do not fit at all.
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::{Request, State};
use axum::{Json, Router};
use serde_json::{Value, json};
use snowblocks_cli::{
    App, Call, Caller, KeptIn, Outcome, Pending, Problem, Program, Released, Session, Store, Words,
    command, document, operations, run,
};
use snowblocks_local::levels::{Added, Client};

const ID: &str = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";

struct Tomorrow;

impl Program for Tomorrow {
    fn words(&self) -> &'static Words {
        Released.words()
    }
    fn levels(&self) -> &'static Client {
        &Client {
            level: 2,
            oldest_server: 1,
            added: &[
                Added {
                    path: "/api/workspaces/{workspace_id}/blocks/remove",
                    field: None,
                    level: 2,
                },
                Added {
                    path: "/api/workspaces/{workspace_id}/blocks/edit",
                    field: Some("glyph"),
                    level: 2,
                },
            ],
        }
    }
    fn caller<'a>(&'a self, _: &'a App<'_>) -> Pending<'a, Option<Caller>> {
        let session = Session::Token("synthetic".to_owned());
        let name = "nora".to_owned();
        Box::pin(async move {
            Ok(Some(Caller {
                name,
                session,
                option: None,
                kept_in: KeptIn::Keychain,
            }))
        })
    }
    /// Nobody signs in or chooses anything here.
    fn store(&self) -> Result<Store, Problem> {
        Ok(Store::at(
            PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("levels"),
        ))
    }
    fn keep(&self, _: &App<'_>, _: &str, _: &str) -> Result<(), Problem> {
        unreachable!("nobody signs in here")
    }
}

type Seen = Arc<Mutex<Vec<String>>>;

/// An instance with one workspace and one block, as far as these commands look.
async fn answer(State((level, seen)): State<(u32, Seen)>, request: Request) -> Json<Value> {
    let path = request.uri().path().to_owned();
    seen.lock().unwrap().push(path.clone());
    let block = json!({ "block_id": ID, "version": 1, "name": "CRM", "paint": "blue",
        "destination": "https://crm.example/", "glyph": null });
    Json(match path.rsplit('/').next().unwrap() {
        "health" => json!({ "status": "ok", "api_level": level, "oldest_client_level": 1 }),
        "readiness" => {
            json!({ "status": "signed_in", "instance_id": ID, "account_id": ID, "username": "nora", "name": "nora" })
        }
        "workspaces" => json!({ "can_create": false, "workspaces": [
            { "workspace_id": ID, "membership_id": ID, "name": "North", "role": "owner" },
        ] }),
        "blocks" => json!({ "position": 1, "mark": "first", "restored": false, "blocks": [block],
            "layout": { "version": 0, "entries": [], "off": [], "changed": {} },
            "workspace": { "name": "North", "version": 0 } }),
        _ => json!({ "position": 2, "block": block }),
    })
}

/// Serve an instance of this level, and give its address and the paths it was asked for.
async fn serve(level: u32) -> (String, Seen) {
    let seen = Seen::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let router = Router::new()
        .fallback(answer)
        .with_state((level, seen.clone()));
    tokio::spawn(async move { axum::serve(listener, router).await });
    (address, seen)
}

/// The exit code and the JSON of a command.
async fn tomorrow(address: &str, words: &[&str]) -> (u8, Value) {
    let operations = operations(&document().unwrap());
    let line = [&["snowblocks"], words, &["--on", address]].concat();
    let typed = command(Tomorrow.words(), &operations)
        .try_get_matches_from(line)
        .unwrap();
    let outcome = run(&Tomorrow, operations, &typed, &mut Call::default()).await;
    let outcome = outcome.unwrap_or_else(Outcome::NotRun);
    (outcome.exit_code(), outcome.output(None))
}

#[tokio::test]
async fn on_an_older_server_only_what_it_lacks_stops() {
    let (address, seen) = serve(1).await;
    // A command, and the operation by its name.
    for words in [
        &["block", "remove", "CRM"][..],
        &["api", "removeBlock", "--block", "CRM"],
    ] {
        let (code, said) = tomorrow(&address, words).await;
        assert_eq!(
            (code, &said["error"]),
            (2, &json!("needs_newer_server")),
            "{said}"
        );
        assert_eq!(said["outcome"], "not_run");
        assert!(
            said["next"].as_str().unwrap().contains("administrator"),
            "{said}"
        );
    }
    assert!(
        !seen
            .lock()
            .unwrap()
            .iter()
            .any(|path| path.ends_with("/remove"))
    );

    // A new field stops the command only if it is used.
    let (code, said) = tomorrow(&address, &["block", "edit", "CRM", "--icon", "book"]).await;
    assert_eq!(
        (code, &said["error"]),
        (2, &json!("needs_newer_server")),
        "{said}"
    );
    assert_eq!(said["field"], "glyph");
    assert!(
        !seen
            .lock()
            .unwrap()
            .iter()
            .any(|path| path.ends_with("/edit"))
    );
    for words in [
        &["block", "edit", "CRM", "--name", "Sales"][..],
        &["block", "list"],
    ] {
        let (code, said) = tomorrow(&address, words).await;
        assert_eq!(code, 0, "{said}");
    }
    assert!(
        seen.lock()
            .unwrap()
            .iter()
            .any(|path| path.ends_with("/edit"))
    );
}

#[tokio::test]
async fn a_command_that_the_server_lacks_stops_before_it_does_anything() {
    let (address, seen) = serve(1).await;
    tomorrow(&address, &["block", "remove", "CRM"]).await;
    assert_eq!(*seen.lock().unwrap(), ["/api/health"]);
}

#[tokio::test]
async fn a_server_that_knows_it_gets_all_of_it() {
    let (address, _) = serve(2).await;
    for words in [
        &["block", "remove", "CRM"][..],
        &["block", "edit", "CRM", "--icon", "book"],
    ] {
        let (code, said) = tomorrow(&address, words).await;
        assert_eq!(code, 0, "{said}");
    }
}
