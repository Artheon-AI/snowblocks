//! The workspaces of an instance: who belongs to one, who is invited, who answers for it and
//! what it is called.
mod directory;
mod http;
mod invitations;
mod members;
mod name;
mod ownership;

pub(crate) use self::http::{credential_routes, routes};
#[cfg(test)]
pub(crate) use self::{
    invitations::{accept, create as invite, join, replace, revoke},
    members::{change_role, remove},
    name::rename,
    ownership::{delete, leave, transfer},
};
