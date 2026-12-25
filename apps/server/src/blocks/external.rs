//! The external apps saved in one workspace: add one, edit it or remove it.
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::json;
use snowblocks_local::catalog::Catalog;
use sqlx::types::Json;
use url::Url;
use utoipa::ToSchema;
use uuid::Uuid;

use super::records::{Block, BlockChange, Effect, Glyph, Paint, Point, block, few, points};
use crate::platform::{
    Change, Database, Failure, Operation, Recorded, Role, Taken, Turn, WorkspaceContext, id,
    stored_name, valid_operation,
};

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AddBlock {
    pub workspace: WorkspaceContext,
    /// Chosen by the client for this one addition and repeated on every retry.
    pub operation_id: String,
    /// Every point that what the person saw relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    pub seen: Vec<Point>,
    pub name: String,
    pub destination: String,
    /// The ready-made app the block stands for, by its ID in `catalog/apps.json`. None for any
    /// other app. The name and the address are free all the same.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    pub paint: Paint,
    pub glyph: Option<Glyph>,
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

/// The destination as it will be stored.
fn located(address: &str) -> Result<String, Failure> {
    destination(address).ok_or(Failure::InvalidDestination)
}

pub(crate) async fn add(
    db: &Database,
    input: AddBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let act = stored_name(&input.name).and_then(|name| {
        let destination = located(&input.destination)?;
        Ok(Act::Add {
            name,
            destination,
            app: input.app,
            paint: input.paint,
            glyph: input.glyph,
        })
    });
    change(
        db,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        act,
    )
    .await
}

/// New values for some fields of a block. The others stay as they are.
#[derive(Default, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct BlockFields {
    #[serde(
        default,
        deserialize_with = "given",
        skip_serializing_if = "Option::is_none"
    )]
    #[schema(value_type = String, required = false)]
    name: Option<String>,
    #[serde(
        default,
        deserialize_with = "given",
        skip_serializing_if = "Option::is_none"
    )]
    #[schema(value_type = String, required = false)]
    destination: Option<String>,
    #[serde(
        default,
        deserialize_with = "given",
        skip_serializing_if = "Option::is_none"
    )]
    #[schema(value_type = Paint, required = false)]
    paint: Option<Paint>,
    /// Null clears the icon. Leaving it out keeps the one it has.
    #[serde(
        default,
        deserialize_with = "given",
        skip_serializing_if = "Option::is_none"
    )]
    #[schema(value_type = Option<Glyph>)]
    #[expect(clippy::option_option, reason = "null is another wish than no wish")]
    glyph: Option<Option<Glyph>>,
}

/// Read a field that is there. Null is refused, never taken for a missing one.
fn given<'de, D: Deserializer<'de>, T: Deserialize<'de>>(value: D) -> Result<Option<T>, D::Error> {
    T::deserialize(value).map(Some)
}

impl BlockFields {
    /// The fields as they will be stored. There has to be one.
    fn checked(mut self) -> Result<Self, Failure> {
        self.name = self.name.as_deref().map(stored_name).transpose()?;
        self.destination = self.destination.as_deref().map(located).transpose()?;
        match self {
            Self {
                name: None,
                destination: None,
                paint: None,
                glyph: None,
            } => Err(Failure::InvalidRequest),
            fields => Ok(fields),
        }
    }
}

/// The block a change is about. PostgreSQL cannot keep every string, and one that is no ID
/// names no block.
fn target(block_id: String) -> Result<String, Failure> {
    let valid = valid_operation(&block_id).then_some(block_id);
    valid.ok_or(Failure::BlockUnavailable)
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
    db: &Database,
    input: EditBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let act = target(input.block_id).and_then(|block_id| {
        Ok(Act::Edit {
            block_id,
            version: input.version,
            set: input.set.checked()?,
        })
    });
    change(
        db,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        act,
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
    db: &Database,
    input: RemoveBlock,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let act = target(input.block_id).map(|block_id| Act::Remove {
        block_id,
        version: input.version,
    });
    change(
        db,
        &input.workspace.at(route)?,
        token,
        input.operation_id,
        &input.seen,
        act,
    )
    .await
}

/// What someone asks for. The history keeps it in this form, to recognise a retry.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Act {
    Add {
        name: String,
        destination: String,
        /// Left out without one, as before there were any.
        #[serde(skip_serializing_if = "Option::is_none")]
        app: Option<String>,
        paint: Paint,
        glyph: Option<Glyph>,
    },
    Edit {
        block_id: String,
        /// The one the person saw, here and below.
        version: i64,
        set: BlockFields,
    },
    Remove {
        block_id: String,
        version: i64,
    },
}

