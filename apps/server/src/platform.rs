//! What every feature needs: the database, who may do what, and how a request is refused.
//! Nothing here uses a feature.
mod access;
mod db;
mod failure;
mod input;
mod live;
mod migrate;
mod request;
mod turn;

pub use access::{AccountContext, Role, WorkspaceContext};
#[cfg(test)]
pub(crate) use db::Place;
pub(crate) use db::{Database, installation_at, operator};
pub(crate) use failure::Failure;
pub(crate) use input::{digest, id, is_secret, secret, stored_name, valid_name, valid_operation};
pub(crate) use live::Live;
#[cfg(test)]
pub(crate) use migrate::{
    BEHIND, EARLIER, FOREIGN, INTERRUPTED, MIGRATOR, NEWER, OTHER_SCRIPTS, Problem,
};
pub(crate) use request::{
    json_request, readable, request, session_cookie, session_token, set_plain,
};
pub(crate) use turn::{Change, Operation, Recorded, Taken, Turn, Write};
