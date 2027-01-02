//! A save cannot give a record to somebody after the removal has counted what they left.
use super::super::{
    accounts::until_waiting,
    actions::joins,
    records::{Office, saving},
};
use serde_json::json;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "stop a removal just before it commits"
)]
async fn an_assignment_waits_for_the_membership_it_needs() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!("DELETE FROM memberships WHERE id = $1", editor.membership)
        .execute(&mut *held)
        .await
        .unwrap();
    let request =
        saving(json!([{"kind":"contact","add":{"first_name":"Ira","owner":editor.account}}]));
    let save = office.post(owner, "records/save", request);
    tokio::pin!(save);
    tokio::select! {
        () = until_waiting(&mut held, 1) => (),
        answer = &mut save => panic!("The assignment passed a pending removal: {answer:?}"),
    }
    held.commit().await.unwrap();
    let (_, answer) = save.await;
    assert_eq!(answer["problems"][0]["reason"], "missing", "{answer}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_manager_of_this_person_can_count_what_goes_over() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let saved = office
        .save(
            &editor,
            json!([
                {"kind":"task","add":{"title":"First"}},
                {"kind":"task","add":{"title":"Second"}},
                {"kind":"contact","add":{"first_name":"Ira"}},
                {"kind":"deal","add":{"name":"First order","company":{"new":"Aster"}}}
            ]),
        )
        .await;
    let rows = &saved["records"];
    office
        .save(
            owner,
            json!([
                {"kind":"task","id":rows[1]["id"],"finish":true},
                {"kind":"contact","id":rows[2]["id"],"trash":true}
            ]),
        )
        .await;
    let ask = json!({"member":editor.account});
    let path = "records/assigned";
    let before = office.ok(admin, path, ask.clone()).await;
    assert_eq!(
        before["counts"],
        json!({"task":1,"contact":0,"company":1,"deal":1})
    );
    for (who, account) in [(&editor, admin.account), (admin, owner.account)] {
        let (_, answer) = office.post(who, path, json!({"member":account})).await;
        assert_eq!(answer["error"], "forbidden");
    }
    let (_, removed) = office
        .post(
            admin,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert!(removed.is_null());
    let after = office
        .ok(owner, path, json!({"member":before["person"]["username"]}))
        .await;
    assert_eq!(after["counts"], before["counts"]);
    assert_eq!(after["person"]["account_id"], json!(editor.account));
    assert!(after["person"]["membership_id"].is_null());
    let unknown = office.ok(owner, path, json!({"member":"nowhere"})).await;
    let other = super::super::Business::start(&office.db).await;
    let outside = office
        .ok(owner, path, json!({"member":other.owner.account}))
        .await;
    assert_eq!(outside, unknown);
    assert!(unknown["person"].is_null());
    let give =
        || json!({"from":editor.account,"to":owner.account,"operation_id":uuid::Uuid::new_v4()});
    let part = office.ok(admin, "records/hand-over", give()).await;
    assert_eq!(part["moved"], json!({"company":1,"deal":1,"task":1}));
    let finished = rows[1]["id"].as_str().unwrap();
    assert_eq!(
        office.read(owner, finished).await["owner"],
        json!(editor.account)
    );
    assert_eq!(office.ok(owner, path, ask.clone()).await, unknown);

    let restored = rows[2]["id"].as_str().unwrap();
    office
        .save(
            owner,
            json!([{"kind":"contact","id":restored,"trash":false}]),
        )
        .await;
    assert_eq!(
        office.read(owner, restored).await["owner"],
        json!(editor.account)
    );
    assert_eq!(office.ok(owner, path, ask).await["counts"]["contact"], 1);
    let later = office.ok(owner, "records/hand-over", give()).await;
    assert_eq!(later["moved"], json!({"contact":1}));
    assert_eq!(
        office.read(owner, restored).await["owner"],
        json!(owner.account)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_left_with_records_is_listed_until_somebody_has_them() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let other = joins(&office.db, &office.business, "editor").await;
    office
        .save(
            &editor,
            json!([
                {"kind":"contact","add":{"first_name":"Ira"}},
                {"kind":"task","add":{"title":"First"}}
            ]),
        )
        .await;
    let done = office
        .save(&other, json!([{"kind":"task","add":{"title":"Over"}}]))
        .await;
    office
        .save(
            &other,
            json!([{"kind":"task","id":done["records"][0]["id"],"finish":true}]),
        )
        .await;
    let left = "records/left";
    // A member is no one who left.
    assert_eq!(office.plain(admin, left).await.1, json!([]));
    for member in [&editor, &other] {
        let (status, answer) = office
            .post(
                admin,
                "members/remove",
                json!({"membership_id":member.membership}),
            )
            .await;
        assert_eq!(status, 204, "{answer}");
    }
    let (_, now) = office.plain(admin, left).await;
    assert_eq!(now.as_array().unwrap().len(), 1, "{now}");
    assert_eq!(now[0]["account_id"], json!(editor.account));
    assert_eq!(now[0]["counts"], json!({"contact":1,"task":1}));
    let reader = joins(&office.db, &office.business, "editor").await;
    let (_, answer) = office.plain(&reader, left).await;
    assert_eq!(answer["error"], "forbidden");
    let stranger = super::super::Business::start(&office.db).await;
    // Another workspace hears nothing of it.
    assert_eq!(office.plain(&stranger.owner, left).await.1, json!([]));
    let give =
        json!({"from":editor.account,"to":owner.account,"operation_id":uuid::Uuid::new_v4()});
    office.ok(owner, "records/hand-over", give).await;
    assert_eq!(office.plain(admin, left).await.1, json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn access_ends_first_and_another_manager_can_finish_the_handover() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let other = joins(&office.db, &office.business, "editor").await;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let contacts = json!(vec![
        json!({"kind":"contact","add":{"first_name":"Ira"}});
        250
    ]);
    for _ in 0..4 {
        office.save(&editor, contacts.clone()).await;
    }
    office
        .save(
            &editor,
            json!(vec![json!({"kind":"company","add":{"name":"Aster"}}); 200]),
        )
        .await;
    office
        .save(
            &editor,
            json!(vec![json!({"kind":"task","add":{"title":"Call"}}); 40]),
        )
        .await;
    let path = "records/hand-over";
    let give =
        || json!({"from":editor.account,"to":other.account,"operation_id":uuid::Uuid::new_v4()});
    let remove = |to: uuid::Uuid| json!({"membership_id":editor.membership,"records_to":to});
    for to in [viewer.account, editor.account, uuid::Uuid::new_v4()] {
        let (_, answer) = office.post(admin, "members/remove", remove(to)).await;
        assert_eq!(answer["error"], "recipient_unavailable", "{answer}");
    }
    let (_, answer) = office.post(admin, path, give()).await;
    assert_eq!(answer["error"], "access_changed");
    let (status, _) = office
        .post(admin, "members/remove", remove(other.account))
        .await;
    assert_eq!(status, 204);
    let (status, _) = office
        .post(&editor, "records/list", json!({"kind":"contact"}))
        .await;
    assert_eq!(status, 403);
    let (status, _) = office.post(&other, path, give()).await;
    assert_eq!(status, 403);
    let first = give();
    let part = office.ok(admin, path, first.clone()).await;
    let job = &part["job"];
    assert_eq!(job["total"], 1240, "{part}");
    assert_eq!(job["done"], 0);
    assert_eq!(office.ok(admin, path, first.clone()).await, part);
    let work = || {
        crate::records::job_part(
            &office.db,
            crate::native_blocks::crm::KINDS,
            office.business.workspace,
        )
    };
    assert!(work().await.unwrap());
    let change =
        |from: &str, to: &str| json!({"membership_id":other.membership,"from":from,"to":to});
    let (status, _) = office
        .post(owner, "members/role", change("editor", "viewer"))
        .await;
    assert_eq!(status, 204);
    assert!(!work().await.unwrap());
    let after = office.ok(owner, "jobs/show", json!({"id":job["id"]})).await;
    assert_eq!(after["reason"], "recipient_unavailable");
    assert_eq!(after["changed"], 250);
    let (_, response) = office.post(owner, path, give()).await;
    assert_eq!(response["error"], "recipient_unavailable");
    office.becomes(&other, "viewer", "editor").await;
    let second = office.ok(owner, path, give()).await;
    assert_eq!(second["job"]["total"], 990);
    while work().await.unwrap() {}
    assert_eq!(office.plain(admin, "records/left").await.1, json!([]));
    let (_, reused) = office.post(owner, path, first).await;
    assert_eq!(reused["error"], "operation_reused");
    let back = super::super::undo::undo(&office, owner, &second["job"]["run"]).await;
    while work().await.unwrap() {}
    let undo = office
        .ok(owner, "jobs/show", json!({"id":back["job"]["id"]}))
        .await;
    assert_eq!(undo["not_returned"][0]["count"], 990, "{undo}");
    assert_eq!(undo["not_returned"][0]["account_id"], json!(editor.account));
    assert_eq!(undo["changed"], 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "stop a colleague's save just before it takes its revision"
)]
async fn a_handover_keeps_a_concurrent_assignment_and_an_edit_on_another_field() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let a = office.add(&editor, json!({"first_name":"Ira"})).await;
    let b = office.add(&editor, json!({"first_name":"Lee"})).await;
    let (status, _) = office
        .post(
            admin,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert_eq!(status, 204);
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",
        office.business.workspace
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    let changes = json!([
        {"kind":"contact","id":a,"edit":[{"field":"owner","saw":editor.account,"want":admin.account}]},
        {"kind":"contact","id":b,"edit":[{"field":"first_name","saw":"Lee","want":"Bea"}]}
    ]);
    let give =
        json!({"from":editor.account,"to":owner.account,"operation_id":uuid::Uuid::new_v4()});
    let (_, (part, ())) = tokio::join!(office.save(admin, changes), async {
        until_waiting(&mut held, 1).await;
        tokio::join!(office.ok(owner, "records/hand-over", give), async {
            until_waiting(&mut held, 2).await;
            held.commit().await.unwrap();
        })
    });
    assert_eq!(part["moved"]["contact"], 1);
    assert_eq!(part["left"]["contact"], 0);
    assert_eq!(office.read(owner, &a).await["owner"], json!(admin.account));
    let now = office.read(owner, &b).await;
    assert_eq!(now["owner"], json!(owner.account));
    assert_eq!(now["first_name"], "Bea");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_handover_keeps_a_made_reminder_with_its_source_and_counts_it_once() {
    use super::super::native_blocks::deals::Options;
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let stages = Options::of(&office, "stage").await;
    let reasons = Options::of(&office, "lost_because").await;
    let made = office
        .save(
            &editor,
            json!([{"kind":"deal","add":{
                "name":"Pilot","company":{"new":"Aster"},"stage":stages.id("Lost"),
                "lost_because":reasons.id("Price"),"try_again_on":"2030-03-04"
            }}]),
        )
        .await;
    let deal = &made["records"][0]["id"];
    let reminder = made["also"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "task")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    // With the company, there is only one place left in the first part.
    for _ in 0..2 {
        office
            .save(
                &editor,
                json!(vec![
                    json!({"kind":"contact","add":{"first_name":"Ira"}});
                    249
                ]),
            )
            .await;
    }
    let (status, _) = office
        .post(
            admin,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert_eq!(status, 204);
    let give =
        || json!({"from":editor.account,"to":owner.account,"operation_id":uuid::Uuid::new_v4()});
    let path = "records/hand-over";
    let first = office.ok(admin, path, give()).await;
    assert_eq!(first["job"]["total"], 501);
    while crate::records::job_part(
        &office.db,
        crate::native_blocks::crm::KINDS,
        office.business.workspace,
    )
    .await
    .unwrap()
    {}
    let status = office
        .ok(owner, "jobs/show", json!({"id":first["job"]["id"]}))
        .await;
    assert_eq!(status["changed"], 501);
    assert_eq!(status["skipped"], 0);
    let history = office.history(owner, reminder).await;
    assert_eq!(history.len(), 2);
    assert_eq!(history[0]["run"], first["job"]["run"]);
    assert_eq!(
        history[0]["id"],
        office.history(owner, deal.as_str().unwrap()).await[0]["id"]
    );
    office
        .save(
            owner,
            json!([{"kind":"deal","id":deal,"edit":[
                {"field":"owner","saw":owner.account,"want":admin.account}
            ]}]),
        )
        .await;
    // Nobody chose an owner for the reminder itself, so it goes on following its deal.
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(admin.account)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn giving_a_reminder_back_to_its_first_owner_is_still_a_manual_assignment() {
    use super::super::native_blocks::deals::Options;
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let stages = Options::of(&office, "stage").await;
    let reasons = Options::of(&office, "lost_because").await;
    let made = office
        .save(
            owner,
            json!([{"kind":"deal","add":{
                "name":"Pilot","company":{"new":"Aster"},"stage":stages.id("Lost"),
                "lost_because":reasons.id("Price"),"try_again_on":"2030-03-04"
            }}]),
        )
        .await;
    let deal = &made["records"][0]["id"];
    let reminder = made["also"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "task")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    office
        .save(
            owner,
            json!([{"kind":"task","id":reminder,"edit":[
                {"field":"owner","saw":owner.account,"want":editor.account}
            ]}]),
        )
        .await;
    let (status, _) = office
        .post(
            admin,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert_eq!(status, 204);
    let part = office
        .ok(
            admin,
            "records/hand-over",
            json!({"from":editor.account,"to":owner.account,"operation_id":uuid::Uuid::new_v4()}),
        )
        .await;
    assert_eq!(part["moved"], json!({"task":1}));
    office
        .save(
            owner,
            json!([{"kind":"deal","id":deal,"edit":[
                {"field":"owner","saw":owner.account,"want":admin.account}
            ]}]),
        )
        .await;
    assert_eq!(
        office.read(owner, reminder).await["owner"],
        json!(owner.account)
    );
}
