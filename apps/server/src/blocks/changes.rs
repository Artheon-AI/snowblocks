//! The list of blocks in one workspace, and the ordered changes to it.
//! `migrations/010_blocks.sql` explains how a list and its position agree.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::records::{Block, BlockChange, Effect, Layout, Point, block, few, points};
use crate::platform::{Failure, Instance, Role, WorkspaceContext, digest};

/// The most changes a client reads one by one. One that is further behind reads a new
/// list, which is smaller by then. Each is at most a name and an address, and a layout
/// is told once, so an answer stays well below the 8 MB that the desktop app accepts.
/// Only those count that the reader is told about.
const MOST_CHANGES: usize = 200;
/// The most positions that one request looks at, for the changes of every member. That
/// takes a few milliseconds.
const MOST_POSITIONS: i64 = 10_000;

/// Every block in one workspace at one moment, in the order they were added, and
/// how the member who asks arranged them.
#[derive(Serialize, ToSchema)]
pub(crate) struct Blocks {
    /// Both contain exactly the changes up to and including this one.
    position: i64,
    /// Names this position in this history, for `seen`.
    mark: String,
    /// Something in `seen` is not in this history, as after an older copy of the
    /// database was put back. Nothing the client learned before is certain any more.
    restored: bool,
    #[serde(rename = "blocks")]
    list: Vec<Block>,
    layout: Layout,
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
    instance: &Instance,
    ReadBlocks {
        workspace: input,
        seen,
    }: ReadBlocks,
    token: &str,
) -> Result<Blocks, Failure> {
    // One statement, so the position, the blocks and the layout come from one snapshot.
    let row = instance
        .db()
        .query_opt(
            "SELECT w.sync_position, l.version, l.entries::text, l.changed::text,
                    ARRAY(SELECT block_record(b)::text FROM blocks b
                          WHERE b.workspace_id = w.id ORDER BY b.added_at),
                    mark_at(w.id, w.sync_position), NOT holds(w.id, $6::text::jsonb, 0),
                    people_mark(w.id, actor.membership_id, actor.role)
             FROM active_membership($1,$2,$3,$4,$5) actor
             LEFT JOIN workspaces w ON w.id = actor.workspace_id
             LEFT JOIN layouts l ON l.membership_id = actor.membership_id",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.workspace_id,
                &input.membership_id,
                &points(&seen),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Unauthorized)?;
    Ok(Blocks {
        position: row.get::<_, Option<i64>>(0).ok_or(Failure::Forbidden)?,
        mark: row.get::<_, Option<_>>(5).ok_or(Failure::Unavailable)?,
        restored: row.get(6),
        list: row
            .get::<_, Vec<&str>>(4)
            .into_iter()
            .map(block)
            .collect::<Result<_, _>>()?,
        layout: Layout::read(row.get(1), row.get(2), row.get(3))?,
        people: row.get(7),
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
    /// or who is in the team or invited, if they may see that. They then read them
    /// again. It says nothing else, and nothing at all to someone who may not see a team.
    pub(crate) people: String,
    /// In the order they were committed.
    pub(crate) changes: Vec<BlockChange>,
}

/// Read the changes a client has not covered, if it may still have them.
pub(crate) async fn changes(
    instance: &Instance,
    input: &FollowBlocks,
    token: &str,
) -> Result<BlockChanges, Failure> {
    let FollowBlocks {
        workspace,
        after,
        seen,
        ..
    } = input;
    // Leaves room to count on from any number that someone sends.
    let after = &(*after).clamp(-1, 1 << 52);
    // One statement, so access, the position and the changes come from one snapshot.
    let rows = instance
        .db()
        .query(
            "SELECT w.sync_position, c.position, c.operation_id, c.block::text, c.removed::text,
                    actor.role, c.arranged IS NOT NULL,
                    l.version, l.entries::text, l.changed::text, c.mark::text AS mark,
                    history.latest, history.continues, history.recorded, history.people
             FROM active_membership($1,$2,$3,$4,$5) actor
             LEFT JOIN workspaces w ON w.id = actor.workspace_id
             -- Once, and not for every change.
             CROSS JOIN LATERAL (SELECT mark_at(w.id, w.sync_position) AS latest,
                people_mark(w.id, actor.membership_id, actor.role) AS people,
                holds(w.id, $7::text::jsonb, $6) AS continues,
                (SELECT count(*) FROM changes r WHERE r.workspace_id = w.id
                    AND r.position > $6 AND r.position <= $6 + $9) AS recorded
                OFFSET 0) history
             -- Someone else's layout is only counted, and nothing about it is told.
             LEFT JOIN LATERAL (
                (SELECT * FROM changes b WHERE b.workspace_id = w.id AND b.arranged IS NULL
                    AND b.position > $6 ORDER BY b.position LIMIT $8)
                UNION ALL
                (SELECT * FROM changes o WHERE o.arranged = actor.membership_id
                    AND o.position > $6 ORDER BY o.position LIMIT $8)
             ) c ON true
             LEFT JOIN layouts l ON l.membership_id = c.arranged AND l.version = c.position
             ORDER BY c.position",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                after,
                &points(seen),
                // One more shows that there are too many.
                &i64::try_from(MOST_CHANGES + 1).unwrap_or(i64::MAX),
                &MOST_POSITIONS,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    let position = first.get::<_, Option<i64>>(0).ok_or(Failure::Forbidden)?;
    // The one row without a change is there for the rest.
    let told: Vec<_> = rows
        .iter()
        .filter(|row| row.get::<_, Option<i64>>(1).is_some())
        .collect();
    // Another history, too far behind, or a hole. Only a new list can help.
    let continues: bool = first.get("continues");
    let recorded: i64 = first.get("recorded");
    if !continues || recorded != position - after || told.len() > MOST_CHANGES {
        return Err(Failure::HistoryUnavailable);
    }
    Ok(BlockChanges {
        after: *after,
        position,
        mark: first
            .get::<_, Option<_>>("latest")
            .ok_or(Failure::Unavailable)?,
        role: Role::read(first.get(5))?,
        people: first
            .get::<_, Option<_>>("people")
            .ok_or(Failure::Unavailable)?,
        changes: told
            .into_iter()
            .map(|row| {
                Ok::<_, Failure>(BlockChange {
                    position: row.get(1),
                    mark: row.get("mark"),
                    operation_id: row.get(2),
                    effect: match row.get(4) {
                        _ if row.get(6) => Effect::Layout(
                            row.get::<_, Option<i64>>(7)
                                .map(|version| Layout::read(Some(version), row.get(8), row.get(9)))
                                .transpose()?,
                        ),
                        Some(id) => Effect::Removed(id),
                        None => Effect::Block(block(row.get(3))?),
                    },
                })
            })
            .collect::<Result<_, _>>()?,
    })
}
