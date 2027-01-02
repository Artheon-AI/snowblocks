//! What is known of a task that a deal made, beside the task: for which day it is, what the server
//! said of it, and what somebody did with it.
use std::collections::HashMap;

use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::{Change, Field};

pub(super) struct Memory {
    pub(super) deal_id: Uuid,
    pub(super) task_id: Option<Uuid>,
    pub(super) made_for: String,
    pub(super) longer: String,
    pub(super) due: Option<String>,
    pub(super) owner: Option<Uuid>,
    pub(super) title: Option<String>,
    pub(super) automatic: bool,
    pub(super) assigned: bool,
}

pub(super) async fn memory(
    db: &mut PgConnection,
    workspace: Uuid,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Memory>, Failure> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let rows = sqlx::query_as!(
        Memory,
        r#"SELECT m.deal_id AS "deal_id!",m.task_id AS "task_id?",day(m.made_for) AS "made_for!",
            day((m.made_for + interval '1 month')::date) AS "longer!",
            day(v.due) AS "due?",v.owner AS "owner?",v.title AS "title?",
            m.put_away OR coalesce(last.automatic,false) AS "automatic!",
            -- A handover can give a task back to its first owner. Matching
            -- the last automatic value alone would make it follow again.
            coalesce((SELECT NOT EXISTS (SELECT FROM made_task_values s WHERE s.workspace_id=$1
                    AND s.task_id=m.task_id AND s.revision=r.revision AND s.owner IS NOT NULL)
                FROM changed_records r
                JOIN record_changes c ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND r.what='edited'
                    AND r.fields @> '[{"field":"owner"}]' AND c.undoes IS NULL AND c.part_of IS NULL
                    AND (in_force($1,r.revision) OR EXISTS (
                        SELECT FROM record_changes u JOIN record_undo_kept k
                            ON k.workspace_id=$1 AND k.run=u.run AND k.record_id=r.record_id
                        WHERE u.workspace_id=$1 AND u.undoes=r.revision AND k.field='owner'
                            AND r.revision=ANY(k.changes) AND in_force($1,u.revision)))
                ORDER BY r.revision DESC LIMIT 1), false) AS "assigned!"
        FROM unnest($2::uuid[]) d(id)
        CROSS JOIN LATERAL (SELECT number FROM deal_stays s WHERE s.workspace_id=$1
            AND s.deal_id=d.id AND s.counts ORDER BY number DESC LIMIT 1) s
        CROSS JOIN LATERAL (SELECT * FROM made_tasks m WHERE m.workspace_id=$1
            AND m.deal_id=d.id AND m.stay=s.number
            -- Undoing the first pass does not undo the stay. A spared
            -- task still belongs to it and a deleted one stays deleted.
            AND (in_force($1,m.revision) OR EXISTS (SELECT FROM record_changes first
                WHERE first.workspace_id=$1 AND first.revision=m.revision AND first.source='server'))
            AND NOT EXISTS (SELECT FROM changed_records r JOIN record_changes c
                ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND (r.what='deleted'
                    OR r.fields @> '[{"field":"due"}]')
                    AND m.revision=ANY(c.part_of) AND in_force($1,c.revision))
            ORDER BY m.revision DESC LIMIT 1) m
        LEFT JOIN LATERAL (SELECT
            (array_agg(v.owner ORDER BY v.revision DESC)
                FILTER (WHERE v.owner IS NOT NULL AND part.owner IS NOT TRUE
                    AND (counts.it OR stayed.it)))[1] AS owner,
            (array_agg(v.title ORDER BY v.revision DESC)
                FILTER (WHERE v.title IS NOT NULL AND part.title IS NOT TRUE AND counts.it))[1] AS title,
            (array_agg(v.due ORDER BY v.revision DESC)
                FILTER (WHERE v.due IS NOT NULL AND part.due IS NOT TRUE AND counts.it))[1] AS due
            FROM made_task_values v
            LEFT JOIN LATERAL (SELECT bool_or(r.fields @> '[{"field":"owner"}]') AS owner,
                bool_or(r.fields @> '[{"field":"title"}]') AS title,
                bool_or(r.fields @> '[{"field":"due"}]') AS due
                FROM changed_records r JOIN record_changes c
                    ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=v.task_id AND r.what='edited'
                    AND v.revision=ANY(c.part_of) AND in_force($1,c.revision)) part ON true
            CROSS JOIN LATERAL (SELECT v.revision=m.revision OR in_force($1,v.revision) AS it) counts
            -- An undo could not give it back to somebody who can have no task by now. So this one
            -- still has it, and nobody chose them by hand.
            CROSS JOIN LATERAL (SELECT EXISTS (SELECT FROM record_changes u JOIN record_undo_kept k
                ON k.workspace_id=$1 AND k.run=u.run AND k.record_id=v.task_id
                WHERE u.workspace_id=$1 AND u.undoes=v.revision AND k.field='owner'
                    AND k.because IN ('missing','only_reads') AND v.revision=ANY(k.changes)
                    AND in_force($1,u.revision)) AS it) stayed
            WHERE v.workspace_id=$1 AND v.task_id=m.task_id AND (counts.it OR stayed.it)) v ON true
        LEFT JOIN LATERAL (SELECT r.effect IS NOT NULL AS automatic FROM changed_records r
            JOIN record_changes c ON c.workspace_id=$1 AND c.revision=r.revision
            WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND r.what='deleted'
                AND c.undoes IS NULL AND in_force($1,r.revision)
            ORDER BY r.revision DESC LIMIT 1) last ON true"#,
        workspace,
        ids
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|one| (one.deal_id, one)).collect())
}

