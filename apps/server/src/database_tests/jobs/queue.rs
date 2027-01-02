use super::*;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn waiting_and_stopping() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = super::super::actions::joins(&office.db, &office.business, "editor").await;
    let viewer = super::super::actions::joins(&office.db, &office.business, "viewer").await;
    let ids = contacts(&office).await;
    let first = start(&office, owner, &ids).await;
    let next = start(&office, &editor, &ids).await;
    assert_eq!(next["state"], "waiting");
    assert_eq!(next["waiting_for"]["account_id"], json!(owner.account));
    let stop =
        async |who: &Person, id: &Value| office.post(who, "jobs/stop", json!({"id":id})).await;
    assert_eq!(stop(&editor, &first["id"]).await.0, 403);
    assert_eq!(stop(&viewer, &next["id"]).await.0, 403);
    let stopped = stop(&editor, &next["id"]).await.1;
    assert_eq!(stopped["state"], "stopped");
    assert_eq!(stopped["done"], 0);
    let later=office.ok(&editor,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":ids,"set":{"owner":editor.account}})).await;
    assert!(
        job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    let stopped = stop(&office.business.admin, &first["id"]).await.1;
    assert_eq!(stopped["state"], "stopped");
    assert_eq!(stopped["changed"], 250);
    assert_eq!(show(&office, &later["id"]).await["state"], "running");
    while job_part(&office.db, KINDS, office.business.workspace)
        .await
        .unwrap()
    {}
    let after = show(&office, &later["id"]).await;
    assert_eq!(after["changed"], 251);
    assert_eq!(after["skipped"], 250);
    assert_eq!(after["reasons"][0]["reason"], "changed");
    assert_eq!(
        office
            .post(
                &viewer,
                "records/undo",
                json!({"operation_id":Uuid::new_v4(),"id":first["run"]})
            )
            .await
            .0,
        403
    );
    let back = undo(&office, &editor, &first["run"]).await;
    assert_eq!(back["job"]["changed"], 250);
    assert_eq!(back["job"]["state"], "done");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_stops_a_running_change_and_loses_the_editors_access() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = super::super::actions::joins(&office.db, &office.business, "editor").await;
    let mut ids = contacts(&office).await;
    ids.extend(contacts(&office).await);
    let first = start(&office, owner, &ids).await;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    for _ in 0..3 {
        assert!(part().await.unwrap());
    }
    let back = undo(&office, &editor, &first["run"]).await;
    assert_eq!(back["job"]["total"], 750);
    assert_eq!(show(&office, &first["id"]).await["state"], "stopped");
    assert!(part().await.unwrap());
    office.becomes(&editor, "editor", "viewer").await;
    assert!(!part().await.unwrap());
    let after = show(&office, &back["job"]["id"]).await;
    assert_eq!(after["reason"], "cannot_edit");
    assert_eq!(after["changed"], 250);
    assert_eq!(show(&office, &first["id"]).await["changed"], 750);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_part_that_cannot_be_saved_releases_the_next_job() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let first = start(&office, owner, &ids).await;
    let next = start(&office, owner, &ids).await;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    assert!(part().await.unwrap());
    // Simulate work that fails in every process, even after a restart.
    sqlx::query!(
        "UPDATE jobs SET work='{}' WHERE workspace_id=$1 AND id=$2",
        office.business.workspace,
        Uuid::parse_str(first["id"].as_str().unwrap()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    for _ in 0..8 {
        if show(&office, &first["id"]).await["state"] != "running" {
            break;
        }
        let _ = part().await;
    }
    let job = show(&office, &first["id"]).await;
    assert_eq!(job["reason"], "could_not_save");
    assert_eq!(job["changed"], 250);
    while part().await.unwrap() {}
    assert_eq!(show(&office, &next["id"]).await["same"], 250);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn progress_never_names_records_and_the_last_news_refresh_the_list() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let viewer = super::super::actions::joins(&office.db, &office.business, "viewer").await;
    let ids = contacts(&office).await;
    let before = office
        .ok(owner, "records/list", json!({"kind":"contact"}))
        .await;
    let workspace = office.business.workspace;
    let news = async |at: &Value| {
        office
            .ok(
                &viewer,
                "blocks/changes",
                json!({
        "after":0,"seen":[{"position":0,"mark":workspace}],"wait":false,
        "records":{"revision":at["revision"],"mark":at["mark"],"jobs":at["jobs"]}}),
            )
            .await["records"]
            .take()
    };
    let first = news(&before).await;
    let job = start(&office, owner, &ids).await;
    let began = news(&first).await;
    assert_eq!(began["progress"][0]["id"], job["id"]);
    let part = || job_part(&office.db, KINDS, workspace);
    assert!(part().await.unwrap());
    let partial = news(&began).await;
    assert_eq!(partial["changed"], json!([]));
    assert_eq!(partial["many"], json!([]));
    assert!(!partial.to_string().contains("Ada"));
    let other = office.add(owner, json!({"first_name":"Lex"})).await;
    let beside = news(&partial).await;
    assert_eq!(beside["changed"], json!([{"id":other,"kind":"contact"}]));
    while part().await.unwrap() {}
    let last = news(&beside).await;
    assert_eq!(last["many"], json!(["contact"]));
    assert_eq!(last["changed"], json!([]));
    assert_eq!(last["progress"][0]["done"], 501);
    assert_eq!(news(&last).await["many"], json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_reason_a_record_keeps_its_value() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = office
        .save(owner, json!([{"kind":"company","add":{"name":"Hill"}}]))
        .await;
    let id = &company["records"][0]["id"];
    let there = office
        .add(owner, json!({"first_name":"Em","companies":[{"id":id}]}))
        .await;
    office.add(owner, json!({"first_name":"Bo"})).await;
    office
        .save(owner, json!([{"kind":"deal","add":{"company":{"id":id}}}]))
        .await;
    let change = async |kind: &str, set: Value| {
        office
            .ok(
                owner,
                "records/change",
                json!({"kind":kind,"operation_id":Uuid::new_v4(),"where":[],"set":set}),
            )
            .await
    };
    let titles = change("contact", json!({"companies.job_title":"Buyer"})).await;
    assert_eq!(titles["changed"], 1, "{titles}");
    assert_eq!(titles["reasons"][0]["reason"], "nowhere");
    assert_eq!(
        office.read(owner, &there).await["companies"][0]["job_title"],
        "Buyer"
    );
    assert_eq!(
        change("contact", json!({"companies.job_title":"Buyer"})).await["same"],
        1
    );
    let loss = super::super::native_blocks::deals::Options::of(&office, "lost_because").await;
    let reason = change("deal", json!({"lost_because":loss.id("Price")})).await;
    assert_eq!(reason["reasons"][0]["reason"], "barred");
    let alone = change("deal", json!({"company":null})).await;
    assert_eq!(alone["reasons"][0]["reason"], "alone");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undoing_a_job_that_changed_team_options_needs_admin_rights() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = super::super::actions::joins(&office.db, &office.business, "editor").await;
    let ids = contacts(&office).await;
    let first = start(&office, owner, &ids).await;
    while job_part(&office.db, KINDS, office.business.workspace)
        .await
        .unwrap()
    {}
    // Simulate a job that also takes back a team option.
    sqlx::query!(
        "UPDATE jobs SET needs_admin=true WHERE workspace_id=$1 AND id=$2",
        office.business.workspace,
        Uuid::parse_str(first["id"].as_str().unwrap()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let (status, _) = office
        .post(
            &editor,
            "records/undo",
            json!({
                "operation_id":Uuid::new_v4(),"id":first["run"]
            }),
        )
        .await;
    assert_eq!(status, 403);
    let admin = &office.business.admin;
    let back = undo(&office, admin, &first["run"]).await;
    office.becomes(admin, "admin", "editor").await;
    assert!(
        !job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    assert_eq!(
        show(&office, &back["job"]["id"]).await["reason"],
        "cannot_edit"
    );
}
