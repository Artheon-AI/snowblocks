//! The workspaces of an instance: who belongs to one, who is invited, who answers for it and
//! what it is called.
mod directory;
mod http;
mod invitations;
mod members;
mod name;
pub(crate) use members::recipient;
mod ownership;
mod settings;

pub use directory::{CreateWorkspace, Workspace};
pub use invitations::{AcceptInvitation, CreateInvitation, JoinWithInvitation, Joined};
pub use ownership::{EndWorkspace, TransferOwnership};

pub(crate) use self::http::{credential_routes, owner_routes, routes};
#[cfg(test)]
pub(crate) use self::{
    directory::{create, open},
    invitations::{accept, create as invite, join, replace, revoke},
    members::{change_role, list as members, remove},
    name::rename,
    ownership::{delete, leave, transfer},
    settings::change as change_settings,
};