/// Whether `new` would replace a value that the person has not seen. A field that only one
/// side changed is no conflict, and neither is the same new value.
fn overwrites<T: PartialEq>(new: Option<&T>, seen: &T, saved: &T) -> bool {
    new.is_some_and(|new| saved != seen && saved != new)
}

/// The block after an edit that was made from `version`. `seen` is the block as that version
/// left it. A version that this block never had says nothing about what the person saw, so
/// it always conflicts.
fn edited(
    saved: Block,
    version: i64,
    seen: Option<&Block>,
    set: &BlockFields,
) -> Result<Block, Failure> {
    if saved.version != version {
        let seen = seen.ok_or(Failure::BlockChanged)?;
        if overwrites(set.name.as_ref(), &seen.name, &saved.name)
            || overwrites(
                set.destination.as_ref(),
                &seen.destination,
                &saved.destination,
            )
            || overwrites(set.paint.as_ref(), &seen.paint, &saved.paint)
            || overwrites(set.glyph.as_ref(), &seen.glyph, &saved.glyph)
        {
            return Err(Failure::BlockChanged);
        }
    }
    Ok(Block {
        name: set.name.clone().unwrap_or(saved.name),
        destination: set.destination.clone().unwrap_or(saved.destination),
        paint: set.paint.unwrap_or(saved.paint),
        glyph: set.glyph.unwrap_or(saved.glyph),
        ..saved
    })
}

/// Only what the person agreed to remove is removed, so any change since then is in the way.
fn removable(saved: &Block, version: i64) -> Result<(), Failure> {
    let same = saved.version == version;
    same.then_some(()).ok_or(Failure::BlockChanged)
}

/// Whether a new block can stand for this app. A block that is there keeps its app, whatever
/// becomes of that in the list.
fn addable(catalog: &Catalog, app: Option<&str>) -> Result<(), Failure> {
    let offered = app.is_none_or(|app| catalog.app(app).is_some());
    offered.then_some(()).ok_or(Failure::AppUnavailable)
}

/// Only a block that stands for an app has a logo.
fn drawable(app: Option<&str>, glyph: Option<Glyph>) -> Result<(), Failure> {
    let drawable = glyph != Some(Glyph::Logo) || app.is_some();
    drawable.then_some(()).ok_or(Failure::NoLogo)
}

/// Save one change, or find what this operation did before.
async fn change(
    db: &Database,
    workspace: &WorkspaceContext,
    token: &str,
    operation_id: String,
    seen: &[Point],
    act: Result<Act, Failure>,
) -> Result<BlockChange, Failure> {
    let act = match act {
        Ok(act) if valid_operation(&operation_id) => act,
        refused => {
            // Invalid fields must not mask an ended session or a lost role.
            workspace.allows(db, token, Role::manages).await?;
            return Err(refused.err().unwrap_or(Failure::InvalidRequest));
        }
    };
    let operation = Operation {
        id: &operation_id,
        request: &json!(act),
        seen: &points(seen),
        version: match act {
            Act::Add { .. } => 0,
            Act::Edit { version, .. } | Act::Remove { version, .. } => version,
        },
    };
    let turn = Turn::take_for(db, workspace, token, Role::manages, &operation).await?;
    let (recorded, effect) = match turn {
        Taken::New(turn) => apply(turn, &operation, &act).await?,
        Taken::Repeated(turn, recorded) => (recorded, earlier(turn, recorded).await?),
    };
    Ok(BlockChange {
        position: recorded.position,
        mark: recorded.mark.to_string(),
        operation_id,
        effect,
    })
}

