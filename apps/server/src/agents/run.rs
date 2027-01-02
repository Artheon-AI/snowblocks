//! An upload can be the first or the last act of a run. Both issuing it and
//! saving records decide here, after locking the revision of the workspace.
use crate::platform::Failure;
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) async fn current_run(
    db: &mut PgConnection,
    workspace: Uuid,
    account: Uuid,
    source: &str,
    agent: &str,
    intended: Option<Uuid>,
) -> Result<Uuid, Failure> {
    // An open pass keeps a run going. An upload which started in time can
    // finish later, but never in a run somebody took back or kept.
    Ok(sqlx::query_scalar!(
        r#"WITH previous AS (
                SELECT c.at,c.run,c.undoes FROM record_changes c
                WHERE c.workspace_id=$1 AND c.account_id=$2 AND c.source=$3
                    AND c.agent=$4 AND NOT c.only_arranged
                ORDER BY c.revision DESC LIMIT 1),
            pending AS (
                SELECT p.run,p.expires_at - interval '10 minutes' AS at
                FROM file_passes p JOIN agents g ON g.id=p.agent_id
                JOIN agent_clients a ON a.id=g.client_id
                WHERE p.workspace_id=$1 AND p.account_id=$2 AND $3='agent' AND a.name=$4
                    AND p.run IS NOT NULL AND p.expires_at>statement_timestamp()
                ORDER BY p.expires_at DESC LIMIT 1),
            candidate AS MATERIALIZED (
                SELECT coalesce($5::uuid,(SELECT run FROM (
                    SELECT run,at FROM previous WHERE undoes IS NULL
                        AND at>statement_timestamp()-interval '10 minutes'
                    UNION ALL SELECT run,at FROM pending
                ) choices ORDER BY at DESC LIMIT 1)) AS run),
            newest AS (SELECT run,kept FROM newest_runs WHERE workspace_id=$1 AND account_id=$2 FOR UPDATE),
            -- Before a newer run can replace the only kept flag, forget the
            -- reservation on every outstanding delivery of the kept run.
            detached AS (UPDATE file_passes p SET run=NULL FROM newest n
                WHERE n.kept AND p.workspace_id=$1 AND p.account_id=$2
                    AND p.run=n.run)
        SELECT coalesce((SELECT r.run FROM candidate r
            WHERE NOT EXISTS (SELECT FROM jobs j WHERE j.workspace_id=$1 AND j.run=r.run)
            AND NOT EXISTS (SELECT FROM record_changes c JOIN record_changes u
                ON u.workspace_id=$1 AND u.undoes=c.revision
                WHERE c.workspace_id=$1 AND c.run=r.run)
            AND NOT EXISTS (SELECT FROM newest n WHERE n.run=r.run AND n.kept)
            AND NOT EXISTS (SELECT FROM previous WHERE undoes IS NOT NULL AND run=r.run)
        ),gen_random_uuid()) AS "run!""#,
        workspace, account, source, agent, intended,
    )
    .fetch_one(db)
    .await?)
}
