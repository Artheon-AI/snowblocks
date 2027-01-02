//! What all kinds of records share: how they are saved, listed, followed and remembered.
//!
//! Nothing here knows a kind. The router hands them in as `Kinds`, and `kind.rs` says what each one
//! has to bring. `just check-rust` sees to it. `docs/adr/0018-how-records-are-saved.md` and
//! `docs/adr/0019-lists-of-any-size.md` say why it works this way.
mod answer;
mod assigned;
pub(crate) use self::assigned::{Assignment, assigned};
mod board;
mod cursor;
mod domains;
mod field;
mod gone;
mod history;
mod http;
mod kind;
mod lines;
mod list;
mod mentions;
mod news;
mod options;
mod own;
pub(crate) use own::{OwnFields, own_fields};
mod query;
mod read;
mod runs;
mod save;
mod shape;
mod similar;
mod subjects;
mod traces;

pub(crate) use self::{
    answer::{Record, Somebody},
    board::{Cards, ReadBoard, column},
    domains::name as name_of_domain,
    field::{
        All, Choice, Description, Elsewhere, LONGEST_NAME, LONGEST_TEXT, Link, Part, Says, Start,
        Type, is_day,
    },
    http::{person_routes, routes},
    kind::{
        Action, Around, Arranged, Arranging, Beside, Board, Change, Effect, Field, Fields,
        Following, Follows, KeptText, Kind, Kinds, Loaded, OnTimeline, Path, Pending, Person, Row,
        Settled, StandsFor, Table, Through, Undoing, Watch, Wish, named, names, said,
    },
    mentions::{Passage, Passages},
    news::{Known, News, subject},
    options::{List, Plain},
    query::{Adds, Condition, Cut, Each, Operator, Share, Sort, Sums, Worth},
    runs::{RunOnRecord, rules},
};

pub use self::kind::Place;
pub use self::save::{EditField, SaveRecord, SaveRecords};
/// For the tests, which write as people do.
#[cfg(test)]
pub(crate) use self::save::{Saved, save};
pub(crate) use self::save::{Unsaved, deliver};
pub(crate) use self::save::{make_for_existing, tidy};

/// Reference for comparing the list from the database with a scan of every text.
#[cfg(test)]
pub(crate) fn identifiers_in<'a>(
    first: &str,
    last: &str,
    email: &str,
    phone: &str,
    text: &'a str,
) -> Vec<&'a str> {
    let mut person = traces::Traces::default();
    person.named(first, last);
    person.email(email);
    person.number(phone);
    person.settle();
    person
        .find(text, false)
        .into_iter()
        .map(|r| &text[r])
        .collect()
}

#[cfg(test)]
pub(crate) use query::grouped;

#[cfg(test)]
pub(crate) use save::jobs::part as job_part;
pub(crate) use save::jobs::work as work_jobs;
