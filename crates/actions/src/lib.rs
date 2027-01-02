//! What a person or their agent can do in Snowblocks, each action described once.
//!
//! The command line runs an action over HTTP, and the server runs it inside its own process. Both
//! use the same routes of the API, so access and the rules of a write are checked there and nowhere
//! here. This crate depends on neither of them.
//!
//! - `action` is the table: what an action takes, what it does and what a refusal means.
//! - Each group in it has a file, such as `block`. To add an action, write it there and name it in
//!   `GROUP`. A new group is also named in `action::GROUPS`. One that belongs to a native block is
//!   in `native_blocks`.
//! - `client` is what whoever runs an action has to provide.
//! - `work` is what an action works with: what it was given, the workspace and the API.
//! - `lookup` finds what belongs to a name, and `meaning` fills in what a client knows by itself.
//! - `operations` reads the description of the API, and `refusal` its answers.
//! - `picture` is what a photo and the picture of a workspace have in common.
//! - `link` makes and reads the links that hand someone access.
//! - `amount` reads what somebody types for an amount of money, and says it.
//! - `rate` does the same for what a currency is worth in another.
//! - `size` says how large a file is.
//! - `person` and `words` say who somebody is, and a time, a role or a few names in a sentence.
//!
//! `docs/adr/0010-one-table-of-actions.md` says why.
pub mod account;
pub mod action;
pub mod address;
pub mod admin;
pub mod agent;
pub mod amount;
pub mod block;
pub mod client;
pub mod document;
pub mod field;
pub mod file;
pub mod invite;
pub mod job;
pub mod link;
pub mod lookup;
pub mod meaning;
pub mod member;
pub mod native_blocks;
pub mod operations;
pub mod outcome;
pub mod person;
pub mod picture;
pub mod rate;
pub mod record;
pub mod refusal;
pub mod size;
pub mod version;
pub mod without;
pub mod words;
pub mod work;
pub mod workspace;

use serde_json::Value;

pub use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
pub use crate::client::{Advice, Chosen, Client, Pending, Question, Risk, Voice, Who};
pub use crate::operations::{Operation, Values, operations};
pub use crate::outcome::{Outcome, Problem};
pub use crate::work::Work;

/// Run an action with these arguments, each under its name. One that is about a workspace also
/// takes `workspace`, its name or ID.
pub async fn run(client: &dyn Client, action: &Action, given: &Values) -> Outcome {
    if let Err(problem) = action.check(given, client.voice()) {
        return problem.into();
    }
    let mut work = Work::new(client, given);
    match action.with(&mut work).await {
        Ok(answer) => Outcome::Done(answer),
        Err(outcome) => work.explained(action.who, action.look, outcome),
    }
}

/// The text of a field, or nothing.
pub fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

/// Maximum number of bytes accepted in one upload, shared with the web client.
pub const FILE_LIMIT: usize = match usize::from_str_radix(
    include_str!("../../../catalog/file-limit.json").trim_ascii(),
    10,
) {
    Ok(bytes) => bytes,
    Err(_) => panic!("Invalid file limit"),
};
