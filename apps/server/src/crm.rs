//! The CRM: the kinds of records that it has, and its settings. `src/records` saves and lists the
//! records.
mod contacts;
mod http;
mod settings;

pub(crate) use self::http::routes;
#[cfg(test)]
pub(crate) use self::settings::{change as change_settings, read as settings};
use crate::records::Kinds;

/// Their order is the one in which a save locks them.
pub(crate) const KINDS: Kinds = &[&contacts::Contacts];
