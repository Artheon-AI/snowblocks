//! The external apps saved in one workspace, and the ordered changes to them.
//! `migrations/010_blocks.sql` explains how a list and its position agree.
use serde::{Deserialize, Serialize};
use serde_json::json;
use url::Url;
use utoipa::ToSchema;

use crate::{
    accounts::digest,
    instance::Instance,
    sessions::Failure,
    workspaces::{WorkspaceContext, valid_name, valid_operation},
};

/// The colour of a block's tile.
#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Paint {
    Red,
    Orange,
    Amber,
    Green,
    Teal,
    Blue,
    Violet,
    Pink,
    Slate,
}

/// The picture on a block's tile. Without one it shows the name's first letter.
#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Glyph {
    Contacts,
    Building,
    Mail,
    Chat,
    Phone,
    Calendar,
    Megaphone,
    Chart,
    Money,
    Cart,
    Document,
    Folder,
    Book,
    Tasks,
    Code,
    Support,
    Globe,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub(crate) struct Block {
    #[serde(rename = "block_id")]
    id: String,
    /// The position of the change that last wrote this block.
    version: i64,
    name: String,
    /// Where the app lives. Saving it grants nobody access there.
    destination: String,
    paint: Paint,
    glyph: Option<Glyph>,
}

/// Every block in one workspace at one moment, in the order they were added.
#[derive(Serialize, ToSchema)]
pub(crate) struct Blocks {
    /// The list contains exactly the changes up to and including this one.
    position: i64,
    blocks: Vec<Block>,
}

/// What one operation did. A retry returns the original, so a client that has
/// already covered this position must keep what it has.
#[derive(Serialize, ToSchema)]
pub(crate) struct BlockChange {
    position: i64,
    operation_id: String,
    block: Block,
}

fn block(record: &str) -> Result<Block, Failure> {
    serde_json::from_str(record).map_err(|_| Failure::Unavailable)
}

pub(crate) async fn list(
    instance: &Instance,
    input: WorkspaceContext,
    token: &str,
) -> Result<Blocks, Failure> {
    // One statement, so the position and the blocks come from one snapshot.
    let rows = instance
        .db()
        .query(
            "SELECT w.sync_position, block_record(b)::text, b.id IS NOT NULL
             FROM active_membership($1,$2,$3,$4,$5) actor
             LEFT JOIN workspaces w ON w.id = actor.workspace_id
             LEFT JOIN blocks b ON b.workspace_id = w.id
             ORDER BY b.added_at",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.workspace_id,
                &input.membership_id,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    Ok(Blocks {
        position: first.get::<_, Option<i64>>(0).ok_or(Failure::Forbidden)?,
        blocks: rows
            .iter()
            .filter(|row| row.get(2))
            .map(|row| block(row.get(1)))
            .collect::<Result<_, _>>()?,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AddBlock {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one addition and repeated on every retry.
    operation_id: String,
    name: String,
    destination: String,
    paint: Paint,
    glyph: Option<Glyph>,
}

/// An ordinary web address, written the way a browser would open it.
fn destination(value: &str) -> Option<String> {
    let url = Url::parse(value).ok()?;
    let address = url.to_string();
    (matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && address.len() <= 2048)
        .then_some(address)
}

pub(crate) async fn add(
    instance: &Instance,
    input: AddBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let workspace = input.workspace.at(route)?;
    let checked = if !valid_operation(&input.operation_id) {
        Err(Failure::InvalidRequest)
    } else if !valid_name(&input.name) {
        Err(Failure::InvalidName)
    } else {
        destination(&input.destination).ok_or(Failure::InvalidDestination)
    };
    let destination = match checked {
        Ok(destination) => destination,
        Err(error) => {
            // Invalid fields must not mask an ended session or a lost role.
            workspace.manager(instance, token).await?;
            return Err(error);
        }
    };
    let request = json!({ "add": {
        "name": input.name.trim(),
        "destination": destination,
        "paint": input.paint,
        "glyph": input.glyph,
    }});
    let row = instance
        .db()
        .query_one(
            "SELECT * FROM add_block($1,$2,$3,$4,$5,$6,$7::text::jsonb)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &input.operation_id,
                &request.to_string(),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get("outcome") {
        "ok" => Ok(BlockChange {
            position: row.get("change_position"),
            operation_id: input.operation_id,
            block: block(row.get("block"))?,
        }),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "reused" => Err(Failure::OperationReused),
        _ => Err(Failure::Unavailable),
    }
}
