//! Removes records for good, with everything that the history says about them. Only from the trash:
//! by the Owner or an Admin, or by the server once they have been there for 30 days.
//!
//! What stays is that there was a record with this ID, when it changed and who did that. The ID can
//! then never be used again.
use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::time::sleep;
use utoipa::ToSchema;
use uuid::Uuid;

use super::decide::difference;
use super::enter::By;
use super::read::new_id;
use super::request::{Problem, Reason, Refused, RefusedBecause, Unsaved};
use super::{Actor, Beside, Done, Happens, MOST, record};
use crate::platform::{
    Database, Failure, Role, WorkspaceContext, Write, digest, id, valid_operation,
};
use crate::records::field::{Type, find as described, settle};
use crate::records::kind::{Field, Fields, Kind, Kinds, Loaded};

/// How often the server looks for what has been in the trash for long enough.
const TIDY: Duration = Duration::from_hours(1);

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EraseRecords {
    workspace: WorkspaceContext,
    operation_id: String,
    /// Of any kinds, and all of them in the trash. All are erased, or none.
    #[schema(min_items = 1, max_items = 500)]
    ids: Vec<String>,
}

/// What was erased, also when it is repeated.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = ErasedRecords)]
pub(crate) struct Erased {
    revision: i64,
    /// Names this revision in this history.
    mark: String,
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
}

pub(crate) async fn erase(
    db: &Database,
    kinds: Kinds,
    input: EraseRecords,
    token: &str,
    destination: &str,
) -> Result<Erased, Unsaved> {
    let workspace = input.workspace.at(destination)?;
    let ids: Option<Vec<_>> = input.ids.iter().map(|one| id(one)).collect();
    let ids = ids.filter(|ids| {
        let once: HashSet<_> = ids.iter().collect();
        (1..=MOST).contains(&ids.len())
            && once.len() == ids.len()
            && valid_operation(&input.operation_id)
    });
    let Some(ids) = ids else {
        workspace.allows(db, token, Role::manages).await?;
        return Err(Failure::InvalidRequest.into());
    };
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: None,
        may: Role::manages,
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let actor = by.enter(&mut write, &input.operation_id).await?;
    let request = serde_json::to_string(&input.ids).map_err(|_| Failure::Unavailable)?;
    let operation = (input.operation_id.as_str(), digest(&request));
    if let Some((revision, mark)) = earlier(&mut write, &actor, &operation).await? {
        let mark = mark.to_string();
        return Ok(Erased {
            revision,
            mark,
            ids,
        });
    }
    // A company with 20,000 contacts takes almost three seconds. Until the revision at the end only
    // whoever changes one of these waits.
    write.extend().await?;
    let done = wipe(&mut write, actor.workspace, kinds, &ids).await?;
    let missing: Vec<_> = ids
        .iter()
        .enumerate()
        .filter(|(_, id)| {
            !done
                .iter()
                .any(|one| one.record.id == **id && one.happens == Happens::Erased)
        })
        .collect();
    if !missing.is_empty() {
        return Err(refused(&mut write, actor.workspace, &missing).await?);
    }
    let (revision, mark) = record(write, &actor, &operation, &done, Beside::default()).await?;
    Ok(Erased {
        revision,
        mark: mark.to_string(),
        ids,
    })
}

/// The change that this operation made before.
pub(super) async fn earlier(
    write: &mut Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
) -> Result<Option<(i64, Uuid)>, Failure> {
    let found = sqlx::query!(
        r#"SELECT revision, mark, account_id = $3 AND request = $4 AS "same!" FROM record_changes
        WHERE workspace_id = $1 AND operation_id = $2"#,
        actor.workspace,
        operation,
        actor.account,
        request,
    )
    .fetch_optional(write.db())
    .await?;
    match found {
        Some(found) if !found.same => Err(Failure::OperationReused),
        found => Ok(found.map(|found| (found.revision, found.mark))),
    }
}

