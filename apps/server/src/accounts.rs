//! The people of an instance: setup, sign-in, sessions, the desktop app and passwords.
mod clients;
mod credentials;
mod hashing;
mod http;
mod limits;
mod passwords;
mod sessions;
mod setup;
mod turn;

pub use setup::{Readiness, issue_setup_code, recover_admin};

pub(crate) use self::http::{claim_routes, credential_routes, open_routes, routes};
pub(crate) use limits::tidy;
pub(crate) use setup::ClaimError;

// For whoever joins with an invitation, which makes an account.
pub(crate) use self::http::{device, issued};
pub(crate) use credentials::{valid_email, valid_password, valid_username};
pub(crate) use hashing::KNOWN;
pub(crate) use limits::{NAMES_FOR_AN_INVITATION, guessed, reserve};
pub(crate) use sessions::begin;
#[cfg(test)]
pub(crate) use turn::create_account;

// For whoever does something that only their own account decides.
pub(crate) use turn::{AccountTurn, person};
