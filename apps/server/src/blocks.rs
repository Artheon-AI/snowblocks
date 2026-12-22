//! The external apps saved in one workspace, and the ordered changes to them.
//! `migrations/010_blocks.sql` explains how a list and its position agree.
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::{Value, json};
use url::Url;
use utoipa::ToSchema;

use crate::{
    accounts::digest,
    instance::Instance,
    layouts::Layout,
    sessions::Failure,
    workspaces::{Role, WorkspaceContext, valid_name, valid_operation},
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

/// The most changes a client reads one by one. One that is further behind reads a new
/// list, which is smaller by then. Each is at most a name and an address, and a layout
/// is told once, so an answer stays well below the 8 MB that the desktop app accepts.
/// Only those count that the reader is told about.
const MOST_CHANGES: usize = 200;
/// The most positions that one request looks at, for the changes of every member. That
/// takes a few milliseconds.
const MOST_POSITIONS: i64 = 10_000;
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

fn block(record: &str) -> Result<Block, Failure> {
    serde_json::from_str(record).map_err(|_| Failure::Unavailable)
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
                Ok(BlockChange {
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

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AddBlock {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one addition and repeated on every retry.
    operation_id: String,
    /// Every point that what the person saw relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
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

/// The name and the destination as they will be stored.
fn details(
    name: Option<&str>,
    address: Option<&str>,
) -> Result<(Option<String>, Option<String>), Failure> {
    if name.is_some_and(|name| !valid_name(name)) {
        return Err(Failure::InvalidName);
    }
    let destination = address
        .map(|address| destination(address).ok_or(Failure::InvalidDestination))
        .transpose()?;
    Ok((name.map(|name| name.trim().to_owned()), destination))
}

pub(crate) async fn add(
    instance: &Instance,
    input: AddBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let request =
        details(Some(&input.name), Some(&input.destination)).map(|(name, destination)| {
            json!({ "add": {
                "name": name,
                "destination": destination,
                "paint": input.paint,
                "glyph": input.glyph,
            }})
        });
    change(
        instance,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        request,
    )
    .await
}

/// New values for some fields of a block. The others stay as they are.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct BlockFields {
    #[serde(default, deserialize_with = "given")]
    #[schema(value_type = String, required = false)]
    name: Option<String>,
    #[serde(default, deserialize_with = "given")]
    #[schema(value_type = String, required = false)]
    destination: Option<String>,
    #[serde(default, deserialize_with = "given")]
    #[schema(value_type = Paint, required = false)]
    paint: Option<Paint>,
    /// Null clears the icon. Leaving it out keeps the one it has.
    #[serde(default, deserialize_with = "given_or_null")]
    #[schema(value_type = Option<Glyph>)]
    glyph: Option<Value>,
}

/// Read a field that is there. Null is refused, never taken for a missing one.
fn given<'de, D: Deserializer<'de>, T: Deserialize<'de>>(value: D) -> Result<Option<T>, D::Error> {
    T::deserialize(value).map(Some)
}

fn given_or_null<'de, D: Deserializer<'de>>(value: D) -> Result<Option<Value>, D::Error> {
    given::<D, Option<Glyph>>(value).map(|glyph| glyph.map(|glyph| json!(glyph)))
}

/// The block a change is about, as the person saw it. PostgreSQL cannot read
/// every string, and one that is no ID names no block.
fn target(block_id: &str, version: i64) -> Result<Value, Failure> {
    if !valid_operation(block_id) {
        return Err(Failure::BlockUnavailable);
    }
    Ok(json!({ "block_id": block_id, "version": version }))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EditBlock {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one edit and repeated on every retry.
    operation_id: String,
    /// Every point that what the person saw relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    block_id: String,
    /// The version the person saw. A field someone else changed since then is
    /// never overwritten. Changes to other fields are kept together.
    version: i64,
    set: BlockFields,
}

pub(crate) async fn edit(
    instance: &Instance,
    input: EditBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let fields = input.set;
    let request = target(&input.block_id, input.version).and_then(|mut target| {
        let (name, destination) = details(fields.name.as_deref(), fields.destination.as_deref())?;
        let set: serde_json::Map<String, Value> = [
            ("name", name.map(|name| json!(name))),
            ("destination", destination.map(|address| json!(address))),
            ("paint", fields.paint.map(|paint| json!(paint))),
            ("glyph", fields.glyph),
        ]
        .into_iter()
        .filter_map(|(field, value)| Some((field.to_owned(), value?)))
        .collect();
        if set.is_empty() {
            return Err(Failure::InvalidRequest);
        }
        target["set"] = json!(set);
        Ok(json!({ "edit": target }))
    });
    change(
        instance,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        request,
    )
    .await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveBlock {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one removal and repeated on every retry.
    operation_id: String,
    /// Every point that what the person saw relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    block_id: String,
    /// The version the person agreed to remove.
    version: i64,
}

/// Remove the block from the workspace. The app it opens is never contacted.
pub(crate) async fn remove(
    instance: &Instance,
    input: RemoveBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let request = target(&input.block_id, input.version).map(|target| json!({ "remove": target }));
    change(
        instance,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        request,
    )
    .await
}

/// Commit one change, or find what this operation did before.
async fn change(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    operation_id: String,
    seen: &[Point],
    request: Result<Value, Failure>,
) -> Result<BlockChange, Failure> {
    let request = match request {
        Ok(request) if valid_operation(&operation_id) => request,
        refused => {
            // Invalid fields must not mask an ended session or a lost role.
            workspace.manager(instance, token).await?;
            return Err(refused.err().unwrap_or(Failure::InvalidRequest));
        }
    };
    let row = instance
        .db()
        .query_one(
            "SELECT * FROM change_block($1,$2,$3,$4,$5,$6,$7::text::jsonb,$8::text::jsonb)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &operation_id,
                &request.to_string(),
                &points(seen),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get("outcome") {
        "ok" => Ok(BlockChange {
            position: row.get("change_position"),
            mark: row.get("mark"),
            operation_id,
            effect: match row.get("removed") {
                Some(id) => Effect::Removed(id),
                None => Effect::Block(block(row.get("block"))?),
            },
        }),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "reused" => Err(Failure::OperationReused),
        "restored" => Err(Failure::Restored),
        "missing" => Err(Failure::BlockUnavailable),
        "changed" => Err(Failure::BlockChanged),
        _ => Err(Failure::Unavailable),
    }
}
