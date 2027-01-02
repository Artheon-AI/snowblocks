//! Every part checks the team again. Only the original selection can go over.
use super::super::{accounts::until_waiting, actions::joins};
use super::*;

async fn editor_with_records(office: &Office) -> (Person, Vec<String>) {
    let editor = joins(&office.db, &office.business, "editor").await;
    let mut ids = Vec::new();
    for _ in 0..3 {
        let result = office
            .save(
                &editor,
                json!(vec![
                    json!({"kind":"contact","add":{"first_name":"Ada"}});
                    200
                ]),
            )
            .await;
        ids.extend(
            result["records"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| r["id"].as_str().unwrap().to_owned()),
        );
    }
    ids.sort();
    (editor, ids)
}

async fn departed(office: &Office) -> (Person, Vec<String>) {
    let (editor, ids) = editor_with_records(office).await;
    let status = office
        .post(
            &office.business.owner,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await
        .0;
    assert_eq!(status, 204);
    (editor, ids)
}

async fn rejoin(office: &Office, person: &Person) {
    sqlx::query!(
        "INSERT INTO memberships (workspace_id, account_id, role) VALUES ($1, $2, $3)",
        office.business.workspace,
        person.account,
        "editor"
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

async fn give(office: &Office, from: &Person, to: &Person) -> Value {
    office
        .ok(
            &office.business.admin,
            "records/hand-over",
            json!({"operation_id":Uuid::new_v4(),"from":from.account,"to":to.account}),
        )
        .await["job"]
        .take()
}

async fn part(office: &Office) -> bool {
    job_part(&office.db, KINDS, office.business.workspace)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_managers_see_stop_and_undo_a_handover_even_by_a_parts_mark() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let (from, ids) = departed(&office).await;
    let at = office
        .ok(owner, "records/list", json!({"kind":"contact"}))
        .await;
    let news = async |who: &Person| {
        office.ok(who,"blocks/changes",json!({"after":0,"seen":[{"position":0,"mark":office.business.workspace}],"wait":false,
          "records":{"revision":at["revision"],"mark":at["mark"],"jobs":0}})).await["records"].take()
    };
    let job = give(&office, &from, &editor).await;
    assert_eq!(
        job["handover"]["by"]["account_id"],
        json!(office.business.admin.account)
    );
    assert_eq!(
        news(owner).await["progress"][0]["handover"],
        job["handover"]
    );
    assert!(news(&editor).await["progress"].is_null());
    for path in ["jobs/show", "jobs/stop"] {
        assert_eq!(
            office.post(&editor, path, json!({"id":job["id"]})).await,
            office
                .post(&editor, path, json!({"id":Uuid::new_v4()}))
                .await
        );
    }
    assert!(part(&office).await);
    interrupt(&office).await;
    assert_eq!(show(&office, &job["id"]).await["changed"], 250);
    let entry = &office.history(owner, &ids[0]).await[0];
    assert_eq!(entry["of_run"]["job"]["handover"], job["handover"]);
    assert!(office.history(&editor, &ids[0]).await[0]["of_run"].is_null());
    for id in [&job["run"], &entry["id"]] {
        for record in [Value::Null, json!(ids[0])] {
            let answer = office
                .post(
                    &editor,
                    "records/undo",
                    json!({"id":id,"record":record,"operation_id":Uuid::new_v4()}),
                )
                .await;
            assert_eq!(answer.0, 403, "{answer:?}");
        }
    }
    rejoin(&office, &from).await;
    let back = undo(&office, owner, &job["run"]).await;
    assert_eq!(show(&office, &job["id"]).await["state"], "stopped");
    assert_eq!(back["job"]["changed"], 250);
    assert_eq!(
        office.read(owner, &ids[0]).await["owner"],
        json!(from.account)
    );
    let again = undo(&office, owner, &back["undo"]).await;
    assert_eq!(again["job"]["changed"], 250);
    assert_eq!(
        office.read(owner, &ids[0]).await["owner"],
        json!(editor.account)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_handover_rechecks_both_members_and_the_admin() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let recipient = joins(&office.db, &office.business, "editor").await;
    let (from, _) = departed(&office).await;
    let first = give(&office, &from, &recipient).await;
    assert_eq!(
        office
            .post(
                owner,
                "members/remove",
                json!({"membership_id":recipient.membership})
            )
            .await
            .0,
        204
    );
    assert!(!part(&office).await);
    assert_eq!(
        show(&office, &first["id"]).await["reason"],
        "recipient_unavailable"
    );
    let next = give(&office, &from, owner).await;
    office.becomes(admin, "admin", "editor").await;
    assert!(!part(&office).await);
    assert_eq!(
        office
            .ok(owner, "jobs/show", json!({"id":next["id"]}))
            .await["reason"],
        "cannot_edit"
    );
    office.becomes(admin, "editor", "admin").await;
    let last = give(&office, &from, owner).await;
    assert!(part(&office).await);
    rejoin(&office, &from).await;
    assert!(!part(&office).await);
    let after = show(&office, &last["id"]).await;
    assert_eq!(after["reason"], "access_changed");
    assert_eq!(after["changed"], 250);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_handover_respects_a_colleagues_assignment_finished_task_and_trash() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let (from, ids) = departed(&office).await;
    rejoin(&office, &from).await;
    let task = office
        .save(
            owner,
            json!([{"kind":"task","add":{"title":"First","owner":from.account}}]),
        )
        .await["records"][0]["id"]
        .clone();
    office
        .save(owner, json!([{"kind":"contact","id":ids[5],"trash":true}]))
        .await;
    let membership = sqlx::query_scalar!(
        "SELECT id FROM memberships WHERE workspace_id = $1 AND account_id = $2",
        office.business.workspace,
        from.account
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(
        office
            .post(owner, "members/remove", json!({"membership_id":membership}))
            .await
            .0,
        204
    );
    let job = give(&office, &from, owner).await;
    office.save(owner,json!([
        {"kind":"contact","id":ids[0],"edit":[{"field":"owner","saw":from.account,"want":admin.account}]},
        {"kind":"contact","id":ids[1],"trash":true},
        {"kind":"contact","id":ids[2],"trash":true},
        {"kind":"contact","id":ids[3],"trash":true},
        {"kind":"contact","id":ids[5],"trash":false},
        {"kind":"task","id":task,"finish":true}
    ])).await;
    office
        .save(owner, json!([{"kind":"contact","id":ids[2],"trash":false}]))
        .await;
    office
        .ok(
            owner,
            "records/erase",
            json!({"ids":[ids[3]],"operation_id":Uuid::new_v4()}),
        )
        .await;
    assert!(part(&office).await);
    interrupt(&office).await;
    while part(&office).await {}
    let result = show(&office, &job["id"]).await;
    assert_eq!(result["changed"], 596, "{result}");
    assert_eq!(result["skipped"], 4);
    assert_eq!(
        office.read(owner, &ids[0]).await["owner"],
        json!(admin.account)
    );
    assert_eq!(
        office.read(owner, &ids[2]).await["owner"],
        json!(owner.account)
    );
    assert_eq!(
        office.read(owner, &ids[5]).await["owner"],
        json!(from.account)
    );
    assert_eq!(
        office.read(owner, task.as_str().unwrap()).await["owner"],
        json!(from.account)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold a removal until an assignment waits on it"
)]
async fn neither_a_job_nor_its_undo_can_pass_a_pending_removal() {
    for back in [false, true] {
        let office = Office::open().await;
        let (owner, admin) = (&office.business.owner, &office.business.admin);
        let (editor, names) = editor_with_records(&office).await;
        let ids: Vec<Value> = names.into_iter().map(Value::String).collect();
        let mut job = start(&office, owner, &ids).await;
        let target = if back {
            while part(&office).await {}
            job = undo(&office, admin, &job["run"]).await["job"].take();
            &editor
        } else {
            admin
        };
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!("DELETE FROM memberships WHERE id = $1", target.membership)
            .execute(&mut *held)
            .await
            .unwrap();
        let working = part(&office);
        tokio::pin!(working);
        tokio::select! {
            ()=until_waiting(&mut held,1)=>(),
            result=&mut working=>panic!("Finished during removal: {result}"),
        }
        held.commit().await.unwrap();
        assert!(working.await);
        while part(&office).await {}
        let reader = if back { admin } else { owner };
        let result = office
            .ok(reader, "jobs/show", json!({"id":job["id"]}))
            .await;
        assert_eq!(result["changed"], 0);
        assert_eq!(result["skipped"], 600);
        assert_eq!(result["reasons"][0]["reason"], "missing");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn taking_back_a_stopped_handover_after_a_return_as_owner() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let (from, _) = departed(&office).await;
    let job = give(&office, &from, owner).await;
    assert!(part(&office).await);
    let stopped = office.ok(admin, "jobs/stop", json!({"id":job["id"]})).await;
    assert_eq!(stopped["changed"], 250);
    rejoin(&office, &from).await;
    let membership = sqlx::query_scalar!(
        "SELECT id FROM memberships WHERE workspace_id = $1 AND account_id = $2",
        office.business.workspace,
        from.account
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    let transfer = office
        .post(
            owner,
            "transfer",
            json!({"membership_id":membership,"from":"editor","operation_id":Uuid::new_v4()}),
        )
        .await;
    assert_eq!(transfer.0, 204, "{transfer:?}");
    let other = office
        .post(admin, "jobs/show", json!({"id":job["id"]}))
        .await;
    assert_eq!(
        other,
        office
            .post(admin, "jobs/show", json!({"id":Uuid::new_v4()}))
            .await
    );
    assert_eq!(
        office
            .post(
                admin,
                "records/undo",
                json!({"id":job["run"],"operation_id":Uuid::new_v4()})
            )
            .await
            .0,
        403
    );
    let mut now = from;
    now.membership = membership;
    now.context.membership_id = membership.to_string();
    let back = undo(&office, &now, &job["run"]).await;
    assert_eq!(back["job"]["changed"], 250);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reminder_added_after_departure_follows_without_inflating_undo_or_redo() {
    use super::super::native_blocks::deals::Options;
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let stages = Options::of(&office, "stage").await;
    let reasons = Options::of(&office, "lost_because").await;
    let created = office
        .save(
            &editor,
            json!([
                {"kind":"deal","add":{"name":"Pilot","company":{"new":"Harbour"}}},
                {"kind":"task","add":{"title":"First"}}
            ]),
        )
        .await;
    let deal = office
        .read(owner, created["records"][0]["id"].as_str().unwrap())
        .await;
    let status = office
        .post(
            owner,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await
        .0;
    assert_eq!(status, 204);
    let closed = office
        .save(
            admin,
            json!([{"kind":"deal","id":deal["id"],"edit":[
                {"field":"stage","saw":deal["stage"],"want":stages.id("Lost")},
                {"field":"lost_because","want":reasons.id("Price")},
                {"field":"try_again_on","want":"2030-03-04"}
            ]}]),
        )
        .await;
    let reminder = closed["also"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "task")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(admin.account)
    );
    let give = office
        .ok(
            admin,
            "records/hand-over",
            json!({"operation_id":Uuid::new_v4(),"from":editor.account,"to":owner.account}),
        )
        .await;
    assert_eq!(give["moved"], json!({"company":1,"deal":1,"task":1}));
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(owner.account)
    );
    rejoin(&office, &editor).await;
    let back = undo(&office, owner, &give["mark"]).await;
    assert_eq!(back["job"]["total"], 3);
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(admin.account)
    );
    let again = undo(&office, owner, &back["undo"]).await;
    assert_eq!(again["job"]["total"], 3);
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(owner.account)
    );
}
