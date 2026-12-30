//! Reads by what people were ever called, of those who are about to be erased.
use std::collections::HashMap;

use sqlx::PgConnection;
use uuid::Uuid;

use super::Traces;
use crate::platform::Failure;
use crate::records::field::{Description, Type, find as described};
use crate::records::kind::{Field, Kind, Loaded, Person, said};
use crate::records::save::Replaced;

/// What each of these people is and was called, by their ID. The history has what they said before.
pub(in crate::records) async fn known(
    db: &mut PgConnection,
    workspace: Uuid,
    (kind, person): (&'static dyn Kind, &Person),
    fields: &[Description],
    these: &[Loaded],
) -> Result<HashMap<Uuid, Traces>, Failure> {
    let ids: Vec<_> = these.iter().map(|one| one.id).collect();
    let rows = sqlx::query!(
        r#"SELECT record_id, fields AS "fields!" FROM changed_records
        WHERE workspace_id = $1 AND kind = $2 AND record_id = ANY($3) AND fields IS NOT NULL
        ORDER BY revision DESC"#,
        workspace,
        kind.name(),
        &ids,
    )
    .fetch_all(db)
    .await?;
    let mut before: HashMap<Uuid, Vec<Vec<Replaced>>> = HashMap::new();
    for row in rows {
        let replaced = serde_json::from_value(row.fields).map_err(|_| Failure::Unavailable)?;
        before.entry(row.record_id).or_default().push(replaced);
    }
    let mut all = HashMap::new();
    for one in these {
        let mut traces = Traces::default();
        for (field, value) in &one.fields {
            learn(&mut traces, fields, &field.name, value);
        }
        let name = |of: &Field| said(&one.fields, of).to_owned();
        let (mut first, mut last) = (name(&person.first), name(&person.last));
        traces.named(&first, &last);
        for changed in before.remove(&one.id).unwrap_or_default() {
            for part in &changed {
                for value in part.before.iter().chain(&part.after) {
                    learn(&mut traces, fields, &part.field, value);
                }
                let was = || {
                    let was = part.before.as_ref().and_then(serde_json::Value::as_str);
                    was.unwrap_or_default().to_owned()
                };
                if part.field == person.first.name {
                    first = was();
                } else if part.field == person.last.name {
                    last = was();
                }
            }
            traces.named(&first, &last);
        }
        traces.settle();
        all.insert(one.id, traces);
    }
    Ok(all)
}

fn learn(traces: &mut Traces, fields: &[Description], field: &str, value: &serde_json::Value) {
    let Some((of, text)) = described(fields, field).zip(value.as_str()) else {
        return;
    };
    match of.is {
        Type::Email => traces.email(text),
        Type::Phone => traces.number(text),
        Type::Profile { .. } => {
            let field = of.field(String::new());
            if let Some((_, key)) = of.identity(&field, value) {
                traces.profile(&key);
            }
        }
        _ => {}
    }
}
