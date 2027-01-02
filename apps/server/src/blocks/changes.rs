//! The list of blocks in one workspace with its name, and the ordered changes to them.
//! `migrations/003_blocks.sql` explains how a list and its position agree.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::records::{
    Block, BlockChange, Effect, Layout, LayoutEntry, Point, WorkspaceName, few, points,
};
use crate::platform::{Database, Failure, Role, WorkspaceContext, digest};
use crate::records::{self, Kinds, News};

/// The most changes a client reads one by one. One that is further behind reads a new
/// list, which is smaller by then. Each is at most a name and an address, and a layout
/// is told once, so an answer stays well below the 8 MB that the desktop app accepts.
/// Only those count that the reader is told about.
const MOST_CHANGES: i64 = 200;
/// The most positions that one request looks at, for the changes of every member. That
/// takes a few milliseconds.
const MOST_POSITIONS: i64 = 10_000;

/// Every block in one workspace at one moment, with those that the member who asks added only for
/// themselves, in the order they were added, and how that member arranged them.
#[derive(Serialize, ToSchema)]
pub(crate) struct Blocks {
    /// All of it contains exactly the changes up to and including this one.
    position: i64,
    /// Names this position in this history, for `seen`.
    mark: String,
    /// Something in `seen` is not in this history, as after an older copy of the
    /// database was put back. Nothing the client learned before is certain any more.
    restored: bool,
    #[serde(rename = "blocks")]
    list: Vec<Block>,
    layout: Layout,
    workspace: WorkspaceName,
    /// What `BlockChanges` calls `people`, at the same moment.
    people: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadBlocks {
    pub(crate) workspace: WorkspaceContext,
    /// Every point that what the client has relies on. None for a client with nothing.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
}

pub(crate) async fn list(
    db: &Database,
    ReadBlocks {
        workspace: input,
        seen,
    }: ReadBlocks,
    token: &str,
) -> Result<Blocks, Failure> {
    // One statement, so the position, the blocks and the layout come from one snapshot.
    let row = sqlx::query!(
        r#"SELECT w.sync_position AS "position?", l.version AS "version?",
            l.entries AS "entries?: Json<Vec<LayoutEntry>>", l.off AS "off?: Json<Vec<String>>",
            l.changed AS "changed?: Json<BTreeMap<String, String>>",
            ARRAY(SELECT block_record(b) FROM blocks b
                WHERE b.workspace_id = w.id
                    AND (b.membership_id IS NULL OR b.membership_id = actor.membership_id)
                ORDER BY b.added_at) AS "blocks!: Vec<Json<Block>>",
            mark_at(w.id, w.sync_position) AS "mark?", NOT holds(w.id, $6, 0) AS "restored!",
            people_mark(w.id, actor.membership_id, actor.role) AS "people!",
            w.name AS "name?", w.named_at AS "named_at?"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN workspaces w ON w.id = actor.workspace_id
        LEFT JOIN layouts l ON l.membership_id = actor.membership_id"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        input.workspace_id,
        input.membership_id,
        points(&seen),
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    Ok(Blocks {
        position: row.position.ok_or(Failure::Forbidden)?,
        mark: row.mark.ok_or(Failure::Unavailable)?,
        restored: row.restored,
        list: row.blocks.into_iter().map(|block| block.0).collect(),
        layout: layout(row.version, row.entries, row.off, row.changed).unwrap_or_default(),
        workspace: WorkspaceName {
            name: row.name.ok_or(Failure::Forbidden)?,
            version: row.named_at.ok_or(Failure::Forbidden)?,
        },
        people: row.people,
    })
}

/// The layout in one row, if there is one.
fn layout(
    version: Option<i64>,
    entries: Option<Json<Vec<LayoutEntry>>>,
    off: Option<Json<Vec<String>>>,
    changed: Option<Json<BTreeMap<String, String>>>,
) -> Option<Layout> {
    Some(Layout {
        version: version?,
        entries: entries?.0,
        off: off?.0,
        changed: changed?.0,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct FollowBlocks {
    pub(crate) workspace: WorkspaceContext,
    /// The position of what the client has. It is one of `seen`, or before one.
    after: i64,
    /// Every point that what the client has relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    /// Whether to wait a few seconds for a change if there is none yet.
    pub(crate) wait: bool,
    /// The role the client shows. A reader who has another one is told at once.
    /// Without it, only a role that changes during the wait ends it.
    pub(crate) role: Option<Role>,
    /// The last `people` the client was told, which works in the same way.
    pub(crate) people: Option<String>,
    /// The revision of the records that the client has. Without it the answer says nothing of
    /// records, and a change to one does not end the wait.
    pub(crate) records: Option<records::Known>,
}

/// Everything this reader may see of the changes after one position, up to and
/// including another. It continues only from a client that is at `after`. A
/// position covered here without a change of its own was not for this reader.
#[derive(Serialize, ToSchema)]
pub(crate) struct BlockChanges {
    after: i64,
    position: i64,
    /// Names `position` in this history, for `seen`.
    mark: String,
    /// The role this reader has now. Nobody else is told when it changes.
    pub(crate) role: Role,
    /// Another value than before means that the list of this reader's workspaces changed,
    /// or who is in this one, or who is invited to it, if they may see that. They then
    /// read them again. It says nothing else.
    pub(crate) people: String,
    /// In the order they were committed.
    pub(crate) changes: Vec<BlockChange>,
    /// Which records changed since, if the request says what the client has of them.
    pub(crate) records: Option<News>,
}

/// What a change did, other than to a layout.
fn effect(
    position: i64,
    removed: Option<Uuid>,
    named: Option<String>,
    block: Option<Json<Block>>,
) -> Result<Effect, Failure> {
    Ok(if let Some(id) = removed {
        Effect::Removed(id.to_string())
    } else if let Some(name) = named {
        Effect::Workspace(WorkspaceName {
            name,
            version: position,
        })
    } else {
        Effect::Block(block.ok_or(Failure::Unavailable)?.0)
    })
}

/// Read the changes a client has not covered, if it may still have them.
pub(crate) async fn changes(
    db: &Database,
    kinds: Kinds,
    input: &FollowBlocks,
    token: &str,
) -> Result<BlockChanges, Failure> {
    let workspace = &input.workspace;
    let records = input.records.as_ref();
    // Leaves room to count on from any number that someone sends.
    let after = input.after.clamp(-1, 1 << 52);
    // One statement, so access, the position and the changes come from one snapshot.
    let mut rows = sqlx::query!(
        r#"SELECT w.sync_position AS "latest?", c.position AS "position?",
            c.operation_id AS "operation_id?",
            -- Of a personal block the history has nothing but its ID.
            CASE WHEN own.id IS NULL THEN c.block ELSE block_record(own) END
                AS "block?: Json<Block>",
            CASE WHEN own.id IS NULL THEN coalesce(c.removed, c.personal_block) END AS "removed?", c.named AS "named?", actor.role AS "role?: Role",
            c.arranged IS NOT NULL AS "arranged!", l.version AS "version?",
            l.entries AS "entries?: Json<Vec<LayoutEntry>>", l.off AS "off?: Json<Vec<String>>",
            l.changed AS "changed?: Json<BTreeMap<String, String>>", c.mark AS "mark?",
            history.latest_mark AS "latest_mark?", history.continues AS "continues!",
            history.recorded AS "recorded!", history.people AS "people?",
            to_jsonb(news) || jsonb_build_object('runs', runs.told, 'jobs', j.jobs,
                'progress', j.progress, 'quiet', j.quiet,
                'options', news.options OR EXISTS (SELECT FROM jsonb_array_elements(j.progress) p
                    WHERE jsonb_array_length(p->'option_ids')>0 AND ((p->>'ended')::boolean OR (p->>'done')::bigint=0)),
                'many', CASE WHEN news.known THEN ARRAY(SELECT DISTINCT unnest(news.many || j.refresh) ORDER BY 1)
                    ELSE '{}'::text[] END,
                'steps', CASE WHEN cardinality(j.refresh)=0 THEN news.steps END) AS "news?: Json<News>"
        FROM active_membership($1,$2,$3,$4,$5) actor
        LEFT JOIN workspaces w ON w.id = actor.workspace_id
        -- Once, and not for every change.
        CROSS JOIN LATERAL (SELECT mark_at(w.id, w.sync_position) AS latest_mark,
            people_mark(w.id, actor.membership_id, actor.role) AS people,
            holds(w.id, $7, $6) AS continues,
            (SELECT count(*) FROM changes r WHERE r.workspace_id = w.id
                AND r.position > $6 AND r.position <= $6 + $9) AS recorded
            OFFSET 0) history
        -- Whoever has no access has no workspace here either.
        LEFT JOIN LATERAL record_news(w.id, $10, $11, $12) news
            ON w.id IS NOT NULL AND $10::bigint IS NOT NULL
        LEFT JOIN LATERAL job_news(w.id,$10,$15) j ON news.revision IS NOT NULL
        -- What stands beside ON is asked too late: it was all worked out by then.
        LEFT JOIN LATERAL (SELECT CASE WHEN news.revision IS NOT NULL AND $13::text IS NOT NULL
                THEN run_news(w.id, m.account_id, $13, CASE WHEN news.known THEN $10::bigint END, $14)
                END AS told
            FROM memberships m WHERE m.id = actor.membership_id OFFSET 0) runs ON true
        -- Someone else's layout and personal blocks are only counted, and nothing about them is told.
        LEFT JOIN LATERAL (
            (SELECT * FROM changes b WHERE b.workspace_id = w.id AND b.arranged IS NULL
                AND b.personal IS NULL AND b.position > $6 ORDER BY b.position LIMIT $8)
            UNION ALL
            (SELECT * FROM changes o WHERE o.arranged = actor.membership_id
                AND o.position > $6 ORDER BY o.position LIMIT $8)
            UNION ALL
            (SELECT * FROM changes p WHERE p.personal = actor.membership_id
                AND p.position > $6 ORDER BY p.position LIMIT $8)
        ) c ON true
        LEFT JOIN blocks own ON own.id = c.personal_block
        LEFT JOIN layouts l ON l.membership_id = c.arranged AND l.version = c.position
        ORDER BY c.position"#,
        digest(token),
        workspace.actor.instance_id,
        workspace.actor.account_id,
        workspace.workspace_id,
        workspace.membership_id,
        after,
        points(&input.seen),
        // One more shows that there are too many.
        MOST_CHANGES + 1,
        MOST_POSITIONS,
        records.map(|seen| seen.revision),
        records.map(records::Known::points),
        &records::names(kinds),
        records.and_then(|seen| seen.runs.as_deref()),
        records::rules(kinds),
        records.and_then(|seen| seen.jobs),
    )
    .fetch_all(db.pool()?)
    .await?;
    // The same on every row.
    // The one row without a change is there for the rest.
    let told = rows.iter().filter(|row| row.position.is_some()).count();
    let first = rows.first_mut().ok_or(Failure::Unauthorized)?;
    let position = first.latest.ok_or(Failure::Forbidden)?;
    complete(first.continues, first.recorded, position - after, told)?;
    Ok(BlockChanges {
        after,
        position,
        mark: first.latest_mark.clone().ok_or(Failure::Unavailable)?,
        role: first.role.ok_or(Failure::Forbidden)?,
        people: first.people.clone().ok_or(Failure::Unavailable)?,
        records: first.news.take().map(|Json(news)| news),
        changes: rows
            .into_iter()
            .filter_map(|row| row.position.map(|position| (position, row)))
            .map(|(position, row)| {
                Ok(BlockChange {
                    position,
                    mark: row.mark.ok_or(Failure::Unavailable)?.to_string(),
                    operation_id: row.operation_id.ok_or(Failure::Unavailable)?,
                    effect: if row.arranged {
                        Effect::Layout(layout(row.version, row.entries, row.off, row.changed))
                    } else {
                        effect(position, row.removed, row.named, row.block)?
                    },
                })
            })
            .collect::<Result<_, Failure>>()?,
    })
}

fn complete(continues: bool, recorded: i64, expected: i64, told: usize) -> Result<(), Failure> {
    // Another history, too far behind, or a hole. Only a new list can help.
    if !continues
        || recorded != expected
        || i64::try_from(told).is_ok_and(|told| told > MOST_CHANGES)
    {
        return Err(Failure::HistoryUnavailable);
    }
    Ok(())
}
