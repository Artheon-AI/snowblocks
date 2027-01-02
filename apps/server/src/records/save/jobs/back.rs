//! Freeze the saves of the job under the same lock as its worker. Each
//! part points back to one revision, in reverse order. Values never leave
//! the history, where an erase can still remove them.
use super::super::{Reason, Stays, Undoes, undo as history};
use super::{
    By, Database, Failure, Kinds, Part, ResultOfPart, Role, Skipped, Uuid, Work, WorkspaceContext,
    Write, advance, id, json, options, privacy,
};

pub(in crate::records::save) async fn undo(
    db: &Database,
    kinds: Kinds,
    (context, token, agent): (&WorkspaceContext, &str, Option<&str>),
    target: Uuid,
    run: Uuid,
) -> Result<Option<(Uuid, Uuid)>, Failure> {
    let workspace = id(&context.workspace_id).ok_or(Failure::Forbidden)?;
    let Some(rights) = sqlx::query!(
        r#"SELECT changes_options,needs_admin OR EXISTS(SELECT FROM record_changes
            WHERE workspace_id=$1 AND run=$2 AND admin_options(options)) AS "manages!"
        FROM jobs WHERE workspace_id=$1 AND run=$2"#,
        workspace,
        target
    )
    .fetch_optional(db.pool()?)
    .await?
    else {
        return Ok(None);
    };
    let admin = rights.manages;
    let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
    let operation = run.to_string();
    let actor = By::Person {
        workspace: context,
        token,
        agent,
        may: if admin { Role::manages } else { Role::edits },
    }
    .enter(&mut write, &operation)
    .await
    .map_err(|error| match error {
        Failure::Forbidden if admin => Failure::OptionsForAdmins,
        other => other,
    })?;
    let member = id(&context.membership_id).ok_or(Failure::Forbidden)?;
    if admin || rights.changes_options {
        options::alone(&mut write, workspace).await?;
    } else {
        options::hold(&mut write, workspace, &options::Sets::Any).await?;
    }
    privacy::hold(&mut write, workspace).await?;
    let original = sqlx::query!(
        "SELECT id,kind FROM jobs WHERE workspace_id=$1 AND run=$2 FOR NO KEY UPDATE",
        workspace,
        target
    )
    .fetch_one(write.db())
    .await?;
    if let Some(old) = sqlx::query!(
        "SELECT id,membership_id,undoes,run FROM jobs
            WHERE workspace_id=$1 AND (operation_id=$2 OR run=$3)",
        workspace,
        operation,
        run
    )
    .fetch_optional(write.db())
    .await?
    {
        if old.membership_id != member || old.undoes != Some(target) || old.run != Some(run) {
            return Err(Failure::OperationReused);
        }
        return Ok(Some((old.id, run)));
    }
    unused(&mut write, workspace, run).await?;
    // Two requests can overlap even when the first is small enough to
    // finish before it releases the lock. A redo makes the target live again.
    if let Some(other) = sqlx::query!(
        r#"SELECT id,run AS "run!" FROM jobs WHERE workspace_id=$1 AND undoes=$2
            AND (ended_at IS NULL OR (reason IS NULL AND NOT EXISTS (
                SELECT FROM record_changes WHERE workspace_id=$1 AND run=$2 AND in_force($1,revision))))
            ORDER BY started_at DESC LIMIT 1"#,
        workspace,
        target
    ).fetch_optional(write.db()).await? {
        return Ok(Some((other.id,other.run)));
    }
    super::end(&mut write, workspace, original.id, "stopped").await?;
    let job = settle(
        &mut write,
        &actor,
        member,
        &original.kind,
        admin,
        target,
        run,
    )
    .await?;
    if job.total > 0 && job.total <= 500 {
        while advance(
            &mut write,
            kinds,
            &actor,
            job.id,
            Some(run),
            &original.kind,
            Work::Undo,
        )
        .await?
        {}
    }
    write.finish().await?;
    Ok(Some((job.id, run)))
}

struct Settled {
    id: Uuid,
    total: i64,
}

async fn settle(
    write: &mut Write,
    actor: &super::Actor,
    member: Uuid,
    kind: &str,
    admin: bool,
    target: Uuid,
    run: Uuid,
) -> Result<Settled, Failure> {
    let workspace = actor.workspace;
    let operation = run.to_string();
    let job = sqlx::query_scalar!(
        "INSERT INTO jobs(workspace_id,operation_id,account_id,membership_id,source,agent,work,kind,needs,run,undoes,needs_admin,fields,changes_options)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,'{}',$9,$10,$11,fields,changes_options FROM jobs
            WHERE workspace_id=$1 AND run=$10 RETURNING id",
        workspace, operation, actor.account, member, actor.source, actor.agent,
        json!(Work::Undo), kind, run, target, admin
    ).fetch_one(write.db()).await?;
    // The total is about the selected records. A task or company that
    // followed one of them goes back with it, without inflating the count.
    let total = sqlx::query_scalar!(
        r#"WITH parts AS (
            INSERT INTO job_parts(workspace_id,job_id,part,ids,versions)
            SELECT $1,$2,-c.revision,coalesce(array_agg(r.record_id ORDER BY r.place) FILTER (WHERE r.kind=$4),'{}'),
                coalesce(array_agg(r.version ORDER BY r.place) FILTER (WHERE r.kind=$4),'{}')
            FROM record_changes c LEFT JOIN changed_records r ON r.workspace_id=$1 AND r.revision=c.revision
            WHERE c.workspace_id=$1 AND c.run=$3 AND in_force($1,c.revision)
            GROUP BY c.revision RETURNING cardinality(ids) AS n)
        UPDATE jobs SET total=coalesce((SELECT sum(n) FROM parts),0) WHERE workspace_id=$1 AND id=$2 RETURNING total AS "total!""#,
        workspace, job, target, kind
    ).fetch_one(write.db()).await?;
    if total == 0 {
        sqlx::query!(
            "UPDATE jobs SET work=NULL,ended_at=clock_timestamp() WHERE workspace_id=$1 AND id=$2",
            workspace,
            job
        )
        .execute(write.db())
        .await?;
    }
    Ok(Settled { id: job, total })
}

pub(super) async fn save(
    write: &mut Write,
    part: &Part<'_>,
    revision: i64,
) -> Result<ResultOfPart, Failure> {
    let run = part.run.ok_or(Failure::Unavailable)?;
    let undoes = Undoes { revision, run };
    let operation = format!("{run}-{revision}");
    let result = history::save(write, part.kinds, part.actor, &undoes, &operation)
        .await?
        .ok_or(Failure::Unavailable)?;
    let mut saved = ResultOfPart::default();
    for &id in part.ids {
        if result.changed.contains(&id) {
            saved.changed.push(id);
        } else {
            let reason = match result.stayed.get(&id) {
                Some(Stays::Changed) | None => Reason::Changed,
                Some(Stays::Taken) => Reason::Taken,
                Some(Stays::Trashed) => Reason::Trashed,
                Some(Stays::Missing) => Reason::Missing,
                Some(Stays::OnlyReads) => Reason::OnlyReads,
                Some(Stays::Erased) => Reason::Erased,
                _ => Reason::Invalid,
            };
            saved.skipped.push(Skipped { id, reason });
        }
    }
    Ok(saved)
}

async fn unused(write: &mut Write, workspace: Uuid, run: Uuid) -> Result<(), Failure> {
    if sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT FROM record_changes WHERE workspace_id=$1 AND run=$2) AS "used!""#,
        workspace,
        run
    )
    .fetch_one(write.db())
    .await?
    {
        return Err(Failure::OperationReused);
    }
    Ok(())
}
