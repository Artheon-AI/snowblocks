use super::*;

async fn sources(office: &Office) -> Vec<Value> {
    let all = office
        .ok(
            &office.business.owner,
            "records/fields",
            json!({"kind":"contact"}),
        )
        .await;
    all["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == "source")
        .unwrap()["options"]
        .as_array()
        .unwrap()
        .clone()
}

async fn fill(office: &Office, source: &Value) {
    for count in [200, 200, 101] {
        office
            .save(
                &office.business.owner,
                json!(vec![
                    json!({"kind":"contact","add":{"first_name":"Ada","source":source}});
                    count
                ]),
            )
            .await;
    }
}

fn remove(source: &Value, to: &Value) -> Value {
    json!({"operation_id":Uuid::new_v4(),"list":"source","id":source,"remove":{"to":to}})
}
const CHANGE: &str = "records/options/change";

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_option_removed_from_more_than_500() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let editor = super::super::actions::joins(&office.db, &office.business, "editor").await;
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let option = async || {
        sources(&office)
            .await
            .into_iter()
            .find(|o| o["id"] == *a)
            .unwrap()
    };
    let count = async || {
        office
            .ok(
                owner,
                "records/list",
                json!({"kind":"contact","where":[{"field":"source","is":"is","value":a}]}),
            )
            .await["count"]
            .clone()
    };
    fill(&office, a).await;
    let request = remove(a, b);
    let result = office.ok(owner, CHANGE, request.clone()).await;
    let job = &result["job"];
    assert_eq!(job["total"], 501);
    assert_eq!(option().await["removing"], true);
    assert!(part().await.unwrap());
    assert_eq!(count().await, 251);
    interrupt(&office).await;
    assert_eq!(count().await, 251);
    assert_eq!(
        office.ok(owner, CHANGE, request).await["job"]["id"],
        job["id"]
    );
    assert_eq!(
        office
            .post(&editor, "jobs/stop", json!({"id":job["id"]}))
            .await
            .1["error"],
        "forbidden"
    );
    let stopped = office.ok(admin, "jobs/stop", json!({"id":job["id"]})).await;
    assert_eq!(stopped["changed"], 250);
    assert_ne!(option().await["removing"], true);
    assert_eq!(count().await, 251);
    undo(&office, owner, &job["run"]).await;
    while part().await.unwrap() {}
    assert_eq!(count().await, 501);
    let job = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    assert!(part().await.unwrap());
    assert!(part().await.unwrap());
    assert_ne!(option().await["removed"], true);
    assert!(!part().await.unwrap());
    assert_eq!(option().await["removed"], true);
    assert_eq!(
        office
            .post(
                &editor,
                "records/undo",
                json!({"operation_id":Uuid::new_v4(),"id":job["run"]})
            )
            .await
            .1["error"],
        "options_for_admins"
    );
    let back = || undo(&office, admin, &job["run"]);
    let (one, two) = tokio::join!(back(), back());
    assert_eq!(one["job"]["id"], two["job"]["id"]);
    assert!(part().await.unwrap());
    assert_ne!(option().await["removed"], true);
    assert_eq!(count().await, 1);
    while part().await.unwrap() {}
    assert_eq!(count().await, 501);
    undo(&office, owner, &one["undo"]).await;
    while part().await.unwrap() {}
    assert_eq!(option().await["removed"], true);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn old_pages_and_jobs_cannot_give_back_a_departing_option() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let other = &office.business.admin;
    let options = sources(&office).await;
    let [a, b, c] = [0, 1, 2].map(|i| &options[i]["id"]);
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let id = office
        .add(other, json!({"first_name":"Ada","source":a}))
        .await;
    let edit = |saw: &Value, want: &Value| json!([{"kind":"contact","id":id,"edit":[{"field":"source","saw":saw,"want":want}]}]);
    let previous = office.save(other, edit(a, b)).await;
    fill(&office, a).await;
    let assign =
        || json!({"operation_id":Uuid::new_v4(),"kind":"contact","where":[],"set":{"source":a}});
    let ahead = office.ok(other, "records/change", assign()).await;
    let removal = office.ok(owner, CHANGE, remove(a, b)).await;
    assert_eq!(
        show(&office, &ahead["id"]).await["reason"],
        "option_removed"
    );
    assert!(part().await.unwrap());
    let refused = async |values: Value| {
        let why = office.refused(other, values).await;
        assert_eq!(why[0]["reason"], "removed", "{why:?}");
    };
    let add = |value: Value| json!([{"kind":"contact","add":{"first_name":"Sal","source":value}}]);
    let ((), (), (), why, back, worker) = tokio::join!(
        refused(edit(b, a)),
        refused(add(a.clone())),
        refused(add(json!({"new":options[0]["name"]}))),
        office.post(other, "records/change", assign()),
        undo(&office, other, &previous["mark"]),
        part()
    );
    assert!(worker.unwrap());
    assert_eq!(why.1["error"], "option_unknown");
    assert_eq!(back["stayed"][0]["because"], "invalid", "{back}");
    assert_eq!(office.read(owner, &id).await["source"], *b);
    // After two parts the replacement itself has over 500 records.
    let second = office.ok(other, CHANGE, remove(b, c)).await;
    assert_eq!(second["job"]["total"], 501);
    assert_eq!(
        show(&office, &removal["job"]["id"]).await["reason"],
        "option_removed"
    );
    assert_ne!(sources(&office).await[0]["removing"], true);
    while part().await.unwrap() {}
    assert_eq!(office.read(owner, &id).await["source"], *c);
    office.save(other, edit(c, a)).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn three_kinds_share_one_removal_and_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    let firm = office
        .save(
            owner,
            json!([{"kind":"company","add":{"name":"Lime","source":a}}]),
        )
        .await;
    let id = &firm["records"][0]["id"];
    let mut ids = vec![id.clone()];
    for (count, kind, add) in [
        (200, "contact", json!({"first_name":"Ada","source":a})),
        (200, "company", json!({"name":"Blue","source":a})),
        (100, "deal", json!({"company":{"id":id},"source":a})),
    ] {
        let made = office
            .save(owner, json!(vec![json!({"kind":kind,"add":add}); count]))
            .await;
        ids.push(made["records"][0]["id"].clone());
    }
    let job = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    assert_eq!(job["total"], 501);
    assert_eq!(job["kinds"].as_array().unwrap().len(), 3);
    let check = async |job: &Value, value: &Value| {
        while job_part(&office.db, KINDS, office.business.workspace)
            .await
            .unwrap()
        {}
        assert_eq!(show(&office, &job["id"]).await["changed"], 501);
        for id in &ids {
            assert_eq!(
                office.read(owner, id.as_str().unwrap()).await["source"],
                *value
            );
        }
    };
    check(job, b).await;
    let back = undo(&office, owner, &job["run"]).await;
    assert_eq!(back["job"]["total"], 501);
    check(&back["job"], a).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_editor_form_moves_several_choices_and_has_one_undo() {
    let office = Office::open().await;
    let who = &super::super::actions::joins(&office.db, &office.business, "editor").await;
    let path = "records/fields/change";
    let made=office.ok(who,path,json!({"operation_id":Uuid::new_v4(),"kind":"contact","add":{"type":"several","name":"Rank","options":[{"name":"Silver"},{"name":"Bronze"},{"name":"Gold"}]}})).await;
    let key = made["field"]["key"].as_str().unwrap();
    let field = async || {
        let all = office
            .ok(who, "records/fields", json!({"kind":"contact"}))
            .await;
        let mut f = all["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == key)
            .unwrap()
            .clone();
        f["options"]
            .as_array_mut()
            .unwrap()
            .retain(|o| o["removed"] != true);
        f
    };
    let before = field().await;
    let [a, b, c] = [0, 1, 2].map(|i| &before["options"][i]["id"]);
    let rows = before["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| json!({"id":o["id"],"name":o["name"],"colour":o["colour"]}))
        .collect::<Vec<_>>();
    let mut ids = Vec::new();
    for n in [200, 200, 101] {
        let answer = office
            .save(
                who,
                json!(vec![
                    json!({"kind":"contact","add":{"first_name":"Ada",(key):[a,b]}});
                    n
                ]),
            )
            .await;
        ids.push(answer["records"][0]["id"].as_str().unwrap().to_owned());
    }
    let new = Uuid::new_v4();
    let change = |new: Uuid| {
        json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":before["id"],"saw":{"name":"Rank","ask":false,"options":rows},
    "edit":{"name":"Tier","ask":true,"options":[{"id":a,"remove":{"to":new}},{"id":b,"remove":{"to":new}},{"id":c,"name":"Platinum"},{"id":new,"new":true,"name":"Alloy"}]}})
    };
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let request = change(new);
    let job = &office.ok(who, path, request.clone()).await["job"];
    assert_eq!(job["total"], 501);
    assert_eq!(office.ok(who, path, request).await["job"], *job);
    assert_eq!(job["option_ids"].as_array().unwrap().len(), 2);
    while part().await.unwrap() {}
    assert_eq!(field().await["name"], "Tier");
    for id in &ids {
        assert_eq!(office.read(who, id).await[key], json!([new]));
    }
    let back = undo(&office, who, &job["run"]).await;
    while part().await.unwrap() {}
    assert_eq!(show(&office, &back["job"]["id"]).await["changed"], 501);
    assert_eq!(field().await, before);
    for id in &ids {
        assert_eq!(office.read(who, id).await[key].as_array().unwrap().len(), 2);
    }
    let again = undo(&office, who, &back["undo"]).await;
    while part().await.unwrap() {}
    assert_eq!(field().await["name"], "Tier");
    assert_eq!(show(&office, &again["job"]["id"]).await["changed"], 501);
    for id in &ids {
        assert_eq!(office.read(who, id).await[key], json!([new]));
    }
    undo(&office, who, &again["undo"]).await;
    while part().await.unwrap() {}
    assert_eq!(field().await, before);
    let job = &office.ok(who, path, change(Uuid::new_v4())).await["job"];
    let back = undo(&office, who, &job["run"]).await;
    while part().await.unwrap() {}
    assert_eq!(back["job"]["total"], 0);
    assert_eq!(field().await, before);
    let queued = &office.ok(who, path, change(Uuid::new_v4())).await["job"];
    office.ok(who,path,json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":before["id"],"remove":{"count":501}})).await;
    assert_eq!(
        show(&office, &queued["id"]).await["reason"],
        "field_removed"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_respects_a_reused_name_and_redo_reserves_the_restored_option() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    fill(&office, a).await;
    let job = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    while part().await.unwrap() {}
    let added=office.ok(owner,CHANGE,json!({"operation_id":Uuid::new_v4(),"list":"source","add":{"name":options[0]["name"]}})).await;
    let back = undo(&office, owner, &job["run"]).await;
    while part().await.unwrap() {}
    assert_eq!(
        show(&office, &back["job"]["id"]).await["reason"],
        "option_name_taken"
    );
    undo(&office, owner, &added["mark"]).await;
    let back = undo(&office, owner, &job["run"]).await;
    while part().await.unwrap() {}
    fill(&office, a).await;
    let again = undo(&office, owner, &back["undo"]).await;
    assert_eq!(again["job"]["total"], 1002);
    assert_eq!(sources(&office).await[0]["removing"], true);
    while part().await.unwrap() {}
    assert_eq!(show(&office, &again["job"]["id"]).await["changed"], 1002);
    assert_eq!(sources(&office).await[0]["removed"], true);
    let restored = undo(&office, owner, &again["undo"]).await;
    while part().await.unwrap() {}
    assert_eq!(show(&office, &restored["job"]["id"]).await["changed"], 1002);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erasing_while_the_option_comes_back() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let mut ids = contacts(&office).await;
    ids.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    office
        .ok(
            owner,
            "records/change",
            json!({"kind":"contact","operation_id":Uuid::new_v4(),"ids":ids,"set":{"source":a}}),
        )
        .await;
    super::back::finish(&office).await;
    let first = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    super::back::finish(&office).await;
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
    super::back::finish(&office).await;
    let after = show(&office, job).await;
    assert_eq!(after["changed"], 499, "{after}");
    assert_eq!(after["skipped"], 2);
    for one in after["reasons"].as_array().unwrap() {
        assert_eq!(one["reason"], "erased");
    }
    sqlx::query!(
        "UPDATE jobs SET ended_at=now()-interval '31 days' WHERE workspace_id=$1 AND id=$2",
        office.business.workspace,
        Uuid::parse_str(job.as_str().unwrap()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    office.db.live.stop();
    crate::records::tidy(office.db.clone(), KINDS).await;
    let expired = show(&office, job).await;
    assert_eq!(expired["changed"], 499);
    assert_eq!(expired["skipped"], 2);
    assert!(expired["reasons"].as_array().is_none_or(Vec::is_empty));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn losing_rights_or_exhausting_retries_releases_the_option() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    fill(&office, a).await;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let first = &office.ok(admin, CHANGE, remove(a, b)).await["job"];
    assert!(part().await.unwrap());
    office.becomes(admin, "admin", "editor").await;
    assert!(!part().await.unwrap());
    assert_eq!(show(&office, &first["id"]).await["reason"], "cannot_edit");
    assert_ne!(sources(&office).await[0]["removing"], true);
    undo(&office, owner, &first["run"]).await;
    let next = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    assert!(part().await.unwrap());
    sqlx::query!(
        "UPDATE jobs SET work='{}' WHERE workspace_id=$1 AND id=$2",
        office.business.workspace,
        Uuid::parse_str(next["id"].as_str().unwrap()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    for _ in 0..6 {
        assert!(part().await.is_err());
    }
    let job = show(&office, &next["id"]).await;
    assert_eq!(job["reason"], "could_not_save");
    assert_eq!(job["changed"], 250);
    assert_ne!(sources(&office).await[0]["removing"], true);
    office
        .add(owner, json!({"first_name":"Ada","source":a}))
        .await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_last_part_rechecks_for_a_save_that_got_through() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let options = sources(&office).await;
    let [a, b] = [0, 1].map(|i| &options[i]["id"]);
    let id = office.add(owner, json!({"first_name":"Late"})).await;
    fill(&office, a).await;
    let part = || job_part(&office.db, KINDS, office.business.workspace);
    let job = &office.ok(owner, CHANGE, remove(a, b)).await["job"];
    assert!(part().await.unwrap());
    assert!(part().await.unwrap());
    // Simulate an in-flight writer from before the reservation.
    sqlx::query!(
        "UPDATE contacts SET source=$3 WHERE workspace_id=$1 AND id=$2",
        office.business.workspace,
        Uuid::parse_str(&id).unwrap(),
        Uuid::parse_str(a.as_str().unwrap()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    while part().await.unwrap() {}
    assert_eq!(office.read(owner, &id).await["source"], *b);
    assert_eq!(show(&office, &job["id"]).await["changed"], 502);
}
