//! Validate names at selection. Keep the name only until the first
//! successful part. That save adds the option and pins its ID for the rest.
use serde_json::{Value, json};
use uuid::Uuid;

use super::{
    Actor, ChangeRecords, Failure, Kinds, Part, ResultOfPart, Shape, Work, Write, change,
    options::inline,
};
use crate::records::kind::Kind;

pub(super) async fn check(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    kind: &dyn Kind,
    shape: &Shape,
    input: &mut ChangeRecords,
    needs: &mut Vec<Uuid>,
) -> Result<(bool, bool), Failure> {
    if !input.set.values().any(inline::pending) {
        change::check(shape.of(kind), &input.set, needs)?;
        return Ok((false, false));
    }
    sqlx::query!("SAVEPOINT adding_options")
        .execute(write.db())
        .await?;
    let mut resolved = input.set.clone();
    let added = inline::set(write, kinds, actor, shape.of(kind), &mut resolved).await?;
    let preview = Shape::read(write.db(), kinds, actor.workspace).await?;
    change::check(preview.of(kind), &resolved, needs)?;
    sqlx::query!("ROLLBACK TO SAVEPOINT adding_options")
        .execute(write.db())
        .await?;
    // Keep references that already existed by ID, even in a mixed set.
    let pending = added.iter().map(|one| one.id).collect::<Vec<_>>();
    needs.retain(|id| !pending.contains(id));
    for (field, value) in &mut input.set {
        pin(value, &resolved[field], &pending);
    }
    Ok((
        !added.is_empty(),
        added.iter().any(|one| !one.list.contains(".own.")),
    ))
}

fn pin(value: &mut Value, resolved: &Value, pending: &[Uuid]) {
    if let Some(id) = resolved.as_str().and_then(crate::platform::id) {
        if !pending.contains(&id) {
            value.clone_from(resolved);
        }
    } else if let Some(values) = value.as_array_mut() {
        for (i, v) in values.iter_mut().enumerate() {
            pin(v, &resolved[i], pending);
        }
    } else if let Some(parts) = value.as_object_mut() {
        for (key, v) in parts {
            pin(v, &resolved[key], pending);
        }
    }
}

pub(super) async fn save(
    write: &mut Write,
    part: &Part<'_>,
    job: Uuid,
    mut set: serde_json::Map<String, Value>,
    trash: bool,
) -> Result<ResultOfPart, Failure> {
    if !set.values().any(inline::pending) {
        return change::save(write, part, &set, trash, None).await;
    }
    let actor = part.actor;
    let kind = crate::records::kind::find(part.kinds, part.name).ok_or(Failure::InvalidRequest)?;
    let shape = Shape::read(write.db(), part.kinds, actor.workspace).await?;
    sqlx::query!("SAVEPOINT adding_options")
        .execute(write.db())
        .await?;
    let added = inline::set(write, part.kinds, actor, shape.of(kind), &mut set).await?;
    let mut needs = Vec::new();
    let now = Shape::read(write.db(), part.kinds, actor.workspace).await?;
    change::check(now.of(kind), &set, &mut needs)?;
    let changes = (!added.is_empty()).then(|| json!(added));
    let result = change::save(write, part, &set, trash, changes).await?;
    if result.mark.is_some() {
        sqlx::query!(
            "UPDATE jobs SET work=$3,needs=needs || $4::uuid[] WHERE workspace_id=$1 AND id=$2",
            actor.workspace,
            job,
            json!(Work::Change { set, trash }),
            &needs
        )
        .execute(write.db())
        .await?;
    } else {
        sqlx::query!("ROLLBACK TO SAVEPOINT adding_options")
            .execute(write.db())
            .await?;
    }
    Ok(result)
}
