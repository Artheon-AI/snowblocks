//! Which job is waiting, how far it got and who can stop it.
use super::{By, Database, Failure, Role, WorkspaceContext, Write, end, id};
use crate::records::{answer::Reading, news::Handover, save::undo::NotReturned};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ShowJob {
    workspace: WorkspaceContext,
    id: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Job {
    #[schema(value_type=String)]
    pub(super) id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(required = false)]
    handover: Option<Handover>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required = false)]
    not_returned: Vec<NotReturned>,
    #[schema(value_type=Option<String>)]
    pub(in crate::records::save) run: Option<Uuid>,
    #[schema(value_type=String)]
    account_id: Uuid,
    kind: String,
    /// All kinds involved in a handover or a shared option.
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
    pub(in crate::records::save) total: i64,
    done: i64,
    changed: i64,
    skipped: i64,
    #[schema(value_type=Option<String>)]
    pub(super) mark: Option<Uuid>,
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
pub(super) struct Skipped {
    #[schema(value_type=String)]
    pub(super) id: Uuid,
    pub(super) reason: super::super::Reason,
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
        WHERE j.workspace_id=$1 AND j.id=$2 AND can_read_job(j,m.account_id) FOR NO KEY UPDATE OF j"#,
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
    let result = status(&mut write, workspace, Some(job), actor.account).await?;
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
    status(
        &mut reading.write,
        reading.workspace,
        wanted,
        reading.account,
    )
    .await
}

pub(in crate::records::save) async fn status(
    write: &mut Write,
    workspace: Uuid,
    wanted: Option<Uuid>,
    reader: Option<Uuid>,
) -> Result<Job, Failure> {
    let row = sqlx::query!(
        r#"SELECT id, account_id, run, mark, kind, fields, kinds, option_ids, reason, total, done, changed, skipped,undoes,
          handover_of(j) AS "handover?: Json<Handover>",
          ended_at IS NOT NULL AS "ended!" FROM jobs j
      WHERE workspace_id=$1 AND can_read_job(j,$3) AND (id=$2 OR ($2::uuid IS NULL AND run IS NOT NULL))
      ORDER BY CASE WHEN ended_at IS NULL THEN started_at END ASC NULLS LAST, started_at DESC,id LIMIT 1"#,
        workspace,
        wanted,reader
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
    let reasons = skipped_records(write, workspace, row.id, row.skipped).await?;
    let handover = row.handover.map(|Json(h)| h);
    let mut not_returned = Vec::new();
    if let Some(h) = &handover
        && row.undoes.is_some()
        && row.skipped > 0
    {
        let count = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM record_undo_kept
            WHERE workspace_id=$1 AND run=$2 AND because='missing' AND want=to_jsonb($3::uuid)"#,
            workspace,
            row.run,
            h.to.account_id
        )
        .fetch_one(write.db())
        .await?;
        if count > 0 {
            not_returned.push(NotReturned {
                person: h.to.clone(),
                count,
            });
        }
    }
    Ok(Job {
        handover,
        not_returned,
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

async fn skipped_records(
    write: &mut Write,
    workspace: Uuid,
    job: Uuid,
    skipped: i64,
) -> Result<Vec<Skipped>, Failure> {
    let mut reasons = Vec::new();
    if skipped > 0 {
        let parts = sqlx::query_scalar!(
            "SELECT skipped FROM job_parts WHERE workspace_id=$1 AND job_id=$2
                AND skipped IS NOT NULL ORDER BY part",
            workspace,
            job
        )
        .fetch_all(write.db())
        .await?;
        for part in parts.into_iter().flatten() {
            reasons.extend(
                serde_json::from_value::<Vec<Skipped>>(part).map_err(|_| Failure::Unavailable)?,
            );
        }
    }
    Ok(reasons)
}
