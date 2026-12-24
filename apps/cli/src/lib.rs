//! The commands of Snowblocks, for people and their agents. Two programs use them.
//!
//! `main.rs` is the one that people install. `apps/cli-dev` is ours and adds what only
//! development needs, so nothing of that may come here. `tests/released.rs` checks it.
//!
//! - `table` is the one table of commands for people. Each group has a file, like `block`.
//! - `work` is what such a command works with: the person, what they typed and the workspace.
//! - `ask` asks a person for a secret or a confirmation, and reads standard input.
//! - `output` decides between text and JSON, and `text` is the style of the text.
//! - `login`, `logout` and `status` are about the session of this terminal. `store` keeps it for
//!   later commands, in the `keychain` of the system if there is one.
//! - `api` is the group that runs any operation by its name.
//! - `program` is what the two programs do differently: which instance, whose session and where
//!   it is kept.
//! - `App` calls the instance as someone, once it knows that the two fit (`levels`), and `lookup` finds what belongs to a name.
mod api;
mod app;
mod ask;
mod block;
mod commands;
mod instance;
mod invite;
mod keychain;
mod levels;
mod login;
mod logout;
mod lookup;
mod meaning;
mod member;
mod operations;
mod outcome;
mod output;
mod program;
mod rail;
mod refusal;
mod session;
mod status;
mod store;
mod table;
mod text;
mod watch;
mod work;
mod workspace;

use std::io::Write;

use serde_json::Value;

pub use crate::api::values;
pub use crate::app::{App, Call};
pub use crate::commands::{EVERYWHERE, chosen, command, read, run};
pub use crate::meaning::{is_secret, new_id, once};
pub use crate::operations::{Field, Operation, Values, operations};
pub use crate::outcome::{Outcome, Problem};
pub use crate::output::print;
pub use crate::program::{Caller, Pending, Program, Released, Words};
pub use crate::session::{Session, signed_in};
pub use crate::store::{KeptIn, Store};
pub use crate::table::{command_for, covers};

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
