//! How one member arranged the blocks for themselves. `migrations/015_layouts.sql`
//! explains what is kept, and why nobody else hears of it.
use std::collections::{BTreeMap, HashSet};

use serde::Deserialize;
use serde_json::json;
use utoipa::ToSchema;

use super::records::{BlockChange, Effect, Layout, LayoutEntry, Point, few, points};
use crate::platform::{Failure, Instance, WorkspaceContext, digest, valid_name, valid_operation};

/// More than anyone arranges by hand. They keep one member's layout small enough
/// to save and send as a whole, and fit the size of a request, see `http.rs`.
const MOST_FOLDERS: usize = 100;
const MOST_BLOCKS: usize = 1000;

/// One member's arrangement, as they ask for it. It may name blocks that
/// were removed since, and lack others that were added. Leave out the first and
/// show the others at the end, in the order they were added.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Arrangement {
    /// None means that every block is in the order it was added.
    entries: Vec<LayoutEntry>,
    /// The operation that last changed the place of a block or of a folder, by its ID,
    /// the look of a folder, by `look:` and its ID, or all of it, by `reset`. It tells a
    /// client whether another one got there first.
    changed: BTreeMap<String, String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ArrangeBlocks {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one change and repeated on every retry.
    operation_id: String,
    /// Every point that the layout and the blocks in it rely on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    /// The version of the layout this one was made from. If another client of the
    /// same member saved one since, nothing is changed.
    version: i64,
    layout: Arrangement,
}

/// An ID as this instance and `crypto.randomUUID` write it.
fn valid_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => matches!(b, b'0'..=b'9' | b'a'..=b'f'),
        })
}

/// Everything once, folders with something in them, and nothing beyond the limits.
fn check(arrangement: &mut Arrangement) -> Result<(), Failure> {
    let Arrangement { entries, changed } = arrangement;
    let mut ids = HashSet::new();
    let mut dressed = HashSet::new();
    let mut folders = 0;
    let mut distinct = true;
    for entry in entries {
        match entry {
            LayoutEntry::Block(id) => distinct &= ids.insert(id.as_str()),
            LayoutEntry::Folder(folder) => {
                if !valid_name(&folder.name) {
                    return Err(Failure::InvalidName);
                }
                folder.name = folder.name.trim().to_owned();
                folders += 1;
                dressed.insert(folder.id.as_str());
                distinct &= !folder.blocks.is_empty() && ids.insert(folder.id.as_str());
                for id in &folder.blocks {
                    distinct &= ids.insert(id.as_str());
                }
            }
        }
    }
    let names = |what: &str| {
        what == "reset"
            || what
                .strip_prefix("look:")
                .map_or_else(|| ids.contains(what), |id| dressed.contains(id))
    };
    let known = changed
        .iter()
        .all(|(what, operation)| names(what) && valid_operation(operation));
    (distinct
        && known
        && folders <= MOST_FOLDERS
        && ids.len() - folders <= MOST_BLOCKS
        && ids.iter().all(|id| valid_id(id)))
    .then_some(())
    .ok_or(Failure::InvalidRequest)
}

/// Save the layout of the member who asks. There is no way to name another one.
pub(crate) async fn arrange(
    instance: &Instance,
    input: ArrangeBlocks,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let ArrangeBlocks {
        workspace,
        operation_id,
        seen,
        version,
        layout: mut arrangement,
    } = input;
    let workspace = workspace.at(route)?;
    let checked = if valid_operation(&operation_id) {
        check(&mut arrangement)
    } else {
        Err(Failure::InvalidRequest)
    };
    if let Err(refused) = checked {
        // An invalid layout must not mask an ended session or lost access.
        workspace.member(instance, token).await?;
        return Err(refused);
    }
    let request = json!({
        "version": version,
        "entries": arrangement.entries,
        "changed": arrangement.changed,
    });
    let row = instance
        .db()
        .query_one(
            "SELECT * FROM arrange($1,$2,$3,$4,$5,$6,$7::text::jsonb,$8::text::jsonb)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &operation_id,
                &request.to_string(),
                &points(&seen),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get("outcome") {
        "ok" => Ok(BlockChange {
            position: row.get("change_position"),
            mark: row.get("mark"),
            operation_id,
            effect: Effect::Layout(Some(Layout::read(
                row.get("layout_version"),
                row.get("entries"),
                row.get("changed"),
            )?)),
        }),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "restored" => Err(Failure::Restored),
        "reused" => Err(Failure::OperationReused),
        "changed" => Err(Failure::LayoutChanged),
        _ => Err(Failure::Unavailable),
    }
}
