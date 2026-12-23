//! The workspaces of an instance: who belongs to one, who is invited and who answers for it.
mod directory;
mod http;
mod invitations;
mod members;
mod ownership;

pub(crate) use self::http::{credential_routes, routes};
#[cfg(test)]
pub(crate) use self::{
    invitations::{accept, create as invite, join, replace, revoke},
    members::{change_role, remove},
    ownership::{delete, leave, transfer},
};
