//! A job owns a fixed set of records. A worker only holds a job while
//! saving one part. Losing that transaction loses its progress as well.
mod change;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::time::{Duration, sleep};
use utoipa::ToSchema;
use uuid::Uuid;

use super::{Actor, By, Kinds, Shape, options};
use crate::platform::{
    Database, Failure, Role, WorkspaceContext, Write, digest, id, valid_operation,
};
use crate::records::{
    answer::Reading,
    kind::find,
    query::{Asked, OnBoard, Query},
};

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeRecords {
    workspace: WorkspaceContext,
    operation_id: String,
    agent: Option<String>,
    kind: String,
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
    set: Map<String, Value>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Work {
    Change { set: Map<String, Value> },
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ShowJob {
    workspace: WorkspaceContext,
    id: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Job {
    #[schema(value_type=String)]
    id: Uuid,
    #[schema(value_type=Option<String>)]
    run: Option<Uuid>,
    kind: String,
    state: &'static str,
    reason: Option<String>,
    total: i64,
    done: i64,
    changed: i64,
    skipped: i64,
}

pub(crate) async fn show(
    db: &Database,
    input: ShowJob,
    token: &str,
    destination: &str,
) -> Result<Job, Failure> {
    let context = input.workspace.at(destination)?;
    let mut reading = Reading::open(db, &context, token).await?;
    let wanted = input
        .id
        .map(|s| id(&s).ok_or(Failure::ChangeUnknown))
        .transpose()?;
    status(&mut reading.write, reading.workspace, wanted).await
}

async fn status(write: &mut Write, workspace: Uuid, wanted: Option<Uuid>) -> Result<Job, Failure> {
    let row = sqlx::query!(
        r#"SELECT id,run,kind,reason,total,done,changed,skipped,ended_at IS NOT NULL AS "ended!" FROM jobs
      WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id=$2)
      ORDER BY (ended_at IS NULL) DESC,started_at DESC LIMIT 1"#,
        workspace,
        wanted
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::ChangeUnknown)?;
    let state = if row.reason.is_some() {
        "failed"
    } else if row.ended {
        "done"
    } else {
        "running"
    };
    Ok(Job {
        id: row.id,
        run: row.run,
        kind: row.kind,
        reason: row.reason,
        state,
        total: row.total,
        done: row.done,
        changed: row.changed,
        skipped: row.skipped,
    })
}

pub(crate) async fn start(
    db: &Database,
    kinds: Kinds,
    mut input: ChangeRecords,
    token: &str,
    destination: &str,
) -> Result<Job, Failure> {
    input.workspace = input.workspace.at(destination)?;
    let mut write = Write::in_line(db, &format!("records/{destination}")).await?;
    let actor = By::Person {
        workspace: &input.workspace,
        token,
        agent: input.agent.as_deref(),
        may: Role::edits,
    }
    .enter(&mut write, &input.operation_id)
    .await?;
    let workspace = actor.workspace;
    if !valid_operation(&input.operation_id) {
        return Err(Failure::InvalidRequest);
    }
    let request = digest(&json!(input).to_string());
    let member = id(&input.workspace.membership_id).ok_or(Failure::Forbidden)?;
    options::hold(&mut write, workspace, &options::Sets::Any).await?;
    let shape = Shape::read(write.db(), kinds, workspace).await?;
    let kind = find(kinds, &input.kind).ok_or(Failure::InvalidRequest)?;
    let work = Work::Change { set: input.set };
    let job=sqlx::query_scalar!("INSERT INTO jobs (workspace_id,operation_id,request,account_id,membership_id,source,agent,work,kind,run)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,gen_random_uuid()) RETURNING id",workspace,input.operation_id,request,actor.account,member,actor.source,actor.agent,json!(work),input.kind)
      .fetch_one(write.db()).await?;
    let query = Query::read(
        write.db(),
        workspace,
        (kind, &shape),
        Asked {
            board: OnBoard {
                among: Some(&input.ids),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .await?;
    let total = query.settle(write.db(), workspace, job, 250).await?;
    sqlx::query!(
        "UPDATE jobs SET total=$3 WHERE workspace_id=$1 AND id=$2",
        workspace,
        job,
        total
    )
    .execute(write.db())
    .await?;
    let answer = status(&mut write, workspace, Some(job)).await?;
    write.finish().await?;
    Ok(answer)
}

pub(crate) async fn work(db: Database, kinds: Kinds) {
    let worker = async {
        loop {
            let Ok(pool) = db.pool() else { return };
            let pending = sqlx::query_scalar!(
                "SELECT DISTINCT workspace_id FROM jobs WHERE ended_at IS NULL"
            )
            .fetch_all(pool)
            .await;
            let mut advanced = false;
            for workspace in pending.unwrap_or_default() {
                match part(&db, kinds, workspace).await {
                    Ok(more) => advanced |= more,
                    Err(error) => {
                        tracing::warn!(?error, "Unable to save part of a job. Will try again.")
                    }
                }
            }
            if !advanced {
                sleep(Duration::from_secs(1)).await;
            }
        }
    };
    tokio::select! { ()=worker=>{} ()=db.live.stopped()=>{} }
}

pub(crate) async fn part(db: &Database, kinds: Kinds, workspace: Uuid) -> Result<bool, Failure> {
    let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
    By::Server { workspace }.enter(&mut write, "").await?;
    options::hold(&mut write, workspace, &options::Sets::Any).await?;
    let Some(job)=sqlx::query!("SELECT id,kind,account_id,membership_id,agent,source,work,run FROM jobs
        WHERE workspace_id=$1 AND ended_at IS NULL ORDER BY started_at,id LIMIT 1 FOR NO KEY UPDATE",workspace)
        .fetch_optional(write.db()).await? else {return Ok(false)};
    let actor = Actor {
        workspace,
        account: Some(job.account_id),
        agent: job.agent,
        source: job.source,
    };
    let row=sqlx::query!("SELECT part,ids,versions FROM job_parts WHERE workspace_id=$1 AND job_id=$2 AND changed IS NULL ORDER BY part LIMIT 1",workspace,job.id)
        .fetch_one(write.db()).await?;
    let work: Work = serde_json::from_value(job.work.ok_or(Failure::Unavailable)?)
        .map_err(|_| Failure::Unavailable)?;
    let changed = match work {
        Work::Change { set } => {
            change::save(
                &mut write, kinds, &actor, job.run, &job.kind, &row.ids, &set,
            )
            .await?
        }
    };
    sqlx::query!(
        "UPDATE job_parts SET changed=$4 WHERE workspace_id=$1 AND job_id=$2 AND part=$3",
        workspace,
        job.id,
        row.part,
        &changed
    )
    .execute(write.db())
    .await?;
    let more = sqlx::query_scalar!(
        r#"UPDATE jobs SET done=done+$3,changed=changed+$4,
        ended_at=CASE WHEN done+$3=total THEN clock_timestamp() END
        WHERE workspace_id=$1 AND id=$2 RETURNING ended_at IS NULL AS "more!""#,
        workspace,
        job.id,
        i64::try_from(row.ids.len()).unwrap_or_default(),
        i64::try_from(changed.len()).unwrap_or_default()
    )
    .fetch_one(write.db())
    .await?;
    write.finish().await?;
    Ok(more)
}
