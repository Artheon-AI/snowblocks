//! One part of a handover is an ordinary change. A workspace turn keeps the
//! team still, but other saves can keep editing the records until we hold them.
use std::collections::{BTreeMap, BTreeSet, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::super::{
    Actor, Asked, Beside, By, Done, EditField, Field, Found, Given, Kinds, MOST, Shape, Yields,
    fit, follows, read, store, write_change,
};
use crate::platform::{
    Database, Failure, Role, WorkspaceContext, Write, digest, id, valid_operation,
};
use crate::records::assigned::{Counts, counts};
use crate::records::kind::{Kind, find};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct HandOver {
    workspace: WorkspaceContext,
    /// Account ID of somebody who left.
    from: String,
    /// Account ID of the member who gets their records.
    to: String,
    operation_id: String,
    agent: Option<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub(crate) struct HandedOver {
    /// The change to undo. Absent when a colleague already moved the records.
    mark: Option<String>,
    moved: BTreeMap<String, i64>,
    left: BTreeMap<String, i64>,
}

pub(crate) async fn hand_over(
    db: &Database,
    kinds: Kinds,
    input: HandOver,
    token: &str,
    destination: &str,
) -> Result<HandedOver, Failure> {
    let workspace = input.workspace.at(destination)?;
    workspace.allows(db, token, Role::manages).await?;
    let here = id(destination).ok_or(Failure::InvalidRequest)?;
    let from = id(&input.from).ok_or(Failure::InvalidRequest)?;
    let to = id(&input.to).ok_or(Failure::InvalidRequest)?;
    let operation = &input.operation_id;
    if !valid_operation(operation) {
        return Err(Failure::InvalidRequest);
    }
    let mut write = Write::holding(db, here).await?.ok_or(Failure::Forbidden)?;
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: input.agent.as_deref(),
        may: Role::manages,
    };
    let actor = by.enter(&mut write, operation).await?;
    let request = digest(&format!("hand over {from} {to}"));
    if let Some(answer) = earlier(&mut write, &actor, operation, &request).await? {
        return Ok(answer);
    }
    let present = sqlx::query_scalar!(
        "SELECT id FROM memberships WHERE workspace_id=$1 AND account_id=$2",
        here,
        from
    )
    .fetch_optional(write.db())
    .await?;
    if present.is_some() {
        return Err(Failure::AccessChanged);
    }
    crate::workspaces::recipient(write.db(), here, from, to).await?;
    let (done, chosen) = transfer(&mut write, &actor, kinds, from, to).await?;
    let mut moved = Counts::new();
    for one in &done[..chosen] {
        *moved.entry(one.kind.name().to_owned()).or_default() += 1;
    }
    let mark = if done.is_empty() {
        // Even when a colleague moved everything, the counts of all kinds
        // must agree on one revision. A nonempty save holds it below.
        sqlx::query!(
            "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",
            here
        )
        .fetch_optional(write.db())
        .await?;
        None
    } else {
        let (_, mark) = write_change(
            &mut write,
            &actor,
            &(operation, request.clone()),
            &done,
            Beside::default(),
        )
        .await?;
        Some(mark.to_string())
    };
    let left = counts(&mut write, kinds, here, from).await?;
    let answer = HandedOver { mark, moved, left };
    // The change knows the assignments, but cannot reconstruct how many
    // remained at that moment. Keep just the counts and mark with save replies.
    sqlx::query!("INSERT INTO save_replies
        (workspace_id,operation_id,account_id,request,records,versions,conflicts,without_next_step,replaced,mentions)
        VALUES ($1,$2,$3,$4,'{}','{}','[]','{}',$5,'{}')",
        here,operation,actor.account,request,json!(answer)).execute(write.db()).await?;
    write.finish().await?;
    Ok(answer)
}

async fn earlier(
    write: &mut Write,
    actor: &Actor,
    operation: &str,
    request: &[u8],
) -> Result<Option<HandedOver>, Failure> {
    let row=sqlx::query!(
        r#"SELECT account_id AS "account_id?",request,replaced FROM save_replies WHERE workspace_id=$1 AND operation_id=$2
         UNION ALL SELECT account_id,request,NULL FROM record_changes WHERE workspace_id=$1 AND operation_id=$2"#,
        actor.workspace,operation
    ).fetch_all(write.db()).await?;
    if row.is_empty() {
        return Ok(None);
    }
    for one in row {
        if one.account_id == actor.account
            && one.request.as_deref() == Some(request)
            && let Some(previous) = one.replaced
        {
            return serde_json::from_value(previous)
                .map(Some)
                .map_err(|_| Failure::Unavailable);
        }
    }
    Err(Failure::OperationReused)
}

type Item = (&'static dyn Kind, Uuid);

/// What changed, those that somebody left first, and how many they are.
///
/// The first read only proposes IDs. Lock them and their companions in the
/// ordinary order, then decide from the rows as they are after waiting.
async fn transfer(
    write: &mut Write,
    actor: &Actor,
    kinds: Kinds,
    from: Uuid,
    to: Uuid,
) -> Result<(Vec<Done>, usize), Failure> {
    let mut proposed = Vec::new();
    for kind in kinds {
        if proposed.len() == MOST {
            break;
        }
        if let Some(assignment) = kind.assignment() {
            let limit = i64::try_from(MOST - proposed.len()).map_err(|_| Failure::Unavailable)?;
            let (_, ids) = (assignment.owned)(write.db(), actor.workspace, from, limit).await?;
            proposed.extend(ids.into_iter().map(|id| (*kind, id)));
        }
    }
    if proposed.is_empty() {
        return Ok((Vec::new(), 0));
    }
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let first = edits(&proposed, from, to)?;
    let asked = ask(&proposed, &first);
    let (read_first, _) = read(&asked, kinds, &shape, actor)?;
    let mut found = Found::hold(
        write,
        actor.workspace,
        kinds,
        &shape,
        &read_first,
        &BTreeSet::new(),
    )
    .await?;
    let chosen = choose(kinds, &proposed, &found, from);
    let edits = edits(&chosen, from, to)?;
    let asked = ask(&chosen, &edits);
    let (mut read, problems) = read(&asked, kinds, &shape, actor)?;
    let mut done = fit(&mut read, &found, actor, problems).map_err(|_| Failure::Unavailable)?;
    // A reminder goes on following whoever has its deal now.
    let from = follows::Cause::Named(&read);
    follows::apply(write, actor, kinds, &shape, (&mut found, &mut done), from).await?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    Ok((done, chosen.len()))
}

/// Each assignment is explicit, including a companion that normally follows
/// automatically. Keep the two in the same part and never change either twice.
fn choose(kinds: Kinds, proposed: &[Item], found: &Found, from: Uuid) -> Vec<Item> {
    let owned = |&(kind, id): &Item| {
        let Some(record) = found.records.get(&id) else {
            return false;
        };
        let Some(assignment) = kind.assignment() else {
            return false;
        };
        record.trashed_at.is_none()
            && record.fields.get(&Field::once(assignment.field)) == Some(&json!(from))
            && kind
                .completion()
                .is_none_or(|(at, _)| !record.fields.contains_key(&Field::once(at)))
    };
    let mut chosen = Vec::new();
    let mut seen = HashSet::new();
    for &(kind, id) in proposed.iter().filter(|item| owned(item)) {
        if !seen.insert(id) {
            continue;
        }
        let others = found
            .companions
            .iter()
            .filter(|(source, _, _)| *source == id);
        let others = others.filter_map(|(_, name, id)| Some((find(kinds, name)?, *id)));
        let others = others
            .filter(owned)
            .filter(|(_, id)| seen.insert(*id))
            .collect::<Vec<_>>();
        if chosen.len() + 1 + others.len() > MOST {
            break;
        }
        chosen.push((kind, id));
        chosen.extend(others);
    }
    chosen
}

fn edits(items: &[Item], from: Uuid, to: Uuid) -> Result<Vec<EditField>, Failure> {
    items
        .iter()
        .map(|(kind, _)| {
            let assignment = kind.assignment().ok_or(Failure::Unavailable)?;
            Ok(EditField {
                field: assignment.field.to_owned(),
                saw: Some(json!(from)),
                want: Some(json!(to)),
            })
        })
        .collect()
}

fn ask<'a>(items: &[Item], edits: &'a [EditField]) -> Vec<Asked<'a>> {
    items
        .iter()
        .zip(edits)
        .enumerate()
        .map(|(at, (&(kind, id), edit))| Asked {
            at,
            kind,
            id: Some(id),
            named: Some(id.to_string()),
            given: Given::Change(std::slice::from_ref(edit), None),
            place: None,
            replaces: false,
            yields: Yields::Nothing,
        })
        .collect()
}