/// Stays have their final numbers now, including a loss added with the deal itself.
pub(in crate::native_blocks::crm) async fn remember(
    db: &mut PgConnection,
    workspace: Uuid,
    change: &Change<'_>,
) -> Result<(), Failure> {
    let rows: Vec<_> = change
        .caused
        .iter()
        .map(|(task, by)| {
            let supplied = |field| {
                let named = by.fields.iter().any(|one| one == field);
                named.then(|| task.fields.get(&Field::once(field)))
            };
            json!({"task":task.id,"deal":by.source,"purpose":by.purpose,"made_for":by.stands_for,
                "due":supplied("due"),"owner":supplied("owner"),"title":supplied("title")})
        })
        .collect();
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "WITH made AS MATERIALIZED (SELECT * FROM jsonb_to_recordset($3) AS m (task uuid,deal uuid,
            purpose text,made_for date,due date,owner uuid,title text)),
        kept AS (INSERT INTO made_tasks (workspace_id,deal_id,stay,revision,purpose,made_for,task_id)
            SELECT $1,m.deal,s.number,$2,m.purpose,m.made_for,m.task FROM made m
            CROSS JOIN LATERAL (SELECT number FROM deal_stays s WHERE s.workspace_id=$1
                AND s.deal_id=m.deal AND s.counts ORDER BY number DESC LIMIT 1) s
            WHERE m.made_for IS NOT NULL)
        INSERT INTO made_task_values (workspace_id,task_id,revision,due,owner,title,deal_id)
        SELECT $1,m.task,$2,m.due,m.owner,m.title,m.deal FROM made m
        WHERE num_nonnulls(m.due,m.owner,m.title) > 0",
        workspace,
        change.revision,
        Value::Array(rows)
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Tells before the tasks are erased, and their history with them, which of these the rule itself
/// had put away.
pub(in crate::native_blocks::crm) async fn part(
    db: &mut PgConnection,
    workspace: Uuid,
    tasks: &[Uuid],
) -> Result<(), Failure> {
    sqlx::query!(
        "UPDATE made_tasks m SET put_away=true WHERE m.workspace_id=$1 AND m.task_id=ANY($2)
            AND coalesce((SELECT r.effect IS NOT NULL FROM changed_records r
                JOIN record_changes c ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND r.what='deleted'
                    AND c.undoes IS NULL AND in_force($1,r.revision)
                ORDER BY r.revision DESC LIMIT 1), false)",
        workspace,
        tasks
    )
    .execute(db)
    .await?;
    Ok(())
}
