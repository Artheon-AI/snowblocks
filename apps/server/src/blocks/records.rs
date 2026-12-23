//! What the parts of this feature share: a block, a layout, one change to either, and the
//! points of the history that a client relies on.
use std::collections::BTreeMap;

use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::{Value, json};
use utoipa::ToSchema;

use crate::platform::{Failure, valid_operation};

/// The most points that one request names, each of which is looked up. Our client relies
/// on one, and on more only while answers overlap, one for each change that somebody makes
/// at the same moment. It keeps to this number too, see `relied` in its `pending.ts`.
const MOST_POINTS: usize = 50;

/// A change that was committed, and with it everything before it. Another history can
/// have the same position but never the same mark, see `migrations/016_histories.sql`.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Point {
    position: i64,
    mark: String,
}

/// Read the points of one request, as many as a client can need.
pub(crate) fn few<'de, D: Deserializer<'de>>(value: D) -> Result<Vec<Point>, D::Error> {
    let seen = Vec::deserialize(value)?;
    if seen.len() > MOST_POINTS {
        return Err(D::Error::custom("too many points"));
    }
    Ok(seen)
}

/// The points a client relies on, for the functions in `migrations/016_histories.sql`.
/// PostgreSQL cannot read every string. One that is no mark is in no history.
pub(crate) fn points(seen: &[Point]) -> String {
    let known = |mark: &str| valid_operation(mark).then_some(mark.to_owned());
    let seen: Vec<Value> = seen
        .iter()
        .map(|point| json!({ "position": point.position, "mark": known(&point.mark) }))
        .collect();
    json!(seen).to_string()
}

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

pub(crate) fn block(record: &str) -> Result<Block, Failure> {
    serde_json::from_str(record).map_err(|_| Failure::Unavailable)
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Folder {
    /// Chosen by the client that made the folder.
    #[serde(rename = "folder_id")]
    pub(super) id: String,
    pub(super) name: String,
    paint: Option<Paint>,
    /// Block IDs in the member's order, never none.
    pub(super) blocks: Vec<String>,
}

/// A block by its ID, or a folder of blocks.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum LayoutEntry {
    Block(String),
    Folder(Folder),
}

/// An arrangement as it is saved.
#[derive(Serialize, ToSchema)]
pub(crate) struct Layout {
    /// The position of the change that saved it. 0 if none did.
    version: i64,
    entries: Vec<LayoutEntry>,
    changed: BTreeMap<String, String>,
}

impl Layout {
    /// The layout in one row, if this member ever saved one.
    pub(crate) fn read(
        version: Option<i64>,
        entries: Option<&str>,
        changed: Option<&str>,
    ) -> Result<Self, Failure> {
        let failed = |_| Failure::Unavailable;
        Ok(Self {
            version: version.unwrap_or(0),
            entries: serde_json::from_str(entries.unwrap_or("[]")).map_err(failed)?,
            changed: serde_json::from_str(changed.unwrap_or("{}")).map_err(failed)?,
        })
    }
}

/// What one operation did. A retry returns the original, so a client that has
/// already covered this position must keep what it has. Only of a layout it returns the
/// newest one, with the position and the mark of the change that saved that.
#[derive(Serialize, ToSchema)]
pub(crate) struct BlockChange {
    pub(crate) position: i64,
    /// Names this position in this history, for `seen`.
    pub(crate) mark: String,
    pub(crate) operation_id: String,
    #[serde(flatten)]
    pub(crate) effect: Effect,
}

/// The block as the change left it, the ID of the one it removed, or the reader's
/// own layout. Of that they always get the newest, which may be from a later change. In
/// an answer with several, only the last one has it and the others are null.
#[derive(Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Effect {
    Block(Block),
    Removed(String),
    Layout(Option<Layout>),
}
