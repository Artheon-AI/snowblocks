//! What a request asks of a list, and what a board adds to that.
use sqlx::PgConnection;
use uuid::Uuid;

use super::{Condition, Sort, Writer};
use crate::platform::Failure;
use crate::records::field::{Description, LONGEST_NAME};

/// What a request says about a list, beside whose it is.
#[derive(Default)]
pub(in crate::records) struct Asked<'a> {
    pub(in crate::records) search: Option<&'a str>,
    /// How words of the name begin.
    pub(in crate::records) named: Option<&'a str>,
    /// The search looks at what these fields say as well.
    pub(in crate::records) shown: &'a [String],
    pub(in crate::records) time_zone: Option<&'a str>,
    pub(in crate::records) sort: &'a [Sort],
    /// All of these have to fit, and one of `any`.
    pub(in crate::records) conditions: &'a [Condition],
    pub(in crate::records) any: &'a [Condition],
    pub(in crate::records) trash: bool,
    /// Only what this one added.
    pub(in crate::records) by: Option<&'a Writer>,
    /// What else a board asks for.
    pub(in crate::records) board: OnBoard<'a>,
}

/// One way to split a list into parts, by what a field says.
pub(crate) struct Cut {
    pub(crate) field: &'static str,
    /// Which records are in the parts at all. It is for a condition of our own code, and looks for
    /// no text.
    pub(crate) when: Option<Condition>,
}

/// What a board adds to what its person asks for.
#[derive(Clone, Copy, Default)]
pub(in crate::records) struct OnBoard<'a> {
    /// More conditions, which do not count among those of the person.
    pub(in crate::records) also: &'a [Condition],
    /// Those that a search found before, if there is one.
    pub(in crate::records) among: Option<&'a [Uuid]>,
    /// What it is sorted by if nobody says anything, in place of the name.
    pub(in crate::records) order: &'static [Description],
    pub(in crate::records) cuts: &'a [Cut],
}

/// What somebody typed and the texts of the conditions, as the search compares them.
pub(super) async fn fold<const N: usize>(
    db: &mut PgConnection,
    typed: [Option<&str>; N],
    texts: Vec<&mut String>,
) -> Result<[String; N], Failure> {
    let typed = typed.map(Option::unwrap_or_default);
    if typed.iter().any(|one| one.chars().count() > LONGEST_NAME) {
        return Err(Failure::InvalidRequest);
    }
    let mut typed = typed.map(|one| one.replace(char::is_control, " "));
    if texts.is_empty() && typed.iter().all(|one| one.trim().is_empty()) {
        return Ok(typed);
    }
    let plain: Vec<_> = typed
        .iter()
        .chain(texts.iter().map(|text| &**text))
        .cloned()
        .collect();
    let folded = sqlx::query_scalar!(
        r#"SELECT fold(g.text) AS "text!" FROM unnest($1::text[]) WITH ORDINALITY g (text, at)
                ORDER BY g.at"#,
        &plain
    )
    .fetch_all(&mut *db)
    .await?;
    for (text, folded) in typed.iter_mut().chain(texts).zip(folded) {
        *text = folded;
    }
    Ok(typed)
}
