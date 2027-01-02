//! A job owns a fixed set of records. A worker only holds a job while
//! saving one part. Losing that transaction loses its progress as well.
mod back;
pub(super) use back::undo;
mod change;
mod choices;
mod privacy;
pub(super) mod removal;
pub(super) use privacy::{erasing, expire, forget};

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
    /// Either these IDs or a filter. An empty where selects every live record.
    #[schema(value_type = Option<Vec<String>>)]
    ids: Option<Vec<Uuid>>,
    #[serde(rename = "where")]
    conditions: Option<Vec<crate::records::Condition>>,
    #[serde(default)]
    any: Vec<crate::records::Condition>,
    search: Option<String>,
    #[serde(default)]
    shown: Vec<String>,
    time_zone: Option<String>,
    /// Required for agents. The server checks it against the fixed set.
    count: Option<i64>,
    #[serde(default)]
    set: Map<String, Value>,
    #[serde(default)]
    trash: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Work {
    Remove(removal::Removal),
    Undo,
    Change {
        set: Map<String, Value>,
        trash: bool,
    },
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ShowJob {
    workspace: WorkspaceContext,
    id: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Job {
    #[schema(value_type=String)]
    id: Uuid,
    #[schema(value_type=Option<String>)]
    pub(super) run: Option<Uuid>,
    #[schema(value_type=String)]
    account_id: Uuid,
    kind: String,
    /// All affected kinds for an option shared by several kinds.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required = false)]
    kinds: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required=false,value_type=Vec<String>)]
    option_ids: Vec<Uuid>,
    /// The fields that it sets, by key. None if it moves records to the trash.
    fields: Vec<String>,
    state: &'static str,
    same: i64,
    waiting_for: Option<WaitingFor>,
    #[schema(value_type=Option<String>)]
    undoes: Option<Uuid>,
    reason: Option<String>,
    pub(super) total: i64,
    done: i64,
    changed: i64,
    skipped: i64,
    #[schema(value_type=Option<String>)]
    mark: Option<Uuid>,
    /// Only IDs and fixed reasons. No values from the records.
    reasons: Vec<Skipped>,
}

#[derive(Debug, Serialize, ToSchema)]
struct WaitingFor {
    #[schema(value_type=String)]
    account_id: Uuid,
    #[serde(flatten)]
    person: crate::accounts::Named,
    left: bool,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
struct Skipped {
    #[schema(value_type=String)]
    id: Uuid,
    reason: super::Reason,
}

/// Always name the job, so a retry can never stop the next one.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct StopJob {
    workspace: WorkspaceContext,
    id: String,
}

