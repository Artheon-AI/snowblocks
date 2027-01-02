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
        r#"SELECT handed_from,changes_options,needs_admin OR EXISTS(SELECT FROM record_changes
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
    let handover = rights.handed_from.is_some();
    let mut write = turn(db, workspace, handover).await?;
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
        Failure::Forbidden if admin && !handover => Failure::OptionsForAdmins,
        other => other,
    })?;
    let member = id(&context.membership_id).ok_or(Failure::Forbidden)?;
    if admin && !handover || rights.changes_options {
        options::alone(&mut write, workspace).await?;
    } else {
        options::hold(&mut write, workspace, &options::Sets::Any).await?;
    }
    privacy::hold(&mut write, workspace).await?;
    let original = sqlx::query!(
        "SELECT id,kind FROM jobs j WHERE workspace_id=$1 AND run=$2 AND can_read_job(j,$3) FOR NO KEY UPDATE",
        workspace,
        target,actor.account
    )
    .fetch_optional(write.db())
    .await?.ok_or(Failure::Forbidden)?;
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
        (kinds, &original.kind),
        admin,
        target,
        run,
    )
    .await?;
    if job.pending && job.total <= 500 {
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

// Giving records back also needs a stable team for the whole save.
async fn turn(db: &Database, workspace: Uuid, handover: bool) -> Result<Write, Failure> {
    if handover {
        Write::holding(db, workspace)
            .await?
            .ok_or(Failure::Forbidden)
    } else {
        Write::in_line(db, &format!("records/{workspace}")).await
    }
}

struct Settled {
    id: Uuid,
    total: i64,
    pending: bool,
}

async fn settle(
    write: &mut Write,
    actor: &super::Actor,
    member: Uuid,
    (kinds, kind): (Kinds, &str),
    admin: bool,
    target: Uuid,
    run: Uuid,
) -> Result<Settled, Failure> {
    let workspace = actor.workspace;
    let operation = run.to_string();
    let job = sqlx::query_scalar!(
        "INSERT INTO jobs(workspace_id,operation_id,account_id,membership_id,source,agent,work,kind,needs,run,undoes,needs_admin,fields,changes_options,kinds,option_ids,handed_from,handed_to,giving_back)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,'{}',$9,$10,$11,fields,changes_options,kinds,option_ids,handed_from,handed_to,NOT giving_back FROM jobs
            WHERE workspace_id=$1 AND run=$10 RETURNING id",
        workspace, operation, actor.account, member, actor.source, actor.agent,
        json!(Work::Undo), kind, run, target, admin
    ).fetch_one(write.db()).await?;
    // The total is about the selected records. A task or company that
    // followed one of them goes back with it, without inflating the count.
    let progress = sqlx::query!(
        r#"WITH RECURSIVE origin AS (
            SELECT c.revision,c.revision AS first,CASE WHEN j.handed_from IS NOT NULL THEN c.undoes END AS previous
            FROM record_changes c JOIN jobs j ON j.workspace_id=$1 AND j.id=$2
            WHERE c.workspace_id=$1 AND c.run=$3 AND in_force($1,c.revision)
            UNION ALL
            SELECT o.revision,c.revision,c.undoes FROM origin o
                JOIN record_changes c ON c.workspace_id=$1 AND c.revision=o.previous
        ), parts AS (
            INSERT INTO job_parts(workspace_id,job_id,part,ids,versions)
            SELECT $1,$2,-o.revision,coalesce(array_agg(r.record_id ORDER BY r.place) FILTER (WHERE r.record_id IS NOT NULL),'{}'),
                coalesce(array_agg(r.version ORDER BY r.place) FILTER (WHERE r.record_id IS NOT NULL),'{}')
            FROM origin o JOIN jobs j ON j.workspace_id=$1 AND j.id=$2
            LEFT JOIN changed_records r ON r.workspace_id=$1 AND r.revision=o.revision
                AND (r.kind=$4 OR r.kind=ANY(j.kinds))
                -- A record can follow its source even when it belonged to
                -- somebody else. Count only those named in the original save.
                AND (j.handed_from IS NULL OR CASE WHEN o.first=o.revision THEN r.effect IS NULL OR r.effect ? 'fields'
                    ELSE EXISTS (SELECT FROM changed_records named
                    WHERE named.workspace_id=$1 AND named.revision=o.first AND named.record_id=r.record_id
                    AND (named.effect IS NULL OR named.effect ? 'fields')) END)
            WHERE o.previous IS NULL GROUP BY o.revision RETURNING cardinality(ids) AS n)
        SELECT coalesce(sum(n),0)::bigint AS "total!", count(*)>0 AS "pending!" FROM parts"#,
        workspace, job, target, kind
    ).fetch_one(write.db()).await?;
    let more = super::removal::undo_inputs(write, kinds, workspace, job, target).await?;
    let total = progress.total + more;
    sqlx::query!(
        "UPDATE jobs SET total=$3 WHERE workspace_id=$1 AND id=$2",
        workspace,
        job,
        total
    )
    .execute(write.db())
    .await?;
    if !progress.pending {
        sqlx::query!(
            "UPDATE jobs SET work=NULL,ended_at=clock_timestamp() WHERE workspace_id=$1 AND id=$2",
            workspace,
            job
        )
        .execute(write.db())
        .await?;
    }
    Ok(Settled {
        id: job,
        total,
        pending: progress.pending && more == 0,
    })
}

pub(super) async fn save(
    write: &mut Write,
    part: &Part<'_>,
    revision: i64,
    removal: bool,
) -> Result<ResultOfPart, Failure> {
    let run = part.run.ok_or(Failure::Unavailable)?;
    let undoes = Undoes { revision, run };
    let operation = format!("{run}-{revision}");
    let result = history::save(write, part.kinds, part.actor, &undoes, &operation, removal)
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
