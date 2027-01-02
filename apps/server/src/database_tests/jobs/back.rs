use super::*;

pub(super) async fn finish(office: &Office) {
    while job_part(&office.db, KINDS, office.business.workspace)
        .await
        .unwrap()
    {}
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn follow_ups_in_parts() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = super::super::native_blocks::deals::Options::of(&office, "stage").await;
    let fields = office
        .ok(owner, "records/fields", json!({"kind":"company"}))
        .await;
    let statuses = &fields["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == "status")
        .unwrap()["options"];
    let status = |name: &str| {
        statuses
            .as_array()
            .unwrap()
            .iter()
            .find(|o| o["name"] == name)
            .unwrap()["id"]
            .clone()
    };
    let company = office
        .save(
            owner,
            json!([{"kind":"company","add":{"name":"Hill","status":status("Prospect")}}]),
        )
        .await;
    let id = company["records"][0]["id"].as_str().unwrap();
    for _ in 0..6 {
        office
            .save(
                owner,
                json!(vec![
                    json!({"kind":"deal","add":{"company":{"id":id},
            "value":{"monthly":"12","months":12,"currency":"EUR"},"stage":stages.id("Meeting")}});
                    100
                ]),
            )
            .await;
    }
    let job=office.ok(owner,"records/change",json!({"operation_id":Uuid::new_v4(),"kind":"deal","where":[],"set":{"stage":stages.id("Won")}})).await;
    finish(&office).await;
    let check = async |won: bool| {
        let tasks = office
            .ok(owner, "records/list", json!({"kind":"task"}))
            .await;
        assert_eq!(tasks["count"], if won { 600 } else { 0 });
        assert_eq!(
            office.read(owner, id).await["status"],
            status(if won { "Customer" } else { "Prospect" })
        );
        let deals=office.ok(owner,"records/list",json!({"kind":"deal","where":[{"field":"stage","is":"is","value":stages.id(if won {"Won"}else{"Meeting"})}]})).await;
        assert_eq!(deals["count"], 600);
        assert_eq!(deals["records"][0]["closed"].is_string(), won);
        let counts = sqlx::query!(
            r#"SELECT
            (SELECT count(*) FROM deal_stays WHERE workspace_id=$1 AND counts) AS "stays!",
            (SELECT count(*) FROM deal_endings WHERE workspace_id=$1 AND counts) AS "endings!""#,
            office.business.workspace
        )
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(
            (counts.stays, counts.endings),
            if won { (1200, 0) } else { (600, 0) }
        );
    };
    check(true).await;
    let back = undo(&office, owner, &job["run"]).await;
    assert_eq!(back["job"]["total"], 600, "{back}");
    finish(&office).await;
    let result = show(&office, &back["job"]["id"]).await;
    assert_eq!(result["changed"], 600, "{result}");
    check(false).await;
    let again = undo(&office, owner, &back["undo"]).await;
    finish(&office).await;
    assert_eq!(show(&office, &again["job"]["id"]).await["changed"], 600);
    check(true).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_after_somebody_elses_change() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let editor = super::super::actions::joins(&office.db, &office.business, "editor").await;
    let ids = contacts(&office).await;
    let job = start(&office, owner, &ids).await;
    finish(&office).await;
    office.save(admin,json!([
        {"kind":"contact","id":ids[0],"edit":[{"field":"owner","saw":admin.account,"want":editor.account}]},
        {"kind":"contact","id":ids[1],"edit":[{"field":"location","saw":"Oslo","want":"Rome"}]}
    ])).await;
    let back = || undo(&office, &editor, &job["run"]);
    let (a, b) = tokio::join!(back(), back());
    assert_eq!(a["job"]["id"], b["job"]["id"]);
    assert_eq!(a["job"]["account_id"], json!(editor.account));
    finish(&office).await;
    let result = show(&office, &a["job"]["id"]).await;
    assert_eq!(result["changed"], 500, "{result}");
    assert_eq!(result["reasons"], json!([{"id":ids[0],"reason":"changed"}]));
    assert_eq!(
        office.read(owner, ids[0].as_str().unwrap()).await["owner"],
        json!(editor.account)
    );
    let now = office.read(owner, ids[1].as_str().unwrap()).await;
    assert_eq!(now["location"], "Rome");
    assert_eq!(now["owner"], json!(owner.account));
    let recent = office.ok(owner, "records/history", json!({})).await;
    let entries = recent["entries"].as_array().unwrap();
    for run in [&job["run"], &a["undo"]] {
        assert_eq!(
            entries.iter().filter(|e| e["run"] == *run).count(),
            1,
            "{}",
            entries[0]
        );
    }
    // Recent changes says how many records, and not in how many parts.
    let of = |run: &Value| &entries.iter().find(|e| e["run"] == *run).unwrap()["of_run"]["job"];
    for (run, changed) in [(&job["run"], 501), (&a["undo"], 500)] {
        assert_eq!(of(run)["changed"], changed, "{}", of(run));
        assert_eq!(of(run)["fields"], json!(["owner"]));
    }
    assert_eq!(result["fields"], json!(["owner"]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erase_before_and_during_an_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let mut ids = contacts(&office).await;
    ids.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
    let first = start(&office, owner, &ids).await;
    finish(&office).await;
    let ahead = start(&office, owner, &ids).await;
    let back = undo(&office, owner, &first["run"]).await;
    let job = &back["job"]["id"];
    assert_eq!(back["job"]["state"], "waiting");
    let erase = async |id: &Value| {
        office
            .save(owner, json!([{"kind":"contact","id":id,"trash":true}]))
            .await;
        office
            .ok(
                owner,
                "records/erase",
                json!({"ids":[id],"operation_id":Uuid::new_v4()}),
            )
            .await;
    };
    erase(&ids[0]).await;
    office
        .ok(owner, "jobs/stop", json!({"id":ahead["id"]}))
        .await;
    assert!(
        job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
    );
    erase(&ids[1]).await;
    finish(&office).await;
    let after = show(&office, job).await;
    assert_eq!(after["changed"], 499, "{after}");
    assert_eq!(after["skipped"], 2);
    for one in after["reasons"].as_array().unwrap() {
        assert_eq!(one["reason"], "erased");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erased_fields_never_come_back_with_an_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    let field = |mut request: Value| {
        request["operation_id"] = json!(Uuid::new_v4());
        request["kind"] = json!("contact");
        office.ok(owner, "records/fields/change", request)
    };
    for waiting in [true, false] {
        let added = field(json!({"add":{"type":"text","name":"Region"}})).await;
        let key = added["field"]["key"].as_str().unwrap();
        let change = async |value: &str| {
            let job=office.ok(owner,"records/change",json!({"kind":"contact","operation_id":Uuid::new_v4(),"ids":ids,"set":{key:value}})).await;
            finish(&office).await;
            job
        };
        change("North").await;
        let last = change("East").await;
        let ahead = start(&office, owner, &ids).await;
        let back = undo(&office, owner, &last["run"]).await;
        assert_eq!(back["job"]["state"], "waiting");
        if !waiting {
            office
                .ok(owner, "jobs/stop", json!({"id":ahead["id"]}))
                .await;
            assert!(
                job_part(&office.db, KINDS, office.business.workspace)
                    .await
                    .unwrap()
            );
        }
        field(json!({"id":added["field"]["id"],"remove":{"count":501}})).await;
        field(json!({"id":added["field"]["id"],"erase":true})).await;
        if waiting {
            office
                .ok(owner, "jobs/stop", json!({"id":ahead["id"]}))
                .await;
        }
        finish(&office).await;
        let after = show(&office, &back["job"]["id"]).await;
        assert_eq!(after["state"], "done");
        assert_eq!(after["changed"], i64::from(!waiting));
        assert_eq!(after["reasons"][0]["reason"], "erased");
        assert!(office.read(owner, ids[0].as_str().unwrap()).await[key].is_null());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agents_next_save_never_joins_its_job_or_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ids = contacts(&office).await;
    super::super::undo::at_a_terminal(&office, owner).await;
    let job = office
        .ok(
            owner,
            "records/change",
            json!({
                "operation_id":Uuid::new_v4(),"agent":"Helper","kind":"contact",
                "ids":ids,"count":501,"set":{"location":"Rome"}
            }),
        )
        .await;
    finish(&office).await;
    let latest = async || {
        office
            .ok(owner, "records/history", json!({"mine":true}))
            .await["entries"][0]
            .take()
    };
    let first = latest().await;
    assert_eq!(first["run"], job["run"]);
    assert_eq!(first["of_run"]["changes"], 3);
    let next = async || {
        super::super::undo::agent(
            &office,
            owner,
            json!([{"kind":"contact","add":{"first_name":"Lin"}}]),
        )
        .await;
        latest().await
    };
    assert_ne!(next().await["run"], job["run"]);
    let back = office
        .ok(
            owner,
            "records/undo",
            json!({
                "operation_id":Uuid::new_v4(),"agent":"Helper","id":job["run"]
            }),
        )
        .await;
    finish(&office).await;
    office
        .add(&office.business.admin, json!({"first_name":"Kit"}))
        .await;
    let last = latest().await;
    assert_eq!(last["run"], back["undo"]);
    assert_eq!(last["of_run"]["changes"], 3);
    assert_ne!(next().await["run"], back["undo"]);
}
