//! The CRM: the kinds of records that it has, and its settings. `src/records` saves and lists the
//! records.
mod companies;
mod contacts;
mod http;
mod settings;

use serde_json::Value;
use uuid::Uuid;

pub(crate) use self::http::routes;
#[cfg(test)]
pub(crate) use self::settings::{change as change_settings, read as settings};
use crate::platform::Failure;
use crate::records::{Cursor, Description, Kinds, LONGEST_TEXT, Listed, Start, Type};

/// Their order is the one in which a save locks them.
pub(crate) const KINDS: Kinds = &[&companies::Companies, &contacts::Contacts];

// The fields that contacts and companies have in common. A contact shows the status of its main
// company, so both have the same options.
const STATUS: Description = Description::choice("status", "Status")
    .needed()
    .starts(Start::Means("prospect"));
const SOURCE: Description = Description::choice("source", "Source");
const OWNER: Description = Description::new("owner", "Owner", Type::Person).starts(Start::Adder);
const LOCATION: Description = Description::new("location", "Location", Type::line(LONGEST_TEXT));
const CREATED: Description = Description::new("created_at", "Created", Type::Moment).made();
const ADDED_BY: Description = Description::new("added_by", "Added by", Type::Person)
    .starts(Start::Adder)
    .made();
/// What the agent called itself that added it. Empty if it was a person.
const ADDED_WITH: Description =
    Description::new("added_with", "Added with", Type::line(LONGEST_TEXT))
        .starts(Start::Agent)
        .made();

/// The name and the ID that the rows of a list come after. Before the first one there is no name
/// that is smaller than any other, except the empty one.
fn start(from: Option<&Cursor>) -> Result<(&str, Uuid), Failure> {
    match from {
        None => Ok(("", Uuid::nil())),
        Some(Cursor { values, id }) => match &values[..] {
            [Value::String(name)] => Ok((name, *id)),
            _ => Err(Failure::InvalidRequest),
        },
    }
}

/// These rows without the one that was only asked for to see whether there are more.
fn page<T>(mut rows: Vec<T>, limit: i64, last: impl Fn(&T) -> (String, Uuid)) -> Listed<T> {
    let limit = usize::try_from(limit).unwrap_or_default();
    let more = rows.len() > limit;
    rows.truncate(limit);
    let next = rows.last().filter(|_| more).map(last);
    Listed {
        next: next.map(|(name, id)| Cursor {
            values: vec![name.into()],
            id,
        }),
        rows,
    }
}

/// A place that PostgreSQL gives back.
fn place(at: i32) -> usize {
    usize::try_from(at).unwrap_or_default()
}
