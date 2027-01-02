//! A server that goes away takes its unfinished part with it.
use super::{Person, records::Office, undo::undo};
use crate::{native_blocks::crm::KINDS, platform::Write, records::job_part};
use serde_json::{Value, json};
use uuid::Uuid;

async fn contacts(office: &Office) -> Vec<Value> {
    let mut ids = Vec::new();
    for count in [200, 200, 101] {
        let saved = office
            .save(
                &office.business.owner,
                json!(vec![
                    json!({"kind":"contact","add":{"first_name":"Ada","location":"Oslo"}});
                    count
                ]),
            )
            .await;
        ids.extend(
            saved["records"]
                .as_array()
                .unwrap()
                .iter()
                .map(|one| one["id"].clone()),
        );
    }
    ids
}

async fn start(office: &Office, who: &Person, ids: &[Value]) -> Value {
    office.ok(who,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":ids,"set":{"owner":office.business.admin.account}})).await
}

async fn show(office: &Office, id: &Value) -> Value {
    office
        .ok(&office.business.admin, "jobs/show", json!({"id":id}))
        .await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_large_change_over_a_restart() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let started = start(&office, owner, &ids).await;
    assert_eq!(started["total"], 501);
    let id = &started["id"];
    let workspace = office.business.workspace;
    let part = || job_part(&office.db, KINDS, workspace);
    assert!(part().await.unwrap());
    assert_eq!(show(&office, id).await["done"], 250);

    // Block the second part between writing its records and writing its history.
    // Drop the worker future just as shutdown does. No timer decides when to stop.
    let mut block = Write::begin(&office.db).await.unwrap();
    let pid=sqlx::query_scalar!("SELECT pg_backend_pid() AS \"pid!\" FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",workspace)
        .fetch_one(block.db()).await.unwrap();
    let waiting = async {
        loop {
            let there=sqlx::query_scalar!("SELECT EXISTS (SELECT FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS \"waiting!\"",pid)
                .fetch_one(office.db.pool().unwrap()).await.unwrap();
            if there {
                break;
            }
        }
    };
    tokio::select! {
        result=part()=>panic!("the server finished before the interruption: {result:?}"),
        ()=waiting=>{}
    }
    drop(block);
    assert_eq!(show(&office, id).await["done"], 250);
    while part().await.unwrap() {}
    let job = show(&office, id).await;
    assert_eq!(job["state"], "done");
    assert_eq!(job["changed"], 501);
    assert_eq!(job["skipped"], 0);
    for chunk in ids.chunks(50) {
        let read = office.ok(owner, "records/read", json!({"ids":chunk})).await;
        let records = read["records"].as_array().unwrap();
        assert_eq!(records.len(), chunk.len());
        assert!(
            records
                .iter()
                .all(|r| r["version"] == 2 && r["owner"] == json!(office.business.admin.account)),
            "{}",
            records[0]
        );
    }
    undo(&office, owner, &job["run"]).await;
    let list=office.ok(owner,"records/list",json!({"kind":"contact","where":[{"field":"owner","is":"is","value":office.business.admin.account}]})).await;
    assert_eq!(list["count"], 0);
}
