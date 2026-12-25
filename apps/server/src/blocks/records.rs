//! What the parts of this feature share: a block, a layout, one change to either or to the
//! name of the workspace, and the points of the history that a client relies on.
use std::collections::BTreeMap;

use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::{Value, json};
use utoipa::ToSchema;

use crate::platform::{Failure, valid_operation};

/// The most points that one request names, each of which is looked up. Our client relies
/// on one, and on more only while answers overlap, one for each change that somebody makes
/// at the same moment. It keeps to this number too, see `relied` in its `edits.ts`.
const MOST_POINTS: usize = 50;

/// A change that was committed, and with it everything before it. Another history can
/// have the same position but never the same mark, see `migrations/003_blocks.sql`.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub position: i64,
    pub mark: String,
}

/// Read the points of one request, as many as a client can need.
pub(crate) fn few<'de, D: Deserializer<'de>>(value: D) -> Result<Vec<Point>, D::Error> {
    let seen = Vec::deserialize(value)?;
    if seen.len() > MOST_POINTS {
        return Err(D::Error::custom("too many points"));
    }
    Ok(seen)
}

/// The points a client relies on, for the functions in `migrations/003_blocks.sql`.
/// PostgreSQL cannot read every string. One that is no mark is in no history.
pub(crate) fn points(seen: &[Point]) -> Value {
    let known = |mark: &str| valid_operation(mark).then_some(mark.to_owned());
    let seen: Vec<Value> = seen
        .iter()
        .map(|point| json!({ "position": point.position, "mark": known(&point.mark) }))
        .collect();
    json!(seen)
}

/// The colour of a block's tile.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Paint {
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

/// The picture on a block's tile. Without one it shows the name's first letter. A client does the
/// same for a picture or an app that it does not know.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Glyph {
    /// The logo of the app that the block stands for. Only a block with an app has it.
    Logo,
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

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Block {
    #[serde(rename = "block_id")]
    pub id: String,
    /// The position of the change that last wrote this block.
    pub version: i64,
    pub name: String,
    /// Where the app lives. Saving it grants nobody access there.
    pub destination: String,
    /// The ready-made app it stands for, by its ID in `catalog/apps.json`. It never changes, also
    /// not with the name or the address, and the app may no longer be offered.
    pub app: Option<String>,
    pub paint: Paint,
    pub glyph: Option<Glyph>,
    /// Whether the reader added it only for themselves. Nobody else is told that there is such a
    /// block. Otherwise it is the workspace's, and everyone has it.
    // The history has blocks from before there were any.
    #[serde(default)]
    #[schema(required = true)]
    pub personal: bool,
}

/// Read what `block_record` in PostgreSQL says about a block.
pub(crate) fn block(record: &Value) -> Result<Block, Failure> {
    Block::deserialize(record).map_err(|_| Failure::Unavailable)
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Folder {
    /// Chosen by the client that made the folder.
    #[serde(rename = "folder_id")]
    pub id: String,
    pub name: String,
    pub paint: Option<Paint>,
    /// Block IDs in the member's order, never none.
    pub blocks: Vec<String>,
}

/// A block by its ID, or a folder of blocks.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum LayoutEntry {
    Block(String),
    Folder(Folder),
}

/// An arrangement as it is saved.
// A member who never saved one has the default.
#[derive(Default, Serialize, Deserialize, ToSchema)]
pub struct Layout {
    /// The position of the change that saved it. 0 if none did.
    pub version: i64,
    pub entries: Vec<LayoutEntry>,
    /// The IDs of the blocks that the member took off their rail.
    pub off: Vec<String>,
    pub changed: BTreeMap<String, String>,
}

/// The name of a workspace.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct WorkspaceName {
    pub name: String,
    /// The position of the change that last wrote it. 0 if nobody renamed the workspace.
    pub version: i64,
}

/// What one operation did. A retry returns the original, so a client that has
/// already covered this position must keep what it has. Only of a layout and of a personal
/// block it returns the newest one, with the position and the mark of the change that saved that.
#[derive(Serialize, Deserialize, ToSchema)]
pub struct BlockChange {
    pub position: i64,
    /// Names this position in this history, for `seen`.
    pub mark: String,
    pub operation_id: String,
    #[serde(flatten)]
    pub effect: Effect,
}

/// The block as the change left it, the ID of the one it removed, the new name of the
/// workspace, or the reader's own layout. Of that they always get the newest, which may be from a
/// later change. In an answer with several, only the last one has it and the others are null.
/// Of a personal block they also get the newest, or that it was removed, with each change to it.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Effect {
    Block(Block),
    Removed(String),
    Workspace(WorkspaceName),
    Layout(Option<Layout>),
}
