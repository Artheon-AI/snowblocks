//! What somebody asked a list for: to go on with it, and to show it in each row.
use serde_json::Value;
use snowblocks_actions::words::time;

use super::said_as;
use crate::app::quoted;
use crate::ask::text;
use crate::text::Text;

pub(crate) fn dated(mut title: Text, answer: &Value) -> Text {
    if let Some(day) = answer["for_day"].as_str() {
        title = title.line(&format!("For {day}"));
    }
    for day in answer["days"].as_array().into_iter().flatten() {
        title = title.line(&format!(
            "{} is {}",
            text(&day["written"]),
            text(&day["day"])
        ));
    }
    title
}

/// What somebody asked a list for, as they have to write it again to go on.
pub(crate) fn asked(answer: &Value) -> String {
    let conditions = [("where", "conditions"), ("any", "any")].into_iter();
    let conditions = conditions.flat_map(|(name, all)| {
        let all = answer[all].as_array().into_iter().flatten();
        all.map(move |one| (name, one))
    });
    let all = [("search", &answer["search"]), ("sort", &answer["sort"])];
    let all = all.into_iter().chain(conditions);
    let written = all.filter_map(|(name, value)| {
        let value = quoted(value.as_str()?);
        Some(format!(" --{name} {value}"))
    });
    written.collect()
}

/// A field that somebody asked a list about, and which a row does not have anyway.
pub(super) struct AskedAbout<'a> {
    field: &'a str,
    label: String,
    reads: &'a Value,
}

impl AskedAbout<'_> {
    /// Such as `expected close 2030-05-31`. Empty where the record says nothing.
    pub(super) fn said(&self, record: &Value) -> String {
        let value = match text(&record[self.field]) {
            at if self.field == "created_at" => time(at),
            _ => said_as(&record[self.field], self.reads),
        };
        if value.is_empty() {
            return value;
        }
        format!("{} {value}", self.label)
    }
}

/// The fields of the conditions and of the order, as somebody wrote them: by their key or by what
/// people call them.
pub(super) fn asked_about(answer: &Value) -> Vec<AskedAbout<'_>> {
    const IN_ROW: &[&str] = &["name", "stage", "value", "company"];
    let conditions = ["conditions", "any"].into_iter();
    let conditions = conditions.flat_map(|all| answer[all].as_array().into_iter().flatten());
    let sort = text(&answer["sort"]).split(',');
    let written = conditions.map(text).chain(sort).map(str::trim);
    let labels: Vec<_> = answer["labels"].as_array().into_iter().flatten().collect();
    let mut all: Vec<AskedAbout<'_>> = Vec::new();
    for written in written {
        let written = written.to_lowercase();
        let begins = |name: &str| {
            let rest = written.strip_prefix(&name.to_lowercase());
            rest.is_some_and(|rest| !name.is_empty() && (rest.is_empty() || rest.starts_with(' ')))
        };
        let fits = labels.iter().filter_map(|one| {
            let named = [text(&one[0]), text(&one[1])].into_iter();
            let longest = named.filter(|name| begins(name)).map(str::len).max()?;
            Some((longest, one))
        });
        let Some((_, one)) = fits.max_by_key(|(longest, _)| *longest) else {
            continue;
        };
        let field = text(&one[0]);
        if IN_ROW.contains(&field) || all.iter().any(|known| known.field == field) {
            continue;
        }
        let label = text(&one[1]).to_lowercase();
        all.push(AskedAbout {
            field,
            label,
            reads: &one[2],
        });
    }
    all
}
