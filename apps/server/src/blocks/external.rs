//! The external apps saved in one workspace: add one, edit it or remove it.
use serde::{Deserialize, Deserializer};
use serde_json::{Value, json};
use url::Url;
use utoipa::ToSchema;

use super::records::{BlockChange, Effect, Glyph, Paint, Point, block, few, points};
use crate::platform::{Failure, Instance, WorkspaceContext, digest, valid_name, valid_operation};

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
