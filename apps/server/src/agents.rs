//! Programs that work for a person, such as Claude Code or Codex. This is a small OAuth server for
//! them, and `/mcp`, the only place that takes what it gives out.
//!
//! - `registrations`: a program says what it is called and where it may be sent back to.
//! - `requests`: it sends a person to a page, and they allow it or not.
//! - `access`: it gets an access for an hour with something to renew it, and loses both.
//! - `connected`: the person sees it and ends all of that.
//! - `mcp`: it works there, with the `tools` that `crates/actions` describes.
//! - `answer`: it reads what became of a call, in few words.
//! - `http`: all of that over HTTP, with the two documents that tell a program where to go.
//!
//! `docs/adr/0011-agents.md` says why it works like this.
mod access;
mod answer;
mod connected;
mod http;
mod mcp;
mod registrations;
mod requests;
mod run;
pub(crate) use run::current_run;
mod tools;

pub(crate) use self::http::{credential_routes, open_routes, protocol_routes, routes};
pub(crate) use self::mcp::routes as mcp;
pub use self::requests::{AnswerAgent, AnsweredAgent};
pub use self::tools::tool_for;
