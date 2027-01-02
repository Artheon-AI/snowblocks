//! Prefix the fields at the other end exactly once. The request keeps their
//! permanent keys even when somebody uses the name or the ID.
use serde_json::Value;

use super::Names;
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::Work;

impl Names<'_> {
    pub(super) async fn query_fields(
        &mut self,
        work: &mut Work<'_>,
        kind: &str,
    ) -> Result<Vec<Value>, Outcome> {
        let mut fields = self.listed(kind);
        let paths = self.paths.get(kind).cloned().unwrap_or_default();
        let asks = work
            .texts("where")
            .into_iter()
            .chain(work.texts("any"))
            .chain(work.text("sort"))
            .chain(work.text("group"))
            .map(str::to_lowercase)
            .collect::<Vec<_>>();
        for (prefix, target) in paths {
            let other = text(&target["kind"]).to_owned();
            let prefix = format!("{prefix}.");
            if !asks.iter().any(|ask| ask.contains(&prefix)) {
                continue;
            }
            self.describe(work, &other).await?;
            for mut field in self.listed(&other) {
                let name = text(&field["name"]);
                let mut aliases = vec![format!("{prefix}\"{name}\""), format!("{prefix}'{name}'")];
                if field["own_type"].is_string() {
                    aliases.push(format!("{prefix}own.{name}"));
                    aliases.push(format!("{prefix}own.\"{name}\""));
                }
                field["aliases"] = aliases.into();
                field["several"] = target["several"].clone();
                for part in ["field", "name", "id"] {
                    if let Some(value) = field[part].as_str() {
                        field[part] = format!("{prefix}{value}").into();
                    }
                }
                fields.push(field);
            }
        }
        Ok(fields)
    }
}

/// Resolve a whole field name. A trailing word would otherwise silently change the group.
fn whole(kind: &str, fields: &[Value], given: &str) -> Result<Value, Outcome> {
    let (field, rest) = super::condition::named(kind, fields, given.trim())?;
    if !rest.is_empty() {
        return Err(
            Problem::new("usage", "This is no field.", "Write just the field name.").into(),
        );
    }
    only_one(&field)?;
    Ok(field)
}

/// A field of several records fits a filter. Nobody can say which of them decides in an order or
/// a group.
pub(super) fn only_one(field: &Value) -> Result<(), Problem> {
    if field["several"] != true {
        return Ok(());
    }
    let (of, _) = text(&field["field"]).split_once('.').unwrap_or_default();
    Err(Problem::new(
        "usage",
        format!("There can be several {of}, so nothing can be ordered or grouped by them."),
        "Use this field in a condition.",
    ))
}

pub(super) async fn group(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    kind: &str,
    input: &mut Value,
) -> Result<(), Outcome> {
    let sum = work.texts("sum");
    let within = work.text("within");
    let Some(group) = work.text("group") else {
        if within.is_some() || !sum.is_empty() {
            return Err(Problem::new(
                "usage",
                "This needs a group.",
                "Give the field to group by.",
            )
            .into());
        }
        return Ok(());
    };
    let fields = names.query_fields(work, kind).await?;
    let field = whole(kind, &fields, group)?;
    input["group"] = field["field"].clone();
    if let Some(value) = within {
        let value = super::compared(work, names, &field, &value.into()).await?;
        input["within"] = serde_json::json!({"value":value});
    } else {
        input["worth"] = false.into();
    }
    let sums = sum
        .iter()
        .map(|one| Ok(whole(kind, &fields, one)?["field"].clone()))
        .collect::<Result<Vec<_>, Outcome>>()?;
    input["sum"] = sums.into();
    Ok(())
}
