//! Prefix the fields at the other end exactly once. The request keeps their
//! permanent keys even when somebody uses the name or the ID.
use serde_json::Value;

use super::Names;
use crate::outcome::Outcome;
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
        for (prefix, other) in paths {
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
