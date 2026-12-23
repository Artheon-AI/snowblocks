//! The workspaces of an instance: who belongs to one, who is invited and who answers for it.
mod directory;
mod http;
mod invitations;
mod members;
mod ownership;

pub(crate) use self::http::{credential_routes, routes};
#[cfg(test)]
pub(crate) use self::{
    members::change_role,
    ownership::{delete, leave, transfer},
};
