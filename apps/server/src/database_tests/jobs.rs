//! A server that goes away takes its unfinished part with it.
mod back;
mod cells;
mod handover;
mod queue;
mod removal;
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

async fn interrupt(office: &Office) {
    let workspace = office.business.workspace;
    let part = || job_part(&office.db, KINDS, workspace);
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
    // Dropping the worker schedules a rollback. A replacement using SKIP LOCKED
    // can still see that lock until PostgreSQL has finished the rollback.
    sqlx::query!(
        "SELECT id FROM jobs WHERE workspace_id=$1 AND ended_at IS NULL FOR UPDATE",
        workspace
    )
    .fetch_all(office.db.pool().unwrap())
    .await
    .unwrap();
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

    interrupt(&office).await;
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
    let undo = undo(&office, owner, &job["run"]).await;
    let id = &undo["job"]["id"];
    assert_eq!(show(&office, id).await["done"], 0);
    assert!(part().await.unwrap());
    assert_eq!(show(&office, id).await["done"], 1);
    interrupt(&office).await;
    assert_eq!(show(&office, id).await["done"], 1);
    while part().await.unwrap() {}
    assert_eq!(show(&office, id).await["changed"], 501);
    let history = office
        .ok(owner, "records/history", json!({"id":undo["undo"]}))
        .await;
    assert_eq!(history["entries"].as_array().unwrap().len(), 3);
    let list=office.ok(owner,"records/list",json!({"kind":"contact","where":[{"field":"owner","is":"is","value":office.business.admin.account}]})).await;
    assert_eq!(list["count"], 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_set_is_settled() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let ids = contacts(&office).await;
    let operation = json!({"operation_id":Uuid::new_v4(),"kind":"contact",
        "where":[{"field":"location","is":"contains","value":"Oslo"}],"search":"Ada",
        "set":{"location":"Rome"},"count":501});
    office
        .add(owner, json!({"first_name":"Ben","location":"Oslo"}))
        .await;
    let first = office.ok(owner, "records/change", operation.clone()).await;
    assert_eq!(first["total"], 501);
    let late = office
        .add(admin, json!({"first_name":"Ada","location":"Oslo"}))
        .await;
    let edit = |n: usize, field: &str, saw: &str, want: &str| json!({"kind":"contact","id":ids[n],"edit":[{"field":field,"saw":saw,"want":want}]});
    office
        .save(
            admin,
            json!([edit(0,"location","Oslo","Lima"),edit(1,"first_name","Ada","Bea"),
        edit(2,"location","Oslo","Rome"),{"kind":"contact","id":ids[3],"trash":true},
        edit(4,"location","Oslo","Bern")]),
        )
        .await;
    office
        .save(admin, json!([edit(4, "location", "Bern", "Oslo")]))
        .await;
    while job_part(&office.db, KINDS, office.business.workspace)
        .await
        .unwrap()
    {}
    let job = show(&office, &first["id"]).await;
    assert_eq!(job["changed"], 497, "{job}");
    assert_eq!(job["skipped"], 3);
    let reasons = &job["reasons"];
    for (n, reason) in [(0, "changed"), (3, "trashed"), (4, "changed")] {
        assert!(
            reasons
                .as_array()
                .unwrap()
                .iter()
                .any(|r| r["id"] == ids[n] && r["reason"] == reason),
            "{job}"
        );
    }
    assert_eq!(office.read(owner, &late).await["location"], "Oslo");
    let bea = office.read(owner, ids[1].as_str().unwrap()).await;
    assert_eq!(bea["first_name"], "Bea");
    assert_eq!(bea["location"], "Rome");
    assert_eq!(office.ok(owner, "records/change", operation).await, job);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_large_change_whose_starter_may_no_longer_edit() {
    let office = Office::open().await;
    let ids = contacts(&office).await;
    let who = super::actions::joins(&office.db, &office.business, "editor").await;
    let job = start(&office, &who, &ids).await;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    assert!(part().await.unwrap());
    office.becomes(&who, "editor", "viewer").await;
    assert!(!part().await.unwrap());
    let after = show(&office, &job["id"]).await;
    assert_eq!(after["reason"], "cannot_edit");
    assert_eq!(after["changed"], 250);
    assert_eq!(
        office
            .post(
                &who,
                "records/change",
                json!({"kind":"contact","operation_id":Uuid::new_v4(),"ids":ids,"trash":true})
            )
            .await
            .0,
        403
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_count_and_membership_are_checked_before_a_change() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    super::undo::at_a_terminal(&office, owner).await;
    let id = office.add(owner, json!({"first_name":"Ada"})).await;
    let mut ask = json!({"operation_id":Uuid::new_v4(),"agent":"Helper","kind":"contact","ids":[id],"set":{"location":"Rome"}});
    for count in [Value::Null, json!(2)] {
        ask["count"] = count;
        let (code, refusal) = office.post(owner, "records/change", ask.clone()).await;
        assert_eq!(code, 409, "{refusal}");
        assert_eq!(refusal["error"], "count_changed");
        assert_eq!(office.read(owner, &id).await["version"], 1);
    }
    ask["count"] = json!(1);
    let job = office.ok(owner, "records/change", ask).await;
    assert_eq!(job["state"], "done");
    assert_eq!(job["changed"], 1);
    assert!(job["mark"].is_string());
    let other = Office::at(office.db.clone()).await;
    let there = |id: Value| office.post(&other.business.owner, "jobs/show", json!({"id":id}));
    assert_eq!(
        there(job["id"].clone()).await,
        there(json!(Uuid::new_v4())).await
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erasing_reaches_a_running_job_and_its_reasons() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let person = office
        .add(owner, json!({"first_name":"Ira","last_name":"Lind"}))
        .await;
    let change=office.ok(owner,"records/change",json!({"kind":"contact","operation_id":Uuid::new_v4(),"ids":ids,"set":{"location":"Near Ira Lind"}})).await;
    let second = start(&office, owner, &ids).await;
    let gone = ids.iter().min_by_key(|v| v.as_str()).unwrap();
    office.save(owner,json!([{"kind":"contact","id":person,"trash":true},{"kind":"contact","id":gone,"trash":true}])).await;
    let erase = |id: &Value| {
        office.ok(
            owner,
            "records/erase",
            json!({"ids":[id],"operation_id":Uuid::new_v4()}),
        )
    };
    erase(&json!(person)).await;
    assert_eq!(show(&office, &change["id"]).await["reason"], "erased");
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    assert!(part().await.unwrap());
    assert_eq!(
        show(&office, &second["id"]).await["reasons"][0]["reason"],
        "trashed"
    );
    erase(gone).await;
    while part().await.unwrap() {}
    let job = show(&office, &second["id"]).await;
    assert_eq!(job["changed"], 500);
    assert_eq!(job["reasons"][0]["reason"], "erased");
    let remains=sqlx::query_scalar!(r#"SELECT EXISTS(SELECT FROM jobs WHERE workspace_id=$1 AND work::text LIKE '%Ira Lind%') AS "remains!""#,office.business.workspace).fetch_one(office.db.pool().unwrap()).await.unwrap();
    assert!(!remains);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn losing_a_field_in_the_filter_or_the_edit_ends_the_job() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let field = |mut request: Value| {
        request["operation_id"] = json!(Uuid::new_v4());
        request["kind"] = json!("contact");
        office.ok(owner, "records/fields/change", request)
    };
    let added = field(json!({"add":{"type":"text","name":"Region"}})).await;
    let key = added["field"]["key"].as_str().unwrap();
    let job = office
        .ok(
            owner,
            "records/change",
            json!({"kind":"contact","operation_id":Uuid::new_v4(),"ids":ids,"set":{key:"North"}}),
        )
        .await;
    assert!(
        job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    let by=office.ok(owner,"records/change",json!({"kind":"contact","operation_id":Uuid::new_v4(),"any":[{"field":key,"is":"contains","value":"North"},{"field":"location","is":"contains","value":"Oslo"}],"set":{"location":"Here"}})).await;
    field(json!({"id":added["field"]["id"],"remove":{"count":250}})).await;
    field(json!({"id":added["field"]["id"],"erase":true})).await;
    assert!(
        !job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    for (answer, changed) in [(job, 250), (by, 0)] {
        let after = show(&office, &answer["id"]).await;
        assert_eq!(after["reason"], "field_removed");
        assert_eq!(after["changed"], changed);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn signing_out_keeps_the_change_but_leaving_ends_it() {
    let office = Office::open().await;
    let ids = contacts(&office).await;
    let editor = super::actions::joins(&office.db, &office.business, "editor").await;
    let job = start(&office, &editor, &ids).await;
    let next = start(&office, &office.business.owner, &ids).await;
    sqlx::query!("DELETE FROM sessions WHERE account_id = $1", editor.account)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    assert!(part().await.unwrap());
    let (_, answer) = office
        .post(
            &office.business.owner,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert!(answer.is_null(), "{answer}");
    let waiting = show(&office, &next["id"]).await;
    assert_eq!(waiting["waiting_for"]["left"], true);
    assert_eq!(waiting["waiting_for"]["account_id"], json!(editor.account));
    assert!(!part().await.unwrap());
    let after = show(&office, &job["id"]).await;
    assert_eq!(after["reason"], "left");
    assert_eq!(after["changed"], 250);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_removed_choice_ends_a_job_even_if_it_returns() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = super::native_blocks::deals::Options::of(&office, "stage").await;
    let contact = office.add(owner, json!({"first_name":"Teo"})).await;
    for count in [200, 200, 101] {
        office
            .save(
                owner,
                json!(vec![
                    json!({"kind":"deal","add":{"contacts":[{"id":contact}],"stage":stages.id("New")}});
                    count
                ]),
            )
            .await;
    }
    let meeting = stages.id("Meeting");
    let job = office
        .ok(
            owner,
            "records/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"deal","where":[],"set":{"stage":meeting}}),
        )
        .await;
    let by=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"deal","where":[{"field":"stage","is":"is_not","value":meeting}],"trash":true})).await;
    let removed=office.ok(owner,"records/options/change",json!({"operation_id":Uuid::new_v4(),"list":"stage","id":meeting,"remove":{"to":stages.id("New")}})).await;
    undo(&office, owner, &removed["mark"]).await;
    for started in [job, by] {
        let after = show(&office, &started["id"]).await;
        assert_eq!(after["total"], 501);
        assert_eq!(after["reason"], "option_removed");
        assert_eq!(after["done"], 0);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_win_saves_a_hundred_at_a_time_and_changes_the_company() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let won = super::native_blocks::deals::Options::of(&office, "stage").await;
    let company = office
        .save(owner, json!([{"kind":"company","add":{"name":"Hill"}}]))
        .await;
    let id = company["records"][0]["id"].as_str().unwrap();
    for count in [200, 200, 101] {
        office
            .save(
                owner,
                json!(vec![
                    json!({"kind":"deal","add":{"company":{"id":id}}});
                    count
                ]),
            )
            .await;
    }
    let job=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"deal","where":[],"set":{"stage":won.id("Won")}})).await;
    assert!(
        job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    let after = show(&office, &job["id"]).await;
    assert_eq!(after["changed"], 100, "{after}");
    let fields = office
        .ok(owner, "records/fields", json!({"kind":"company"}))
        .await;
    let status = fields["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == "status")
        .unwrap();
    let customer = status["options"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["name"] == "Customer")
        .unwrap();
    assert_eq!(office.read(owner, id).await["status"], customer["id"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_rule_can_refuse_a_change_and_a_small_delete_is_done_at_once() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let companies=office.save(owner,json!([{"kind":"company","add":{"name":"Hill"}},{"kind":"company","add":{"name":"Vale"}}])).await;
    let one = &companies["records"][0]["id"];
    let job = office
        .ok(
            owner,
            "records/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"company","where":[],"set":{"name":null}}),
        )
        .await;
    assert_eq!(job["skipped"], 2, "{job}");
    let trash = office
        .ok(
            owner,
            "records/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"company","ids":[one],"trash":true}),
        )
        .await;
    assert_eq!(trash["state"], "done");
    assert_eq!(trash["changed"], 1);
    let list = office
        .ok(owner, "records/list", json!({"kind":"company"}))
        .await;
    assert_eq!(list["count"], 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_status_inherited_from_a_company_is_left_alone() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = office
        .save(owner, json!([{"kind":"company","add":{"name":"Hill"}}]))
        .await;
    let at = &company["records"][0]["id"];
    let there = office
        .add(owner, json!({"first_name":"Teo","companies":[{"id":at}]}))
        .await;
    let here = office.add(owner, json!({"first_name":"Kim"})).await;
    let fields = office
        .ok(owner, "records/fields", json!({"kind":"contact"}))
        .await;
    let status = fields["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == "status")
        .unwrap();
    let customer = status["options"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["name"] == "Customer")
        .unwrap();
    let job=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","where":[],"set":{"status":customer["id"]}})).await;
    assert_eq!(job["changed"], 1, "{job}");
    assert_eq!(job["reasons"][0]["id"], there);
    assert_eq!(job["reasons"][0]["reason"], "borrowed");
    assert_eq!(office.read(owner, &here).await["status"], customer["id"]);
    assert_eq!(office.read(owner, &there).await["version"], 1);
}
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn losing_an_option_of_an_own_field_ends_both_jobs() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let made=office.ok(owner,"records/fields/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","add":{"type":"choice","name":"Region","options":[{"name":"North"},{"name":"South"}]}})).await;
    let key = made["field"]["key"].as_str().unwrap();
    let all = office
        .ok(owner, "records/fields", json!({"kind":"contact"}))
        .await;
    let field = all["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == key)
        .unwrap();
    let north = &field["options"][0]["id"];
    let job = office
        .ok(
            owner,
            "records/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":ids,"set":{key:north}}),
        )
        .await;
    let by=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","where":[{"field":key,"is":"is_not","value":north,"or_empty":true}],"trash":true})).await;
    office.ok(owner,"records/options/change",json!({"operation_id":Uuid::new_v4(),"list":format!("contact.{key}"),"id":north,"remove":{}})).await;
    for started in [job, by] {
        let after = show(&office, &started["id"]).await;
        assert_eq!(after["total"], 501);
        assert_eq!(after["reason"], "option_removed");
        assert_eq!(after["done"], 0);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn five_hundred_are_one_save_even_when_one_name_would_be_too_long() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    office.save(owner,json!([{"kind":"contact","id":ids[0],"edit":[{"field":"first_name","saw":"Ada","want":"A longer first name"}]}])).await;
    let many = &ids[..500];
    let job=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":many,"set":{"last_name":"B".repeat(190)}})).await;
    assert_eq!(job["state"], "done");
    assert_eq!(job["changed"], 499, "{job}");
    assert_eq!(job["skipped"], 1);
    assert_eq!(job["reasons"][0]["id"], ids[0]);
    assert!(job["run"].is_null());
    assert!(job["mark"].is_string());
    undo(&office, owner, &job["mark"]).await;
    assert!(office.read(owner, ids[1].as_str().unwrap()).await["last_name"].is_null());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn inline_options_begin_with_the_first_successful_part_and_go_with_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let workspace = office.business.workspace;
    let part = || job_part(&office.db, KINDS, workspace);
    let list = async || {
        let all = office
            .ok(owner, "records/fields", json!({"kind":"contact"}))
            .await;
        all["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == "source")
            .unwrap()["options"]
            .as_array()
            .unwrap()
            .iter()
            .find(|o| o["name"] == "Seminar" && o["removed"] != true)
            .map(|o| o["id"].clone())
    };
    let change = |ids: &[Value]| json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":ids,"set":{"source":{"new":"Seminar"}}});
    let started = office.ok(owner, "records/change", change(&ids)).await;
    assert!(list().await.is_none());
    assert!(part().await.unwrap());
    assert!(list().await.is_some());
    while part().await.unwrap() {}
    let editor = super::actions::joins(&office.db, &office.business, "editor").await;
    let refused = office.post(&editor, "records/change", change(&ids)).await.1;
    assert_eq!(refused["error"], "options_for_admins");
    let undoing = json!({"operation_id":Uuid::new_v4(),"id":started["run"]});
    assert_eq!(
        office.post(&editor, "records/undo", undoing).await.1["error"],
        "options_for_admins"
    );
    undo(&office, owner, &started["run"]).await;
    while part().await.unwrap() {}
    assert!(list().await.is_none());
    let small = office.ok(owner, "records/change", change(&ids[..2])).await;
    assert_eq!(small["changed"], 2);
    assert!(list().await.is_some());
    undo(&office, owner, &small["mark"]).await;
    assert!(list().await.is_none());
}
