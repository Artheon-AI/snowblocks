//! What happened to one record, who did it and in which run.
use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use super::cursor::Cursor;
use super::kind::{Kinds, find};
use super::list::{Reading, Record, Somebody};
use super::save::Replaced;
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, id};

const ENTRIES: i64 = 50;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadHistory {
    pub(super) workspace: WorkspaceContext,
    /// Which record.
    id: String,
    /// What `next` was in the answer before. None for the newest.
    cursor: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordHistory)]
pub(crate) struct History {
    /// What kind of record it is. None if the answer has no entry.
    kind: Option<String>,
    /// The newest first. Empty for a record that was never here.
    entries: Vec<Entry>,
    /// The records that those changes linked it to or took away from it, as they are now.
    linked: Vec<Record>,
    /// Everybody whom those values name.
    people: Vec<Somebody>,
    /// Where to go on. None after the first change.
    next: Option<String>,
}

/// One thing that happened. A client leaves out those that it does not know.
#[derive(Serialize, ToSchema)]
#[serde(tag = "entry", rename_all = "snake_case")]
#[schema(as = HistoryEntry)]
enum Entry {
    /// Somebody saved it.
    Change(Change),
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordChange)]
struct Change {
    revision: i64,
    at: String,
    person: Named,
    /// What the agent called itself that did it for this person. Nobody checked that.
    agent: Option<String>,
    /// Where it was done: `browser`, `desktop`, `terminal` or `agent`.
    source: String,
    /// What an agent did in one go has the same run.
    run: Option<String>,
    /// `added`, `edited` or `deleted`.
    what: String,
    /// The version that the record has since.
    version: i64,
    /// Empty for a new record, which has its values itself, and for one that went to the trash with
    /// all of them.
    fields: Vec<Replaced>,
}

pub(super) async fn history(
    db: &Database,
    kinds: Kinds,
    input: &ReadHistory,
    token: &str,
) -> Result<History, Failure> {
    let ReadHistory {
        workspace, cursor, ..
    } = input;
    let before = match cursor.as_deref().map(Cursor::read) {
        None => Some(i64::MAX),
        Some(cursor) => cursor
            .ok()
            .and_then(|cursor| cursor.values.first()?.as_i64()),
    };
    let Some(before) = before else {
        workspace.allows(db, token, |_| true).await?;
        return Err(Failure::InvalidRequest);
    };
    let mut reading = Reading::open(db, workspace, token).await?;
    let rows = sqlx::query!(
        r#"SELECT one.kind, c.revision, a.username, a.name, c.agent, c.source, c.run, one.what,
            one.version, one.fields,
            to_char(c.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "at!"
        FROM changed_records one
        JOIN record_changes c ON c.workspace_id = one.workspace_id AND c.revision = one.revision
        JOIN accounts a ON a.id = c.account_id
        WHERE one.workspace_id = $1 AND one.record_id = $2 AND one.revision < $3
        ORDER BY one.revision DESC LIMIT $4"#,
        reading.workspace,
        id(&input.id),
        before,
        ENTRIES + 1,
    )
    .fetch_all(reading.write.db())
    .await?;
    let kind = rows.first().and_then(|row| find(kinds, &row.kind));
    let mut entries = Vec::new();
    for row in rows {
        let fields = row.fields.unwrap_or_else(|| Value::Array(Vec::new()));
        entries.push(Change {
            revision: row.revision,
            at: row.at,
            person: Named {
                username: row.username,
                name: row.name,
            },
            agent: row.agent,
            source: row.source,
            run: row.run.map(|run| run.to_string()),
            what: row.what,
            version: row.version,
            fields: serde_json::from_value(fields).map_err(|_| Failure::Unavailable)?,
        });
    }
    let limit = usize::try_from(ENTRIES).unwrap_or_default();
    let more = entries.len() > limit;
    entries.truncate(limit);
    let last = entries.last().zip(id(&input.id)).filter(|_| more);
    let next = last.map(|(last, id)| Cursor {
        values: vec![last.revision.into()],
        id,
    });
    let mut values = Vec::new();
    for one in entries.iter().flat_map(|one| &one.fields) {
        let both = one.before.iter().chain(&one.after);
        values.extend(both.filter_map(|value| Some((kind?, &*one.field, value))));
    }
    let linked = reading.linked(kinds, &values, &HashSet::new()).await?;
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    Ok(History {
        kind: kind.map(|kind| kind.name().to_owned()),
        people: reading.people(&shape, &values).await?,
        linked,
        entries: entries.into_iter().map(Entry::Change).collect(),
        next: next.as_ref().map(Cursor::text).transpose()?,
    })
}
