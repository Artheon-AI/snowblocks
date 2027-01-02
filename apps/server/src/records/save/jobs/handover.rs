//! One part of a handover is an ordinary change. A workspace turn keeps the
//! team still, but other saves can keep editing the records until we hold them.
use std::collections::{BTreeMap, BTreeSet, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::super::{
    Actor, Asked, Beside, By, EditField, Field, Found, Given, Kinds, MOST, Reason, Shape, Yields,
    fit, follows, read, store, write_change,
};
use super::{Job, Part, ResultOfPart, Skipped, Work};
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

#[derive(Serialize, ToSchema)]
pub(crate) struct HandedOver {
    #[serde(flatten)]
    receipt: Receipt,
    /// Above 500 records the job continues on the server. Follow its counts instead.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(required = false)]
    job: Option<Job>,
}

#[derive(Default, Serialize, Deserialize, ToSchema)]
struct Receipt {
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
    let old = super::removal::earlier(
        &mut write,
        &actor,
        &workspace,
        &(operation, request.clone()),
    )
    .await?;
    if let Some(job) = old
        && job.total > 500
    {
        return Ok(queued(job));
    }
    if let Some(answer) = earlier(&mut write, &actor, operation, &request).await? {
        return Ok(answer);
    }
    eligible(&mut write, here, from, to).await?;
    super::options::hold(&mut write, here, &super::options::Sets::Any).await?;
    super::privacy::hold(&mut write, here).await?;
    let rows = crate::records::query::assigned_to(write.db(), here, kinds, from).await?;
    let mut moved = Counts::new();
    let mut mark = None;
    if !rows.is_empty() {
        let member = id(&workspace.membership_id).ok_or(Failure::Forbidden)?;
        let job = start(
            &mut write,
            &actor,
            member,
            (operation, &request),
            (from, to),
            kinds,
            rows,
        )
        .await?;
        if job.total > 500 {
            write.finish().await?;
            return Ok(queued(job));
        }
        mark = job.mark.map(|m| m.to_string());
        for kind in sqlx::query_scalar!(
            r#"SELECT k AS "k!" FROM job_parts p,unnest(p.kinds,p.ids) AS item(k,id)
            WHERE workspace_id=$1 AND job_id=$2 AND item.id=ANY(p.changed)"#,
            here,
            job.id
        )
        .fetch_all(write.db())
        .await?
        {
            *moved.entry(kind).or_default() += 1;
        }
    }
    if mark.is_none() {
        sqlx::query!(
            "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",
            here
        )
        .fetch_optional(write.db())
        .await?;
    }
    let left = counts(&mut write, kinds, here, from).await?;
    let answer = HandedOver {
        receipt: Receipt { mark, moved, left },
        job: None,
    };
    // The change knows the assignments, but cannot reconstruct how many
    // remained at that moment. Keep just the counts and mark with save replies.
    sqlx::query!("INSERT INTO save_replies
        (workspace_id,operation_id,account_id,request,records,versions,conflicts,without_next_step,replaced,mentions)
        VALUES ($1,$2,$3,$4,'{}','{}','[]','{}',$5,'{}')",
        here,operation,actor.account,request,json!(answer.receipt)).execute(write.db()).await?;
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
                .map(|receipt| Some(HandedOver { receipt, job: None }))
                .map_err(|_| Failure::Unavailable);
        }
    }
    Err(Failure::OperationReused)
}

fn queued(job: Job) -> HandedOver {
    HandedOver {
        receipt: Receipt::default(),
        job: Some(job),
    }
}

pub(super) async fn eligible(
    write: &mut Write,
    here: Uuid,
    from: Uuid,
    to: Uuid,
) -> Result<(), Failure> {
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
    crate::workspaces::recipient(write.db(), here, from, to).await
}

type Selected = (String, Uuid, i64, Option<Uuid>);

#[derive(Default, Serialize)]
struct Batch {
    ids: Vec<Uuid>,
    versions: Vec<i64>,
    kinds: Vec<String>,
}

/// Place a reminder beside its source even at the boundary between two saves.
/// A reminder whose source belongs to someone else travels on its own.
fn batches(rows: Vec<Selected>) -> Vec<Batch> {
    let limit = if rows.len() <= MOST { MOST } else { 250 };
    let mut groups = Vec::<Vec<Selected>>::new();
    let mut index = HashMap::new();
    for row in rows {
        let at = *index.entry(row.3.unwrap_or(row.1)).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[at].push(row);
    }
    let mut all = Vec::new();
    let mut batch = Batch::default();
    for group in groups {
        if batch.ids.len() + group.len() > limit {
            all.push(std::mem::take(&mut batch));
        }
        for (kind, id, version, _) in group {
            batch.ids.push(id);
            batch.versions.push(version);
            batch.kinds.push(kind);
        }
    }
    all.push(batch);
    all
}