/// Say for each that was not erased whether it is not there or not in the trash.
async fn refused(
    write: &mut Write,
    workspace: Uuid,
    missing: &[(usize, &Uuid)],
) -> Result<Unsaved, Failure> {
    let ids: Vec<_> = missing.iter().map(|(_, id)| **id).collect();
    // All that is there was held and not in the trash. One that was erased before is not there.
    let there = sqlx::query!(
        "SELECT record_id, kind FROM changed_records r WHERE workspace_id = $1
            AND record_id = ANY($2) AND what = 'added' AND NOT EXISTS (SELECT FROM changed_records e
                WHERE e.workspace_id = $1 AND e.record_id = r.record_id AND e.what = 'erased')",
        workspace,
        &ids,
    )
    .fetch_all(write.db())
    .await?;
    let there: HashMap<_, _> = there
        .into_iter()
        .map(|row| (row.record_id, row.kind))
        .collect();
    let problems = missing.iter().map(|(at, id)| {
        let kind = there.get(id);
        Problem {
            at: *at,
            id: Some(id.to_string()),
            reason: if kind.is_some() {
                Reason::NotTrashed
            } else {
                Reason::Missing
            },
            kind: kind.cloned().unwrap_or_default(),
            ..Problem::default()
        }
    });
    Ok(Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems: problems.collect(),
    }))
}

/// Remove those of these records that are in the trash. All that this touches is held before the
/// first is removed, each kind before those that link to it, as in every save.
async fn wipe(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    ids: &[Uuid],
) -> Result<Vec<Done>, Failure> {
    let (mut held, mut gone, mut done) = (Vec::new(), Vec::new(), Vec::new());
    for kind in kinds {
        let left = if gone.is_empty() {
            Vec::new()
        } else {
            kind.left_by(write.db(), workspace, &gone).await?
        };
        let all: Vec<_> = ids.iter().chain(&left).copied().collect();
        kind.lock(write.db(), workspace, &all).await?;
        let mut these = kind.load(write.db(), workspace, ids).await?;
        these.retain(|one| one.trashed_at.is_some());
        let erased: Vec<_> = these.iter().map(|one| one.id).collect();
        gone.extend_from_slice(&erased);
        held.push((*kind, erased, left));
        done.extend(these.into_iter().map(|record| Done {
            at: 0,
            kind: *kind,
            happens: Happens::Erased,
            record: Loaded {
                version: record.version + 1,
                fields: Fields::new(),
                ..record
            },
            replaced: Vec::new(),
            follows: Vec::new(),
        }));
    }
    let mut said = Vec::new();
    for (kind, _, left) in held.iter().filter(|(.., left)| !left.is_empty()) {
        let was = kind.let_go(write.db(), workspace, left, &gone).await?;
        said.push((*kind, was));
    }
    for (kind, erased, _) in held.iter().rev() {
        if !erased.is_empty() {
            kind.erase(write.db(), workspace, erased).await?;
        }
    }
    for (kind, was) in said {
        done.extend(others(write, workspace, kind, was).await?);
    }
    for (at, one) in done.iter_mut().enumerate() {
        one.at = at;
    }
    if !gone.is_empty() {
        forget(write, workspace, &gone).await?;
    }
    Ok(done)
}

/// Write down what others said of them. Whoever had one of them as the main one gets the next that
/// they have, and without a next one there is nothing to say: nobody was shown a record in the
/// trash.
async fn others(
    write: &mut Write,
    workspace: Uuid,
    kind: &'static dyn Kind,
    said: Vec<(Uuid, Field, Value)>,
) -> Result<Vec<Done>, Failure> {
    let mut was: HashMap<Uuid, Fields> = HashMap::new();
    for (id, field, value) in said {
        was.entry(id).or_default().insert(field, value);
    }
    let ids: Vec<_> = was.keys().copied().collect();
    let mut done = Vec::new();
    for mut record in kind.load(write.db(), workspace, &ids).await? {
        let mut before = record.fields.clone();
        before.extend(was.remove(&record.id).unwrap_or_default());
        settle(kind.fields(), &before, &mut record.fields);
        let mut replaced = difference(&before, &record.fields);
        let is_main = |field: &str| {
            let of = described(kind.fields(), field);
            of.is_some_and(|of| matches!(of.is, Type::MainOf(_)))
        };
        replaced.retain(|one| one.after.is_some() || !is_main(&one.field));
        if replaced.is_empty() {
            continue;
        }
        record.version += 1;
        done.push(Done {
            at: 0,
            kind,
            happens: Happens::Edited,
            record,
            replaced,
            follows: Vec::new(),
        });
    }
    let mut records: Vec<_> = done.iter().map(|one| &one.record).collect();
    records.sort_by_key(|record| record.id);
    if !records.is_empty() {
        kind.write(write.db(), workspace, &records).await?;
    }
    Ok(done)
}

