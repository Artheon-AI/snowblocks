//! What every feature needs: the database, who may do what, and how a request is refused.
//! Nothing here uses a feature.
mod access;
mod db;
mod failure;
mod input;
mod live;
mod migrate;
mod request;
#[cfg_attr(
    not(test),
    expect(dead_code, reason = "blocks will be the first to record a change")
)]
mod turn;

pub(crate) use access::{AccountContext, Role, WorkspaceContext};
pub(crate) use db::{Database, Instance, operator};
pub(crate) use failure::Failure;
pub(crate) use input::{digest, id, is_secret, secret, valid_name, valid_operation};
pub(crate) use live::Live;
pub(crate) use request::{json_request, request, session_name, session_token};
pub(crate) use turn::Turn;
#[cfg(test)]
pub(crate) use turn::{Change, Operation, Recorded, Taken};