async fn start(
    write: &mut Write,
    actor: &Actor,
    member: Uuid,
    (operation, request): (&str, &[u8]),
    (from, to): (Uuid, Uuid),
    kinds: Kinds,
    rows: Vec<Selected>,
) -> Result<Job, Failure> {
    let total = i64::try_from(rows.len()).map_err(|_| Failure::Unavailable)?;
    let names: Vec<_> = rows
        .iter()
        .map(|r| r.0.clone())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let fields: Vec<_> = names
        .iter()
        .filter_map(|n| find(kinds, n)?.assignment().map(|a| a.field.to_owned()))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let work = Work::HandOver { from, to };
    let workspace = actor.workspace;
    // A small save announces only its result. Taking the job clock here
    // would reverse the worker's order of record locks and then the clock.
    let initial = if total > 500 { 0 } else { total };
    let job =
        sqlx::query_scalar!(
        "INSERT INTO jobs(workspace_id,operation_id,request,account_id,membership_id,source,agent,
        work,needs,kind,kinds,fields,needs_admin,handed_from,handed_to,total)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'{}',$9,$10,$11,true,$12,$13,$14) RETURNING id",
        workspace,operation,request,actor.account,member,actor.source,actor.agent,json!(work),
        names[0],&names,&fields,from,to,initial
    )
        .fetch_one(write.db())
        .await?;
    // Keep each kind's writes together, but alternate their batches.
    // A long stretch of company updates can hold up the team's edits.
    sqlx::query!(
        "INSERT INTO job_parts(workspace_id,job_id,part,ids,versions,kinds)
        SELECT $1,$2,row_number() OVER (ORDER BY turn,n),ids,versions,kinds FROM (
            SELECT p.*,row_number() OVER (PARTITION BY kinds[1] ORDER BY n) AS turn
            FROM ROWS FROM(jsonb_to_recordset($3) AS (ids uuid[],versions bigint[],kinds text[]))
            WITH ORDINALITY AS p(ids,versions,kinds,n)
        ) ordered",
        workspace,
        job,
        json!(batches(rows))
    )
    .execute(write.db())
    .await?;
    let run = sqlx::query_scalar!(
        "UPDATE jobs SET total=$3,run=gen_random_uuid()
        WHERE workspace_id=$1 AND id=$2 RETURNING run",
        workspace,
        job,
        total
    )
    .fetch_one(write.db())
    .await?;
    if total <= 500 {
        super::advance(write, kinds, actor, job, run, &names[0], work).await?;
    }
    super::status(write, workspace, Some(job), actor.account).await
}

type Item = (&'static dyn Kind, Uuid);

pub(super) async fn transfer(
    write: &mut Write,
    part: &Part<'_>,
    names: &[String],
    from: Uuid,
    to: Uuid,
) -> Result<ResultOfPart, Failure> {
    let (actor, kinds) = (part.actor, part.kinds);
    let proposed: Vec<_> = names
        .iter()
        .zip(part.ids)
        .map(|(name, &id)| Ok((find(kinds, name).ok_or(Failure::Unavailable)?, id)))
        .collect::<Result<_, Failure>>()?;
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
    let mut result = ResultOfPart::default();
    let mut chosen = Vec::new();
    for (kind, id) in proposed {
        let assignment = kind.assignment().ok_or(Failure::Unavailable)?;
        let reason = match found.records.get(&id) {
            None => Reason::Erased,
            Some(record) if record.trashed_at.is_some() => Reason::Trashed,
            Some(record)
                if record.fields.get(&Field::once(assignment.field)) != Some(&json!(from))
                    || kind
                        .completion()
                        .is_some_and(|(at, _)| record.fields.contains_key(&Field::once(at))) =>
            {
                Reason::Changed
            }
            Some(_) => {
                chosen.push((kind, id));
                result.changed.push(id);
                continue;
            }
        };
        result.skipped.push(Skipped { id, reason });
    }
    if chosen.is_empty() {
        return Ok(result);
    }
    let edits = edits(&chosen, from, to)?;
    let asked = ask(&chosen, &edits);
    let (mut read, problems) = read(&asked, kinds, &shape, actor)?;
    let mut done = fit(&mut read, &found, actor, problems).map_err(|_| Failure::Unavailable)?;
    // A reminder goes on following whoever has its deal now.
    let from = follows::Cause::Named(&read);
    follows::apply(write, actor, kinds, &shape, (&mut found, &mut done), from).await?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    let operation = crate::platform::secret().map_err(|_| Failure::Unavailable)?;
    let (_, mark) = write_change(
        write,
        actor,
        &(&operation, Vec::new()),
        &done,
        Beside {
            job: part.run,
            ..Beside::default()
        },
    )
    .await?;
    result.mark = Some(mark);
    Ok(result)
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