/// Take what the history says about these out of it. The digest of a save could tell whether
/// somebody with a certain address was in it.
async fn forget(write: &mut Write, workspace: Uuid, gone: &[Uuid]) -> Result<(), Failure> {
    // In one order, because two records of one import can be erased by two people at once.
    sqlx::query!(
        "SELECT c.revision FROM record_changes c WHERE c.workspace_id = $1 AND c.revision IN
            (SELECT r.revision FROM changed_records r
                WHERE r.workspace_id = $1 AND r.record_id = ANY($2))
        ORDER BY c.revision FOR NO KEY UPDATE",
        workspace,
        gone,
    )
    .fetch_all(write.db())
    .await?;
    sqlx::query!(
        "UPDATE record_changes c SET request = '' WHERE c.workspace_id = $1 AND c.request <> ''
            AND c.revision IN (SELECT r.revision FROM changed_records r
                WHERE r.workspace_id = $1 AND r.record_id = ANY($2))",
        workspace,
        gone,
    )
    .execute(write.db())
    .await?;
    sqlx::query!(
        "WITH kept AS (DELETE FROM record_undo_kept WHERE workspace_id = $1 AND record_id = ANY($2))
        UPDATE changed_records SET fields = CASE what WHEN 'edited' THEN '[]'::jsonb END
        WHERE workspace_id = $1 AND record_id = ANY($2) AND fields IS NOT NULL",
        workspace,
        gone,
    )
    .execute(write.db())
    .await?;
    Ok(())
}

/// Erase what has been in the trash for 30 days, until the server stops.
pub(crate) async fn tidy(db: Database, kinds: Kinds) {
    loop {
        // The next round comes to what this one could not do.
        let _ = empty(&db, kinds).await;
        tokio::select! {
            () = sleep(TIDY) => {}
            () = db.live.stopped() => return,
        }
    }
}

/// One workspace after another, and many records at a time. Nobody waits for all of them.
async fn empty(db: &Database, kinds: Kinds) -> Result<(), Failure> {
    for kind in kinds {
        let (mut except, mut most) = (Vec::new(), MOST);
        loop {
            let limit = i64::try_from(most).unwrap_or(1);
            let mut reading = Write::reading(db).await?;
            let mut due = kind.due(reading.db(), &except, limit).await?;
            drop(reading);
            let Some(workspace) = due.first().map(|(workspace, ..)| *workspace) else {
                break;
            };
            due.retain(|(of, ..)| *of == workspace);
            match erase_due(db, kinds, *kind, workspace, &due).await {
                Ok(()) => most = MOST,
                // Such as a company with very many contacts. Less at once takes less time.
                Err(_) if most > 1 => most = most.min(due.len()).div_ceil(2),
                Err(_) => {
                    except.push(workspace);
                    most = MOST;
                }
            }
        }
    }
    Ok(())
}

async fn erase_due(
    db: &Database,
    kinds: Kinds,
    kind: &'static dyn Kind,
    workspace: Uuid,
    due: &[(Uuid, Uuid, String)],
) -> Result<(), Failure> {
    let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
    let operation = new_id().ok_or(Failure::Unavailable)?.to_string();
    let actor = By::Server { workspace }
        .enter(&mut write, &operation)
        .await?;
    write.extend().await?;
    let all: Vec<_> = due.iter().map(|(_, id, _)| *id).collect();
    kind.lock(write.db(), workspace, &all).await?;
    // Somebody may have brought it back since, and deleted it again.
    let still: BTreeSet<_> = due.iter().map(|(_, id, since)| (*id, &**since)).collect();
    let mut ids = Vec::new();
    for record in kind.load(write.db(), workspace, &all).await? {
        if let Some(since) = &record.trashed_at
            && still.contains(&(record.id, &**since))
        {
            ids.push(record.id);
        }
    }
    let done = wipe(&mut write, workspace, kinds, &ids).await?;
    if !done.is_empty() {
        let operation = (&*operation, Vec::new());
        record(write, &actor, &operation, &done, Beside::default()).await?;
    }
    Ok(())
}