pub(crate) async fn stop(
    db: &Database,
    input: StopJob,
    token: &str,
    destination: &str,
) -> Result<Job, Failure> {
    let context = input.workspace.at(destination)?;
    let mut write = Write::in_line(db, &format!("records/{destination}")).await?;
    let actor = By::Person {
        workspace: &context,
        token,
        agent: None,
        may: Role::edits,
    }
    .enter(&mut write, &input.id)
    .await?;
    let job = id(&input.id).ok_or(Failure::ChangeUnknown)?;
    let workspace = actor.workspace;
    let allowed = sqlx::query_scalar!(
        r#"SELECT (j.membership_id=m.id AND NOT j.needs_admin) OR m.role IN ('owner','admin') AS "allowed!"
        FROM jobs j JOIN memberships m ON m.workspace_id=j.workspace_id AND m.id=$3
        WHERE j.workspace_id=$1 AND j.id=$2 FOR NO KEY UPDATE OF j"#,
        workspace,
        job,
        id(&context.membership_id)
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::ChangeUnknown)?;
    if !allowed {
        return Err(Failure::Forbidden);
    }
    end(&mut write, workspace, job, "stopped").await?;
    let result = status(&mut write, workspace, Some(job)).await?;
    write.finish().await?;
    Ok(result)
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

pub(super) async fn status(
    write: &mut Write,
    workspace: Uuid,
    wanted: Option<Uuid>,
) -> Result<Job, Failure> {
    let row = sqlx::query!(
        r#"SELECT id, account_id, run, mark, kind, fields, kinds, option_ids, reason, total, done, changed, skipped,undoes,
          ended_at IS NOT NULL AS "ended!" FROM jobs
      WHERE workspace_id=$1 AND (id=$2 OR ($2::uuid IS NULL AND run IS NOT NULL))
      ORDER BY CASE WHEN ended_at IS NULL THEN started_at END ASC NULLS LAST, started_at DESC,id LIMIT 1"#,
        workspace,
        wanted
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::ChangeUnknown)?;
    let waiting_for = if row.ended {
        None
    } else {
        sqlx::query!(
            r#"SELECT j.account_id AS "account_id!",a.username AS "username!",a.name AS "name!", m.id IS NULL AS "left!"
            FROM jobs j JOIN accounts a ON a.id=j.account_id
            LEFT JOIN memberships m ON m.workspace_id=$1 AND m.id=j.membership_id
            WHERE j.workspace_id=$1 AND j.ended_at IS NULL
                AND (j.started_at,j.id)<(SELECT started_at,id FROM jobs WHERE workspace_id=$1 AND id=$2)
            ORDER BY j.started_at,j.id LIMIT 1"#,workspace,row.id
        ).fetch_optional(write.db()).await?.map(|who|WaitingFor{
            account_id:who.account_id,
            person:crate::accounts::Named{username:who.username,name:who.name},
            left:who.left,
        })
    };
    let state = if waiting_for.is_some() {
        "waiting"
    } else if row.reason.as_deref() == Some("stopped") {
        "stopped"
    } else if row.reason.is_some() {
        "failed"
    } else if row.ended {
        "done"
    } else {
        "running"
    };
    let mut reasons = Vec::new();
    if row.skipped > 0 {
        let parts = sqlx::query_scalar!(
            "SELECT skipped FROM job_parts WHERE workspace_id=$1 AND job_id=$2
                AND skipped IS NOT NULL ORDER BY part",
            workspace,
            row.id
        )
        .fetch_all(write.db())
        .await?;
        for part in parts.into_iter().flatten() {
            reasons.extend(
                serde_json::from_value::<Vec<Skipped>>(part).map_err(|_| Failure::Unavailable)?,
            );
        }
    }
    Ok(Job {
        waiting_for,
        same: row.done - row.changed - row.skipped,
        undoes: row.undoes,
        mark: row.mark,
        reasons,
        id: row.id,
        run: row.run,
        account_id: row.account_id,
        kind: row.kind,
        kinds: row.kinds,
        option_ids: row.option_ids,
        fields: row.fields,
        reason: row.reason,
        state,
        total: row.total,
        done: row.done,
        changed: row.changed,
        skipped: row.skipped,
    })
}

impl ChangeRecords {
    fn selection(&self) -> Result<Asked<'_>, Failure> {
        let filter = self.conditions.is_some()
            || !self.any.is_empty()
            || self.search.as_ref().is_some_and(|s| !s.trim().is_empty());
        if self.ids.is_some() == filter || self.trash != self.set.is_empty() {
            return Err(Failure::InvalidRequest);
        }
        Ok(Asked {
            board: OnBoard {
                among: self.ids.as_deref(),
                ..Default::default()
            },
            conditions: self.conditions.as_deref().unwrap_or_default(),
            any: &self.any,
            search: self.search.as_deref(),
            shown: &self.shown,
            time_zone: self.time_zone.as_deref(),
            ..Default::default()
        })
    }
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
    if let Some(old) = sqlx::query!(
        "SELECT id,membership_id,request FROM jobs WHERE workspace_id=$1 AND operation_id=$2",
        workspace,
        input.operation_id
    )
    .fetch_optional(write.db())
    .await?
    {
        if old.membership_id != member || old.request.as_ref() != Some(&request) {
            return Err(Failure::OperationReused);
        }
        return status(&mut write, workspace, Some(old.id)).await;
    }
    if input.set.values().any(options::inline::pending) {
        options::alone(&mut write, workspace).await?;
    } else {
        options::hold(&mut write, workspace, &options::Sets::Any).await?;
    }
    privacy::hold(&mut write, workspace).await?;
    let shape = Shape::read(write.db(), kinds, workspace).await?;
    let kind = find(kinds, &input.kind).ok_or(Failure::InvalidRequest)?;
    let query = Query::read(write.db(), workspace, (kind, &shape), input.selection()?).await?;
    let mut needs = query.needs();
    let (changes_options, admin) = choices::check(
        &mut write, kinds, &actor, kind, &shape, &mut input, &mut needs,
    )
    .await?;
    let size = if kind
        .board()
        .is_some_and(|b| input.set.contains_key(b.field))
    {
        100
    } else {
        250
    };
    let fields: Vec<_> = input.set.keys().cloned().collect();
    let work = Work::Change {
        set: input.set,
        trash: input.trash,
    };
    let job = sqlx::query_scalar!(
        "INSERT INTO jobs (workspace_id,operation_id,request,account_id,membership_id,
            source,agent,work,kind,needs,fields,changes_options,needs_admin)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
        workspace,
        input.operation_id,
        request,
        actor.account,
        member,
        actor.source,
        actor.agent,
        json!(work),
        input.kind,
        &needs,
        &fields,
        changes_options,
        admin
    )
    .fetch_one(write.db())
    .await?;
    let total = query.settle(write.db(), workspace, job, size).await?;
    if input.count.is_some_and(|n| n != total)
        || (actor.agent.is_some() || actor.source == "agent") && input.count.is_none()
    {
        return Err(Failure::CountChanged { records: total });
    }
    let run = sqlx::query_scalar!(
        "UPDATE jobs SET total=$3::bigint,run=CASE WHEN $3::bigint>500 THEN gen_random_uuid() END,
        ended_at=CASE WHEN $3=0 THEN clock_timestamp() END,work=CASE WHEN $3>0 THEN work END
        WHERE workspace_id=$1 AND id=$2 RETURNING run",
        workspace,
        job,
        total
    )
    .fetch_one(write.db())
    .await?;
    if run.is_none() && total > 0 {
        advance(&mut write, kinds, &actor, job, run, &input.kind, work).await?;
    }
    let answer = status(&mut write, workspace, Some(job)).await?;
    write.finish().await?;
    Ok(answer)
}

