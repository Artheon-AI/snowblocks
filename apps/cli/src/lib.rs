//! The commands of Snowblocks, for people and their agents. Two programs use them.
//!
//! `main.rs` is the one that people install. `apps/cli-dev` is ours and adds what only
//! development needs, so nothing of that may come here. `tests/released.rs` checks it.
//!
//! What someone can do is in the table of `crates/actions`, which the server uses too. Here is how
//! it looks in a terminal, and what only a terminal does.
//!
//! - `terminal` has a command for each action. Each group has a file, like `block`, and
//!   that of a native block is in `native_blocks`.
//! - `work` is what such a command works with: the person, what they typed and the workspace.
//! - `client` runs the shared actions as one person, over HTTP.
//! - `link` says who can open a link that hands someone access, for `invite` and `admin`.
//! - `ask` asks a person for a secret or a confirmation, and reads standard input.
//! - `output` decides between text and JSON, and `text` is the style of the text.
//! - `choice` says which instance and which workspace a command is for, and why. Every answer
//!   repeats it.
//! - `login`, `logout`, `status` and `instances` are about where this terminal is signed in, and
//!   `browser` opens it. `store` keeps the sessions and what someone chose for later commands, the
//!   sessions in the `keychain` of the system if there is one.
//! - `setup` makes this machine a server, with the crate `snowblocks-setup`. `select` is its
//!   question with a few answers.
//! - `server` looks after that server, with the same crate. `administrator` runs both of them with
//!   sudo when they change the system.
//! - `update` replaces this program with a newer version, and says that there is one.
//! - `api` is the group that runs any operation by its name.
//! - `program` is what the two programs do differently: which instance, whose session and where
//!   it is kept.
//! - `App` calls the instance as someone, once it knows that the two fit (`levels`).
mod account;
mod address;
mod admin;
mod administrator;
mod agent;
mod api;
mod app;
mod ask;
mod automated;
mod block;
mod browser;
mod choice;
mod client;
mod commands;
mod field;
mod file;
mod instance;
mod instances;
mod invite;
mod job;
mod keychain;
mod levels;
mod link;
mod login;
mod logout;
mod member;
mod native_blocks;
mod output;
mod picture;
mod program;
mod record;
mod select;
mod server;
mod session;
mod setup;
mod status;
mod store;
mod terminal;
mod text;
mod update;
mod version;
mod watch;
mod work;
mod workspace;

use std::io::Write;

use serde_json::Value;

pub use crate::api::values;
pub use crate::app::{App, Call};
pub use crate::commands::{EVERYWHERE, chosen, command, read, run};
pub use crate::file::upload;
pub use crate::login::start_terminal;
pub use crate::output::print;
pub use crate::program::{Caller, Pending, Program, Released, Words};
pub use crate::session::{OTHER_INSTANCE, Session, signed_in};
pub use crate::store::{KeptIn, Store};
pub use crate::terminal::{command_for, covers};
pub use crate::update::tell_of_newer;
pub use snowblocks_actions::meaning::{is_secret, new_id, once};
pub use snowblocks_actions::operations::{self, Field, Operation, Values, operations};
pub use snowblocks_actions::outcome::{Outcome, Problem};
pub use snowblocks_actions::refusal::{NEEDS_ATTENTION, STARTING};
use snowblocks_actions::{lookup, meaning, outcome, person, words};

/// The description of the API that is committed. `just check-api` compares it with the server.
///
/// # Errors
/// Fails if that file is no JSON.
pub fn document() -> Result<Value, Problem> {
    let text = include_str!("../../../packages/api-client/openapi.json");
    serde_json::from_str(text)
        .map_err(|error| Problem::new("no_description", error.to_string(), "Install it again."))
}

/// For people. Programs read standard output.
pub fn note(text: &str) {
    let shown = |c: &char| *c == '\n' || !crate::text::obeyed(*c);
    let text: String = text.chars().filter(shown).collect();
    let _ = write!(std::io::stderr(), "{text}");
}