async fn apply(
    mut turn: Turn,
    operation: &Operation<'_>,
    act: &Act,
) -> Result<(Recorded, Effect), Failure> {
    let next = turn.next;
    let record = match act {
        Act::Add {
            name,
            destination,
            app,
            paint,
            glyph,
        } => {
            // Only of a new block. A retry is answered also when the list changed since.
            addable(Catalog::today(), app.as_deref())?;
            drawable(app.as_deref(), *glyph)?;
            let workspace = turn.workspace;
            sqlx::query_scalar!(
                r#"INSERT INTO blocks AS b
                    (workspace_id, added_at, version, name, destination, app, paint, glyph)
                VALUES ($1,$2,$2,$3,$4,$5,$6,$7) RETURNING block_record(b) AS "block!""#,
                workspace,
                next,
                name,
                destination,
                app.as_deref(),
                *paint as Paint,
                *glyph as Option<Glyph>,
            )
            .fetch_one(turn.db())
            .await?
        }
        Act::Edit {
            block_id,
            version,
            set,
        } => {
            let (id, saved, seen) = find(&mut turn, block_id, *version).await?;
            let block = edited(saved, *version, seen.as_ref(), set)?;
            drawable(block.app.as_deref(), block.glyph)?;
            sqlx::query_scalar!(
                r#"UPDATE blocks b SET version = $2, name = $3, destination = $4, paint = $5,
                    glyph = $6
                WHERE b.id = $1 RETURNING block_record(b) AS "block!""#,
                id,
                next,
                block.name,
                block.destination,
                block.paint as Paint,
                block.glyph as Option<Glyph>,
            )
            .fetch_one(turn.db())
            .await?
        }
        Act::Remove { block_id, version } => {
            let (id, saved, _) = find(&mut turn, block_id, *version).await?;
            removable(&saved, *version)?;
            sqlx::query!("DELETE FROM blocks WHERE id = $1", id)
                .execute(turn.db())
                .await?;
            let recorded = turn.record(operation, Change::Removed(id)).await?;
            return Ok((recorded, Effect::Removed(id.to_string())));
        }
    };
    let effect = Effect::Block(block(&record)?);
    let recorded = turn.record(operation, Change::Block(&record)).await?;
    Ok((recorded, effect))
}

/// The block as it is saved, and as `version` left it if it had that one.
async fn find(
    turn: &mut Turn,
    block_id: &str,
    version: i64,
) -> Result<(Uuid, Block, Option<Block>), Failure> {
    let workspace = turn.workspace;
    let found = sqlx::query!(
        r#"SELECT b.id, block_record(b) AS "saved!: Json<Block>",
            (SELECT c.block FROM changes c WHERE c.workspace_id = b.workspace_id
                AND c.position = $3 AND c.block->>'block_id' = b.id::text) AS "seen: Json<Block>"
        FROM blocks b WHERE b.workspace_id = $1 AND b.id = $2 FOR UPDATE"#,
        workspace,
        id(block_id),
        version,
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::BlockUnavailable)?;
    Ok((found.id, found.saved.0, found.seen.map(|seen| seen.0)))
}

/// What the operation did when it was saved.
async fn earlier(mut turn: Turn, recorded: Recorded) -> Result<Effect, Failure> {
    let workspace = turn.workspace;
    let change = sqlx::query!(
        "SELECT block, removed FROM changes WHERE workspace_id = $1 AND position = $2",
        workspace,
        recorded.position,
    )
    .fetch_one(turn.db())
    .await?;
    match change.removed {
        Some(id) => Ok(Effect::Removed(id.to_string())),
        None => block(&change.block.unwrap_or_default()).map(Effect::Block),
    }
}

#[cfg(test)]
mod tests {
    use super::{Block, BlockFields, Catalog, Glyph, Paint, addable, drawable, edited, removable};
    use crate::platform::Failure;

    /// As it was added by the first change of its workspace.
    fn added() -> Block {
        Block {
            id: "a".into(),
            version: 1,
            name: "CRM".into(),
            destination: "https://crm.example/".into(),
            app: None,
            paint: Paint::Blue,
            glyph: Some(Glyph::Contacts),
        }
    }

    fn renamed(name: &str) -> BlockFields {
        BlockFields {
            name: Some(name.into()),
            ..BlockFields::default()
        }
    }

    #[test]
    fn an_edit_of_the_saved_version_changes_only_what_it_names() {
        let saved = Block {
            version: 7,
            ..added()
        };
        let expected = Block {
            name: "Sales".into(),
            ..saved.clone()
        };
        // Nothing can be unseen, so the history is not needed.
        assert_eq!(edited(saved, 7, None, &renamed("Sales")), Ok(expected));
    }

