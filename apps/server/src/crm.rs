//! The CRM: the kinds of records that it has. `src/records` saves and lists them.
mod contacts;

use crate::records::Kinds;

/// Their order is the one in which a save locks them.
pub(crate) const KINDS: Kinds = &[&contacts::Contacts];
