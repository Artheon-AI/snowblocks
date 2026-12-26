//! The people of an instance: setup, sign-in, sessions, the desktop app, terminals and passwords.
mod administrators;
mod clients;
mod credentials;
mod hashing;
mod http;
mod limits;
mod names;
mod passwords;
mod sessions;
mod setup;
mod terminals;
mod turn;

pub use administrators::ChangeAdministrator;
pub use names::ChangeName;
pub use sessions::SignIn;
pub use setup::{
    Claim, Readiness, Underneath, administrators, installed, issue_setup_code, recover_admin,
    setup_link,
};

pub(crate) use self::http::{
    claim_routes, credential_routes, open_routes, password_routes, routes,
};
pub(crate) use limits::tidy;
pub(crate) use setup::ClaimError;

// For whoever joins with an invitation, which makes an account.
pub(crate) use self::http::{device, issued};
pub(crate) use credentials::{valid_email, valid_password, valid_username};
pub(crate) use hashing::KNOWN;
pub(crate) use limits::{
    NAMES_FOR_AN_INVITATION, PICTURES_OF_A_PERSON, REGISTRATIONS_OF_AGENTS, REQUESTS_OF_AGENTS,
    guessed, reserve,
};
pub(crate) use sessions::{app, begin};
pub(crate) use terminals::shown_name;
pub(crate) use turn::create_account;
#[cfg(test)]
pub(crate) use {
    administrators::set_administrator,
    clients::{approve, exchange},
    limits::PASSWORDS_OF_A_PERSON,
    names::change_name,
    passwords::{cancel_link, change, change_email, make_link, reset},
    sessions::{revoke, sign_in},
    setup::recover,
    terminals::{answer as answer_terminal, collect as collect_terminal, start as start_terminal},
};

// For whoever says who somebody is.
pub(crate) use names::Named;

// For whoever does something that only their own account decides.
pub(crate) use turn::{AccountTurn, person};
