//! The CRM: the kinds of records that it has, and its settings. `src/records` saves and lists the
//! records.
mod about;
mod companies;
mod contacts;
mod deals;
mod entries;
mod files;
mod first;
mod http;
mod notes;
mod order;
mod passages;
mod pipeline;
mod rates;
mod settings;
mod stages;
mod tasks;

#[cfg(test)]
pub(crate) use self::first::make_missing;
pub(crate) use self::first::make_tasks;
pub(crate) use self::http::routes;
pub(crate) use self::rates::ask_daily;
#[cfg(test)]
pub(crate) use self::rates::go_round;
#[cfg(test)]
pub(crate) use self::settings::{change as change_settings, read as settings};
use crate::records::{Description, Kinds, LONGEST_TEXT, Start, Type};

/// Their order is the one in which a save locks them.
pub(crate) const KINDS: Kinds = &[
    &companies::Companies,
    &contacts::Contacts,
    &deals::Deals,
    &tasks::Tasks,
    &notes::Notes,
    &files::Files,
];

// The fields that several kinds have in common. A contact shows the status of its main
// company, so both have the same options.
const STATUS: Description = Description::choice("status", "Status")
    .needed()
    .starts(Start::Means("prospect"));
const SOURCE: Description = Description::choice("source", "Source");
const OWNER: Description = owner(false);
/// Of something that is there to be done.
const DOER: Description = owner(true);
const fn owner(edits: bool) -> Description {
    Description::new("owner", "Owner", Type::Person { edits }).starts(Start::Adder)
}
const LOCATION: Description = Description::new("location", "Location", Type::line(LONGEST_TEXT));
const CREATED: Description = Description::new("created_at", "Created", Type::Moment).made();
const ADDED_BY: Description =
    Description::new("added_by", "Added by", Type::Person { edits: false })
        .starts(Start::Adder)
        .made();
/// What the agent called itself that added it. Empty if it was a person.
const ADDED_WITH: Description =
    Description::new("added_with", "Added with", Type::line(LONGEST_TEXT))
        .starts(Start::Agent)
        .made();

/// A place that PostgreSQL gives back.
fn place(at: i32) -> usize {
    usize::try_from(at).unwrap_or_default()
}