pub(crate) async fn work(db: Database, kinds: Kinds) {
    let worker = async {
        loop {
            let Ok(pool) = db.pool() else { return };
            let pending = sqlx::query_scalar!(
                "SELECT workspace_id FROM (
                    SELECT DISTINCT ON (workspace_id) workspace_id,retry_at FROM jobs
                    WHERE ended_at IS NULL ORDER BY workspace_id,started_at,id
                ) first WHERE retry_at IS NULL OR retry_at<=clock_timestamp()"
            )
            .fetch_all(pool)
            .await;
            let mut advanced = false;
            for workspace in pending.unwrap_or_default() {
                match part(&db, kinds, workspace).await {
                    Ok(more) => advanced |= more,
                    Err(error) => {
                        tracing::warn!(?error, "Unable to save part of a job.");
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
    let Some(next) = sqlx::query!(
        "SELECT id,account_id,membership_id,needs_admin,changes_options FROM jobs
        WHERE workspace_id=$1 AND ended_at IS NULL ORDER BY started_at,id LIMIT 1",
        workspace
    )
    .fetch_optional(write.db())
    .await?
    else {
        return Ok(false);
    };
    // Hold the original account and membership until this part commits.
    // A session ending changes neither. A later membership cannot take over.
    let role = sqlx::query_scalar!(
        r#"WITH person AS MATERIALIZED
        (SELECT id FROM accounts WHERE id=$1 FOR SHARE)
        SELECT m.role AS "role!: Role" FROM person JOIN memberships m ON m.account_id=person.id
        WHERE m.workspace_id=$2 AND m.id=$3 FOR SHARE OF m"#,
        next.account_id,
        workspace,
        next.membership_id
    )
    .fetch_optional(write.db())
    .await?;
    if next.needs_admin || next.changes_options {
        options::alone(&mut write, workspace).await?;
    } else {
        options::hold(&mut write, workspace, &options::Sets::Any).await?;
    }
    privacy::hold(&mut write, workspace).await?;
    let Some(job) = sqlx::query!(
        "SELECT id,kind,agent,source,work,run,done FROM jobs
        WHERE workspace_id=$1 AND id=$2 AND ended_at IS NULL FOR NO KEY UPDATE SKIP LOCKED",
        workspace,
        next.id
    )
    .fetch_optional(write.db())
    .await?
    else {
        return Ok(false);
    };
    if !role.is_some_and(Role::edits) || next.needs_admin && !role.is_some_and(Role::manages) {
        let why = if role.is_none() {
            "left"
        } else {
            "cannot_edit"
        };
        end(&mut write, workspace, job.id, why).await?;
        write.finish().await?;
        return Ok(false);
    }
    let actor = Actor {
        manages: role.is_some_and(Role::manages),
        workspace,
        account: Some(next.account_id),
        agent: job.agent,
        source: job.source,
    };
    let attempt = async {
        let work: Work = serde_json::from_value(job.work.ok_or(Failure::Unavailable)?)
            .map_err(|_| Failure::Unavailable)?;
        let more = advance(&mut write, kinds, &actor, job.id, job.run, &job.kind, work).await?;
        write.finish().await?;
        Ok(more)
    }
    .await;
    if attempt.is_err() {
        // The failed transaction is gone. Never charge the next part for
        // a lost reply after commit, or count time with PostgreSQL down.
        sqlx::query!(
            "UPDATE jobs SET failures=failures+1,
                retry_at=clock_timestamp()+make_interval(secs=>least(16,1<<failures)),
                reason=CASE WHEN failures>=5 THEN 'could_not_save' END,
                ended_at=CASE WHEN failures>=5 THEN clock_timestamp() END,
                work=CASE WHEN failures<5 THEN work END
            WHERE workspace_id=$1 AND id=$2 AND done=$3 AND ended_at IS NULL",
            workspace,
            job.id,
            job.done
        )
        .execute(db.pool()?)
        .await?;
    }
    attempt
}

async fn advance(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    job: Uuid,
    run: Option<Uuid>,
    name: &str,
    work: Work,
) -> Result<bool, Failure> {
    let workspace = actor.workspace;
    let row = sqlx::query!(
        r#"SELECT part,ids,versions,kind,undo_revision,
        (SELECT cardinality(option_ids)>0 FROM jobs WHERE workspace_id=$1 AND id=$2) AS "removal!",
        NOT EXISTS (SELECT FROM job_parts later
        WHERE later.workspace_id=$1 AND later.job_id=$2 AND later.part>p.part AND later.changed IS NULL) AS "last!" FROM job_parts p WHERE workspace_id=$1 AND job_id=$2
        AND changed IS NULL ORDER BY part LIMIT 1"#,
        workspace,
        job
    )
    .fetch_one(write.db())
    .await?;
    let part = Part {
        kinds,
        actor,
        run,
        name: row.kind.as_deref().unwrap_or(name),
        ids: &row.ids,
        versions: &row.versions,
    };
    let mut last = row.last;
    let result = match work {
        Work::Remove(removal) if row.kind.is_some() => {
            if last {
                last = removal.last(write, &part, job, row.part).await?;
            }
            removal.save(write, &part, last).await?
        }
        Work::Remove(_) | Work::Undo => {
            if row.removal {
                sqlx::query!("SAVEPOINT returning_option")
                    .execute(write.db())
                    .await?;
            }
            match back::save(
                write,
                &part,
                row.undo_revision.unwrap_or(-row.part),
                row.removal,
            )
            .await
            {
                Err(error @ (Failure::OptionNameTaken | Failure::OptionFixed)) if row.removal => {
                    sqlx::query!("ROLLBACK TO SAVEPOINT returning_option")
                        .execute(write.db())
                        .await?;
                    let reason = if matches!(error, Failure::OptionNameTaken) {
                        "option_name_taken"
                    } else {
                        "option_removed"
                    };
                    end(write, workspace, job, reason).await?;
                    return Ok(false);
                }
                other => other?,
            }
        }
        Work::Change { set, trash } => choices::save(write, &part, job, set, trash).await?,
    };
    let reasons = (!result.skipped.is_empty()).then(|| json!(result.skipped));
    let more=sqlx::query_scalar!(
        r#"WITH saved AS (
        UPDATE job_parts SET changed=$4,skipped=$5 WHERE workspace_id=$1 AND job_id=$2 AND part=$3
        RETURNING cardinality(ids) AS n)
        UPDATE jobs SET failures=0,retry_at=NULL,done=done+n,changed=changed+cardinality($4),skipped=skipped+coalesce(jsonb_array_length($5),0),
            ended_at=CASE WHEN $7 THEN clock_timestamp() END,
            work=CASE WHEN NOT $7 THEN work END,mark=CASE WHEN run IS NULL THEN $6::uuid END
        FROM saved WHERE workspace_id=$1 AND id=$2 RETURNING ended_at IS NULL AS "more!""#,
        workspace,
        job,
        row.part,
        &result.changed,
        reasons,
        result.mark, last
    )
        .fetch_one(write.db()).await?;
    Ok(more)
}

struct Part<'a> {
    kinds: Kinds,
    actor: &'a Actor,
    run: Option<Uuid>,
    name: &'a str,
    ids: &'a [Uuid],
    versions: &'a [i64],
}

#[derive(Default)]
struct ResultOfPart {
    changed: Vec<Uuid>,
    skipped: Vec<Skipped>,
    mark: Option<Uuid>,
}

async fn end(write: &mut Write, workspace: Uuid, job: Uuid, why: &str) -> Result<(), Failure> {
    sqlx::query!(
        "UPDATE jobs SET work=NULL,reason=$3,ended_at=clock_timestamp()
        WHERE workspace_id=$1 AND id=$2 AND ended_at IS NULL",
        workspace,
        job,
        why
    )
    .execute(write.db())
    .await?;
    Ok(())
}
