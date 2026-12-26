//! The commands of Snowblocks, for people and their agents. Two programs use them.
//!
//! `main.rs` is the one that people install. `apps/cli-dev` is ours and adds what only
//! development needs, so nothing of that may come here. `tests/released.rs` checks it.
//!
//! - `table` is the one table of commands for people. Each group has a file, like `block`.
//! - `work` is what such a command works with: the person, what they typed and the workspace.
//! - `link` makes links that hand someone access, for `invite` and `admin`.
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
//! - `person` is how a command says who somebody is.
//! - `api` is the group that runs any operation by its name.
//! - `program` is what the two programs do differently: which instance, whose session and where
//!   it is kept.
//! - `App` calls the instance as someone, once it knows that the two fit (`levels`), and `lookup` finds what belongs to a name.
mod account;
mod address;
mod admin;
mod administrator;
mod api;
mod app;
mod ask;
mod block;
mod browser;
mod choice;
mod commands;
mod instance;
mod instances;
mod invite;
mod keychain;
mod levels;
mod link;
mod login;
mod logout;
mod lookup;
mod meaning;
mod member;
mod operations;
mod outcome;
mod output;
mod person;
mod picture;
mod program;
mod rail;
mod refusal;
mod select;
mod server;
mod session;
mod setup;
mod status;
mod store;
mod table;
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
pub use crate::instance::{NEEDS_ATTENTION, STARTING};
pub use crate::meaning::{is_secret, new_id, once};
pub use crate::operations::{Field, Operation, Values, operations};
pub use crate::outcome::{Outcome, Problem};
pub use crate::output::print;
pub use crate::program::{Caller, Pending, Program, Released, Words};
pub use crate::session::{OTHER_INSTANCE, Session, signed_in};
pub use crate::store::{KeptIn, Store};
pub use crate::table::{command_for, covers};
pub use crate::update::tell_of_newer;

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
