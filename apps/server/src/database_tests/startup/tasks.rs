//! A workspace from before tasks, including one whose settings were never changed.
use super::{Business, MIGRATOR, Migrator, ask, empty, operator, run};
use crate::native_blocks::crm;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn old_deals_get_their_tasks_once_and_a_failed_workspace_waits_for_another_round() {
    let old = MIGRATOR
        .iter()
        .filter(|file| file.version < 26)
        .cloned()
        .collect();
    let (mut place, pool) = empty(Box::leak(Box::new(Migrator::with_migrations(old)))).await;
    let db = operator(&place).await.unwrap();
    let a = Business::start(&db).await;
    let b = Business::start(&db).await;
    drop(db);
    // Both have another day than UTC, and neither gets a new one while this runs.
    run(&pool,format!("INSERT INTO crm_settings(workspace_id,creates_companies) VALUES ('{}',false);
        UPDATE workspaces SET time_zone=CASE WHEN extract(hour FROM now() AT TIME ZONE 'UTC')<10
            THEN 'Pacific/Pago_Pago' ELSE 'Pacific/Kiritimati' END;
        DELETE FROM memberships WHERE account_id='{}';
        INSERT INTO memberships(workspace_id,account_id,role) VALUES ('{}','{}','viewer'); -- They only read there.
        INSERT INTO deals(workspace_id,id,version,name,stage,owner,added_by,search,closed,
            try_again_on,monthly,months,currency,trashed_at,paused_until,lost_in,lost_because)
        SELECT w.id,gen_random_uuid(),1,n,s.id,CASE WHEN n='Away' THEN '{}' ELSE w.created_by END,
            w.created_by,fold(n),CASE WHEN s.means IS NOT NULL THEN today -
                CASE n WHEN 'Ended' THEN 500 WHEN 'Soon' THEN 20 ELSE 1 END END,
            CASE n WHEN 'Ahead' THEN today+1 WHEN 'Today' THEN today WHEN 'Past' THEN today-1 END,
            10,1,'EUR',CASE WHEN n='Trash' THEN now() END, CASE WHEN n='Pause' THEN today+5 END,
            CASE WHEN s.means='lost' THEN op.id END, CASE WHEN s.means='lost' THEN why.id END
        FROM workspaces w JOIN LATERAL (SELECT (now() AT TIME ZONE w.time_zone)::date AS today) d ON true
        JOIN unnest(ARRAY['Away','Ahead','Today','Past','Ended','Soon','Trash','Pause']) n ON true
        JOIN record_options s ON s.workspace_id=w.id AND s.list='stage' AND s.name=
            CASE WHEN n IN ('Ahead','Today','Past') THEN 'Lost' WHEN n='Pause' THEN 'Meeting' ELSE 'Won' END
        JOIN record_options op ON op.workspace_id=w.id AND op.list='stage' AND op.name='Meeting'
        JOIN record_options why ON why.workspace_id=w.id AND why.list='lost_because' AND why.name='Price';
        INSERT INTO deal_stays(workspace_id,deal_id,stage,number) SELECT workspace_id,id,stage,1 FROM deals",
        a.workspace,a.admin.account,b.workspace,a.admin.account,a.admin.account)).await;
    place.migrations = &MIGRATOR;
    let db = operator(&place).await.unwrap();
    let new = Business::start(&db).await;
    run(
        &pool,
        format!(
            "INSERT INTO crm_settings(workspace_id) VALUES ('{}')",
            new.workspace
        ),
    )
    .await;
    let other = operator(&place).await.unwrap();
    run(
        &pool,
        format!(
            "ALTER TABLE tasks ADD CONSTRAINT unavailable CHECK(workspace_id <> '{}')",
            a.workspace
        ),
    )
    .await;
    tokio::join!(crm::make_missing(&db), crm::make_missing(&other));
    assert_eq!(ask(&pool, "SELECT count(*)::text FROM tasks").await, "3");
    assert_eq!(
        ask(
            &pool,
            "SELECT workspace_id::text FROM crm_settings WHERE made_tasks_at IS NULL"
        )
        .await,
        a.workspace.to_string()
    );
    run(&pool, "ALTER TABLE tasks DROP CONSTRAINT unavailable").await;
    tokio::join!(crm::make_missing(&db), crm::make_missing(&other));
    crm::make_missing(&db).await;
    assert_eq!(ask(&pool, "SELECT count(*)::text FROM tasks").await, "6");
    assert_eq!(
        ask(&pool, "SELECT count(*)::text FROM made_tasks").await,
        "6"
    );
    assert_eq!(
        ask(
            &pool,
            "SELECT count(*)::text FROM crm_settings WHERE made_tasks_at IS NOT NULL"
        )
        .await,
        "3"
    );
    for workspace in [a.workspace, b.workspace] {
        let titles = ask(&pool,format!("SELECT string_agg(t.title, ', ' ORDER BY t.title) FROM tasks t
            JOIN entry_about e ON e.workspace_id=t.workspace_id AND e.task_id=t.id AND e.open AND e.due=t.due
            JOIN workspaces w ON w.id=t.workspace_id
            JOIN changed_records r ON r.workspace_id=w.id AND r.record_id=t.id
            JOIN record_changes c ON c.workspace_id=w.id AND c.revision=r.revision
            WHERE w.id='{workspace}' AND t.by_server AND t.added_by IS NULL AND t.added_with IS NULL
            AND c.account_id IS NULL AND c.source='server' AND c.agent IS NULL
            AND (t.owner IS NULL)=(t.title='Renew: Away')
            AND t.due=(now() AT TIME ZONE w.time_zone)::date+CASE WHEN t.title LIKE 'Try%' THEN 1 ELSE 0 END")).await;
        assert_eq!(titles, "Renew: Away, Renew: Soon, Try Ahead again");
    }
    assert_eq!(
        ask(
            &pool,
            format!(
                "SELECT count(*)::text FROM tasks WHERE workspace_id='{}'",
                new.workspace
            )
        )
        .await,
        "0"
    );
}
