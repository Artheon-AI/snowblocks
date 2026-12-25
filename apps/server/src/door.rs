//! Keeps everybody out while this server is updated. The program that updates says so in a file,
//! see `progress.rs` of `snowblocks-setup`. A new version runs behind the closed door before
//! anybody can use it, so that nobody saves anything that going back would lose.
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use http::header;
use serde::Deserialize;

use crate::platform::Failure;

/// How it is behind the door is no secret, and the program that updates needs to know.
const OPEN: [&str; 3] = [
    "/api/health",
    "/api/readiness",
    // The proxy keeps its certificates meanwhile.
    "/api/address/certificate",
];

/// Where people, terminals and agents get in. Everything else is the page and what describes us.
fn leads_in(path: &str) -> bool {
    path == "/mcp" || path.starts_with("/api/") || path.starts_with("/oauth/")
}

/// The end of the path of `followBlocks`.
const NEWS: &str = "/blocks/changes";

#[derive(Clone)]
pub(crate) struct Door(Option<Arc<PathBuf>>);

#[derive(Deserialize)]
struct Update {
    closed: bool,
}

impl Door {
    pub(crate) fn new(file: Option<PathBuf>) -> Self {
        Self(file.map(Arc::new))
    }

    /// Looked at each time, because the door closes and opens while the server runs. It is a small
    /// file, which the system has in memory.
    pub(crate) fn is_closed(&self) -> bool {
        let Some(file) = &self.0 else { return false };
        match std::fs::read(&**file) {
            // There was never an update.
            Err(error) if error.kind() == ErrorKind::NotFound => false,
            // One that nobody can read may have stopped halfway.
            Err(_) => true,
            Ok(text) => {
                serde_json::from_slice(&text).map_or(true, |Update { closed }: Update| closed)
            }
        }
    }
}

/// Nothing became of what a client sends meanwhile, and it can send the same again once the door is
/// open. The status is still that of a server error, because an earlier try may have been saved.
pub(crate) async fn keep_out(State(door): State<Door>, request: Request, next: Next) -> Response {
    let path = request.uri().path();
    // The page itself still comes. It is what tells people that they have to wait.
    let is_behind = leads_in(path) && !OPEN.contains(&path);
    // It only reads, and waits for news. The server stops right after the door closes and sends
    // everyone home. So this is how those who have Snowblocks open hear why it goes away.
    let waits = path.ends_with(NEWS);
    if is_behind && door.is_closed() {
        return updating();
    }
    let answer = next.run(request).await;
    if waits && door.is_closed() {
        return updating();
    }
    answer
}

fn updating() -> Response {
    ([(header::CACHE_CONTROL, "no-store")], Failure::Updating).into_response()
}
