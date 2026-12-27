//! What happened to one record, who did it and in which run.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use super::cursor::Cursor;
use super::save::Replaced;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, digest, id};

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
    /// The newest first. Empty for a record that was never here.
    entries: Vec<Entry>,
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
    /// `added` or `edited`.
    what: String,
    /// The version that the record has since.
    version: i64,
    /// Empty for a new record, which has its values itself.
    fields: Vec<Replaced>,
}

pub(super) async fn history(
    db: &Database,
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
    // One statement, so the access and the changes are of one moment.
    let rows = sqlx::query!(
        r#"SELECT r.workspace_id AS "workspace?", h.revision AS "revision?", h.at AS "at?",
            h.username AS "username?", h.name AS "name?", h.agent AS "agent?",
            h.source AS "source?", h.run AS "run?", h.what AS "what?", h.version AS "version?",
            h.fields AS "fields?"
        FROM record_reader($1,$2,$3,$4,$5) r
        LEFT JOIN LATERAL (SELECT c.revision, a.username, a.name, c.agent, c.source, c.run, one.what,
                one.version, one.fields,
                to_char(c.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
            FROM changed_records one
            JOIN record_changes c ON c.workspace_id = one.workspace_id AND c.revision = one.revision
            JOIN accounts a ON a.id = c.account_id
            WHERE one.workspace_id = r.workspace_id AND one.record_id = $6 AND one.revision < $7
            ORDER BY one.revision DESC LIMIT $8) h ON true
        ORDER BY h.revision DESC"#,
        digest(token),
        workspace.actor.instance_id,
        workspace.actor.account_id,
        workspace.workspace_id,
        workspace.membership_id,
        id(&input.id),
        before,
        ENTRIES + 1,
    )
    .fetch_all(db.pool()?)
    .await?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    first.workspace.ok_or(Failure::Forbidden)?;
    let mut entries = Vec::new();
    // The one row without a change is there for the access.
    for row in rows {
        let Some(revision) = row.revision else {
            continue;
        };
        let fields = row.fields.unwrap_or_else(|| Value::Array(Vec::new()));
        entries.push((|| {
            Some(Change {
                revision,
                at: row.at?,
                person: Named::found(row.username, row.name)?,
                agent: row.agent,
                source: row.source?,
                run: row.run.map(|run| run.to_string()),
                what: row.what?,
                version: row.version?,
                fields: serde_json::from_value(fields).ok()?,
            })
        })());
    }
    let mut entries = entries
        .into_iter()
        .collect::<Option<Vec<_>>>()
        .ok_or(Failure::Unavailable)?;
    let limit = usize::try_from(ENTRIES).unwrap_or_default();
    let more = entries.len() > limit;
    entries.truncate(limit);
    let last = entries.last().zip(id(&input.id)).filter(|_| more);
    let next = last.map(|(last, id)| Cursor {
        values: vec![last.revision.into()],
        id,
    });
    Ok(History {
        entries: entries.into_iter().map(Entry::Change).collect(),
        next: next.as_ref().map(Cursor::text).transpose()?,
    })
}