    #[test]
    fn changes_to_different_fields_are_kept_together() {
        let saved = Block {
            version: 2,
            paint: Paint::Red,
            ..added()
        };
        let edit = edited(saved, 1, Some(&added()), &renamed("Sales")).unwrap();
        assert_eq!((&*edit.name, edit.paint), ("Sales", Paint::Red));
    }

    #[test]
    fn a_value_that_was_not_seen_is_never_overwritten() {
        let changed = [
            (
                Block {
                    name: "Pipeline".into(),
                    ..added()
                },
                renamed("Sales"),
            ),
            (
                Block {
                    destination: "https://other.example/".into(),
                    ..added()
                },
                BlockFields {
                    destination: Some("https://new.example/".into()),
                    ..BlockFields::default()
                },
            ),
            (
                Block {
                    paint: Paint::Red,
                    ..added()
                },
                BlockFields {
                    paint: Some(Paint::Green),
                    ..BlockFields::default()
                },
            ),
            (
                Block {
                    glyph: None,
                    ..added()
                },
                BlockFields {
                    glyph: Some(Some(Glyph::Mail)),
                    ..BlockFields::default()
                },
            ),
        ];
        for (saved, set) in changed {
            let saved = Block {
                version: 2,
                ..saved
            };
            let refused = edited(saved, 1, Some(&added()), &set);
            assert_eq!(refused, Err(Failure::BlockChanged));
        }
    }

    #[test]
    fn one_unseen_value_refuses_the_whole_edit() {
        let saved = Block {
            version: 2,
            name: "Pipeline".into(),
            ..added()
        };
        let set = BlockFields {
            paint: Some(Paint::Red),
            ..renamed("Sales")
        };
        let refused = edited(saved, 1, Some(&added()), &set);
        assert_eq!(refused, Err(Failure::BlockChanged));
    }

    #[test]
    fn two_people_who_save_the_same_value_agree() {
        let saved = Block {
            version: 2,
            name: "Sales".into(),
            ..added()
        };
        let edit = edited(saved.clone(), 1, Some(&added()), &renamed("Sales"));
        assert_eq!(edit, Ok(saved));
    }

    #[test]
    fn clearing_the_icon_is_a_change_like_any_other() {
        let clear = BlockFields {
            glyph: Some(None),
            ..BlockFields::default()
        };
        assert_eq!(edited(added(), 1, None, &clear).unwrap().glyph, None);
        let saved = Block {
            version: 2,
            glyph: Some(Glyph::Mail),
            ..added()
        };
        let refused = edited(saved, 1, Some(&added()), &clear);
        assert_eq!(refused, Err(Failure::BlockChanged));
    }

    #[test]
    fn a_version_the_block_never_had_always_conflicts() {
        let refused = edited(added(), 5, None, &renamed("Sales"));
        assert_eq!(refused, Err(Failure::BlockChanged));
    }

    #[test]
    fn only_an_app_that_is_offered_can_be_added() {
        let catalog = r#"{ "jobs": [], "apps": [{ "id": "past", "name": "Past", "job": "crm",
            "about": "Gone", "address": "https://past.example", "logo": "past.svg", "fit": 1,
            "offered": false }] }"#;
        let catalog: Catalog = serde_json::from_str(catalog).unwrap();
        assert_eq!(
            addable(&catalog, Some("past")),
            Err(Failure::AppUnavailable)
        );
        assert_eq!(
            addable(&catalog, Some("hubspot")),
            Err(Failure::AppUnavailable)
        );
        assert_eq!(addable(&catalog, None), Ok(()));
        assert_eq!(addable(Catalog::today(), Some("hubspot")), Ok(()));
        // Its blocks stay as they are.
        assert_eq!(drawable(Some("past"), Some(Glyph::Logo)), Ok(()));
    }

    #[test]
    fn a_logo_needs_an_app() {
        assert_eq!(drawable(None, Some(Glyph::Logo)), Err(Failure::NoLogo));
        assert_eq!(drawable(None, Some(Glyph::Mail)), Ok(()));
        assert_eq!(drawable(Some("hubspot"), None), Ok(()));
    }

    #[test]
    fn a_block_is_removed_only_as_it_was_seen() {
        assert_eq!(removable(&added(), 1), Ok(()));
        let saved = Block {
            version: 2,
            ..added()
        };
        assert_eq!(removable(&saved, 1), Err(Failure::BlockChanged));
    }
}
