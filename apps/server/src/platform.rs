//! What every feature needs: the database, who may do what, and how a request is refused.
//! Nothing here uses a feature.
mod access;
mod db;
mod failure;
mod input;
mod live;
mod migrate;
mod request;
mod statistics;
mod turn;

pub use access::{AccountContext, Role, WorkspaceContext};
#[cfg(test)]
pub(crate) use db::Place;
pub(crate) use db::{Database, installation_at, operator};
pub(crate) use failure::Failure;
pub(crate) use input::{
    after, digest, id, is_secret, secret, stored_name, valid_name, valid_operation,
};
pub(crate) use live::Live;
#[cfg(test)]
pub(crate) use migrate::{BEHIND, EARLIER, FOREIGN, LOST, MIGRATOR, NEWER, OTHER_SCRIPTS, Problem};
#[cfg(test)]
pub(crate) use request::session_name;
pub(crate) use request::{
    inside, is_inside, json_request, readable, request, says_inside, session_cookie, session_token,
    set_plain,
};
pub(crate) use statistics::count_again;
pub(crate) use tokio::task::consume_budget;
pub(crate) use turn::{Change, LONGEST, Operation, Recorded, Taken, Turn, Write};
