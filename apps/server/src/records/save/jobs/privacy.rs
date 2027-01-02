//! An erase and a job part must not pass one another between reading a
//! proposed value and writing it. Both take this lock before any records.
use crate::platform::{Database, Failure, Write};
use crate::records::traces::Traces;
use std::collections::HashMap;
use uuid::Uuid;

pub(super) async fn hold(write: &mut Write, workspace: Uuid) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))::text",
        format!("{workspace}/job_erase")
    )
    .fetch_one(write.db())
    .await?;
    Ok(())
}

pub(in crate::records::save) async fn erasing(
    write: &mut Write,
    workspace: Uuid,
) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))::text",
        format!("{workspace}/job_erase")
    )
    .fetch_one(write.db())
    .await?;
    Ok(())
}

pub(in crate::records::save) async fn forget(
    write: &mut Write,
    workspace: Uuid,
    gone: &[Uuid],
    people: &HashMap<Uuid, Traces>,
) -> Result<(), Failure> {
    let active = sqlx::query!(
        "SELECT id,work FROM jobs WHERE workspace_id=$1 AND ended_at IS NULL",
        workspace
    )
    .fetch_all(write.db())
    .await?;
    let mut stop = Vec::new();
    for job in active {
        let Some(work) = job.work else { continue };
        let work: super::Work = serde_json::from_value(work).map_err(|_| Failure::Unavailable)?;
        let super::Work::Change { set, .. } = work else {
            continue;
        };
        if set.values().any(|value| mentions(value, people, gone)) {
            stop.push(job.id);
        }
    }
    // A digest may also identify a search term absent from the job itself.
    sqlx::query!(
        "UPDATE jobs SET request=NULL WHERE workspace_id=$1 AND request IS NOT NULL",
        workspace
    )
    .execute(write.db())
    .await?;
    sqlx::query!(
        "UPDATE jobs SET work=NULL,ended_at=clock_timestamp(),reason='erased'
        WHERE workspace_id=$1 AND id=ANY($2)",
        workspace,
        &stop
    )
    .execute(write.db())
    .await?;
    sqlx::query!(
        "UPDATE job_parts p SET skipped=(SELECT jsonb_agg(CASE WHEN (s->>'id')::uuid=ANY($2)
        THEN jsonb_build_object('id',s->'id','reason','erased') ELSE s END)
        FROM jsonb_array_elements(p.skipped) s)
        WHERE workspace_id=$1 AND skipped IS NOT NULL AND ids && $2",
        workspace,
        gone
    )
    .execute(write.db())
    .await?;
    Ok(())
}

fn mentions(value: &serde_json::Value, people: &HashMap<Uuid, Traces>, gone: &[Uuid]) -> bool {
    match value {
        serde_json::Value::Object(map) => map.values().any(|v| mentions(v, people, gone)),
        serde_json::Value::Array(list) => list.iter().any(|v| mentions(v, people, gone)),
        serde_json::Value::String(text) => {
            crate::platform::id(text).is_some_and(|id| gone.contains(&id))
                || people
                    .values()
                    .any(|who| !who.find(text, false).is_empty() || !who.earlier(text).is_empty())
        }
        _ => false,
    }
}

/// Keep progress and the run, but no individual results after thirty days.
pub(in crate::records::save) async fn expire(db: &Database) -> Result<(), Failure> {
    let mut write = Write::begin(db).await?;
    sqlx::query!(
        "DELETE FROM job_parts p USING jobs j WHERE p.workspace_id=j.workspace_id
        AND p.job_id=j.id AND j.ended_at<now()-interval '30 days'"
    )
    .execute(write.db())
    .await?;
    write.finish().await
}
