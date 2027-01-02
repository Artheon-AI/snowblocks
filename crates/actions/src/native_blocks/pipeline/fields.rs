//! Resolve a field through the same descriptions as record commands.
//! A shared list occurs on several kinds. Count it once.
use serde_json::{Value, json};
use std::collections::BTreeMap;

use crate::outcome::{Outcome, Problem};
use crate::record::names::{Names, offered};
use crate::text;
use crate::words::option_name;
use crate::work::{Place, Work};

pub(super) struct Field {
    pub(super) kind: &'static str,
    pub(super) list: String,
    pub(super) offered: Vec<Value>,
}

pub(super) async fn find(work: &mut Work<'_>, place: &Place) -> Result<Field, Outcome> {
    let asked = work.text("kind").unwrap_or_default().trim();
    let kinds = ["company", "contact", "deal"];
    let (of, key) = asked
        .split_once('.')
        .filter(|(kind, _)| kinds.contains(kind))
        .map_or((None, asked), |(kind, name)| (Some(kind), name));
    let key = key.trim_matches('"');
    let key = match key {
        "reason" => "lost_because",
        other => other,
    };
    let mut names = Names::new(place);
    let mut found = BTreeMap::new();
    for kind in kinds {
        if of.is_some_and(|of| of != kind) {
            continue;
        }
        names.describe(work, kind).await?;
        for field in names.listed(kind) {
            if field["type"] != "choice" || field["made"] == true {
                continue;
            }
            let name = text(&field["field"]);
            let list = if field["own_type"].is_string() {
                format!("{kind}.{name}")
            } else {
                field["called"].as_str().unwrap_or(name).to_owned()
            };
            if name == key
                || list == key
                || field["id"] == key
                || option_name(text(&field["name"])) == option_name(key)
            {
                found.entry(list.clone()).or_insert_with(|| Field {
                    kind,
                    list,
                    offered: offered(&field).cloned().collect(),
                });
            }
        }
    }
    if found.len() > 1 {
        return Err(Problem::new(
            "ambiguous_name",
            "Several fields have this name.",
            "Give the key of one of them.",
        )
        .with(
            "choices",
            found.keys().map(|name| json!({"name":name})).collect(),
        )
        .into());
    }
    let field = found.into_values().next().ok_or_else(|| {
        Problem::new(
            "no_field",
            "No field with options has this name.",
            work.said("Choose one from {record fields}."),
        )
    })?;
    work.looks(format!("record fields {}", field.kind));
    Ok(field)
}
