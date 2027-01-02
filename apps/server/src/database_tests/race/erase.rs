//! A linked entry can change until the erase has waited for it.
use super::super::{
    accounts::until_waiting,
    records::{Office, saving},
    trash::places_with,
};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold the entry until both erases are waiting"
)]
async fn erasing_both_subjects_takes_the_last_link_after_waiting() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    for _ in 0..5 {
        let a = office.add(owner, json!({"first_name":"Ada"})).await;
        let b = office.add(owner, json!({"first_name":"Bea"})).await;
        let links = json!([{"id":a,"kind":"contact"},{"id":b,"kind":"contact"}]);
        let made = office
            .save(
                owner,
                json!([
                    {"kind":"task","add":{"title":"Call","about":links}},
                    {"kind":"note","add":{"text":"Both","about":links}}
                ]),
            )
            .await;
        office.save(owner,json!([{"kind":"contact","id":a,"trash":true},{"kind":"contact","id":b,"trash":true}])).await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT id FROM tasks WHERE workspace_id=$1 FOR NO KEY UPDATE",
            office.business.workspace
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let erasing = |id: &str| json!({"ids":[id],"operation_id":Uuid::new_v4()});
        tokio::join!(
            office.ok(owner, "records/erase", erasing(&a)),
            office.ok(admin, "records/erase", erasing(&b)),
            async {
                until_waiting(&mut held, 2).await;
                held.commit().await.unwrap();
            }
        );
        for one in made["records"].as_array().unwrap() {
            assert!(
                office
                    .read(owner, one["id"].as_str().unwrap())
                    .await
                    .is_null()
            );
        }
        office.check_task_links(0).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "queue an edit behind an erase of a mention"
)]
async fn an_erase_reaches_the_save_that_waited_even_for_a_mention_alone() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    for _ in 0..5 {
        let word = format!("Z{}", Uuid::new_v4().simple());
        let a = office.add(owner, json!({"first_name":word})).await;
        let text = format!("@[contact:{a}]");
        let made = office
            .save(owner, json!([{"kind":"note","add":{"text":text}}]))
            .await;
        let id = &made["records"][0]["id"];
        office
            .save(owner, json!([{"kind":"contact","id":a,"trash":true}]))
            .await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT id FROM notes WHERE workspace_id=$1 FOR NO KEY UPDATE",
            office.business.workspace
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let erase = json!({"ids":[a],"operation_id":Uuid::new_v4()});
        let edit = saving(
            json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":text,"want":word}]}]),
        );
        let (_, reply) = tokio::join!(office.ok(owner, "records/erase", erase), async {
            until_waiting(&mut held, 1).await;
            let (answer, ()) = tokio::join!(office.post(admin, "records/save", edit), async {
                until_waiting(&mut held, 2).await;
                held.commit().await.unwrap();
            });
            answer.1
        });
        assert_eq!(reply["problems"][0]["reason"], "erased", "{reply}");
        // The text itself is unchanged, so the version is the only evidence
        // an offline writer had been working before the erase.
        let offline = office
            .refused(
                admin,
                json!([{"kind":"note","id":id,"version":1,"edit":[
            {"field":"text","saw":text,"want":word}]}]),
            )
            .await;
        assert_eq!(offline[0]["reason"], "erased");
        let fresh = office.read(admin, id.as_str().unwrap()).await;
        assert_eq!(fresh["version"], 2);
        office
            .save(
                admin,
                json!([{"kind":"note","id":id,"version":fresh["version"],"edit":[
            {"field":"text","saw":text,"want":"Revised"}]}]),
            )
            .await;
        assert_eq!(places_with(&office, &word).await, Vec::<String>::new());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_people_still_write_together_where_somebody_was_erased() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let contact = office
        .add(owner, json!({"first_name":"Ada","last_name":"Lom"}))
        .await;
    let text = format!("One\n\nTwo @[contact:{contact}]\n\nAda Lom");
    let made = office
        .save(
            owner,
            json!([{"kind":"note","add":{"title":"Call","text":text}}]),
        )
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    let erase = json!({"ids":[contact],"operation_id":Uuid::new_v4()});
    office.ok(owner, "records/erase", erase).await;
    let read = office.read(owner, id).await;
    let base = read["text"].as_str().unwrap();
    let edit =
        |from: &str, to: &str| json!([{"field":"text","saw":base,"want":base.replace(from,to)}]);
    let change =
        |edit: &Value| json!([{"kind":"note","id":id,"version":read["version"],"edit":edit}]);
    office.save(owner, change(&edit("One", "First"))).await;
    office.save(admin, change(&edit("Two", "Second"))).await;
    assert_eq!(
        office.read(owner, id).await["text"],
        format!("First\n\nSecond @[contact:{contact}]\n\nRemoved contact")
    );
    // Without the version nobody can tell whether they wrote before the erase.
    let without = json!([{"kind":"note","id":id,"edit":edit("One","Third")}]);
    assert_eq!(office.refused(admin, without).await[0]["reason"], "erased");
    let title = |want: &str| json!([{"kind":"note","id":id,"edit":[{"field":"title","saw":"Call","want":want}]}]);
    office.save(owner, title("Visit")).await;
    let late = office.refused(admin, title("Lunch")).await;
    assert_eq!(late[0]["reason"], "changed");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_writers_of_a_note_a_finish_and_one_upload() {
    use super::super::native_blocks::files::{opened, upload};
    let (_dir, office) = opened().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    for _ in 0..8 {
        let contact = office.add(owner, json!({"first_name":"Ada"})).await;
        let about = json!([{"id":contact,"kind":"contact"}]);
        let made = office
            .save(
                owner,
                json!([
                    {"kind":"note","add":{"text":"First\n\nLast","about":about}},
                    {"kind":"task","add":{"title":"Call","about":about}}
                ]),
            )
            .await;
        let note = made["records"][0]["id"].as_str().unwrap();
        let task = made["records"][1]["id"].as_str().unwrap();
        let token = upload(&office, "once").await;
        let file = || {
            saving(json!([{"kind":"file","upload":token,"add":{"name":"Letter","about":about}}]))
        };
        let edit = |want: &str| {
            json!([{"kind":"note","id":note,"edit":[
            {"field":"text","saw":"First\n\nLast","want":want}]}])
        };
        let finish = || json!([{"kind":"task","id":task,"finish":true}]);
        let (.., a, b) = tokio::join!(
            office.save(owner, edit("One\n\nLast")),
            office.save(admin, edit("First\n\nTwo")),
            office.save(owner, finish()),
            office.save(admin, finish()),
            office.post(owner, "records/save", file()),
            office.post(owner, "records/save", file())
        );
        let (accepted, refused) = if a.0.is_success() { (a, b) } else { (b, a) };
        assert!(accepted.0.is_success(), "{accepted:?}");
        assert_eq!(refused.1["problems"][0]["reason"], "missing", "{refused:?}");
        assert_eq!(office.read(owner, note).await["text"], "One\n\nTwo");
        assert!(office.read(owner, task).await["finished_at"].is_string());
        office.check_task_links(1).await;
        for trash in [true, false, true] {
            office
                .save(owner, json!([{"kind":"task","id":task,"trash":trash}]))
                .await;
            office.check_task_links(1).await;
        }
        let gone = office
            .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
            .await;
        office
            .ok(
                owner,
                "records/undo",
                json!({"id":gone["mark"],"operation_id":Uuid::new_v4()}),
            )
            .await;
        office.check_task_links(1).await;
        office
            .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
            .await;
        office
            .ok(
                owner,
                "records/erase",
                json!({"ids":[contact],"operation_id":Uuid::new_v4()}),
            )
            .await;
        office.check_task_links(0).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "stop a new mention just before the revision"
)]
async fn an_erase_waits_for_a_new_mention_before_looking_for_it() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let word = format!("Z{}", Uuid::new_v4().simple());
    let contact = office
        .add(owner, json!({"first_name":"Ada","last_name":word}))
        .await;
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    let text = format!("Ada {word} @[contact:{contact}]");
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR NO KEY UPDATE",
        office.business.workspace
    )
    .fetch_all(&mut *held)
    .await
    .unwrap();
    let erase = json!({"ids":[contact],"operation_id":Uuid::new_v4()});
    let (added, _) = tokio::join!(
        office.save(admin, json!([{"kind":"note","add":{"text":text}}])),
        async {
            until_waiting(&mut held, 1).await;
            tokio::join!(office.ok(owner, "records/erase", erase), async {
                until_waiting(&mut held, 2).await;
                held.commit().await.unwrap();
            })
        }
    );
    let id = added["records"][0]["id"].as_str().unwrap();
    let now = office.read(owner, id).await;
    assert_eq!(now["text"], format!("Removed contact @[contact:{contact}]"));
    assert_eq!(places_with(&office, &word).await, Vec::<String>::new());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "stop a new link just before its revision"
)]
async fn an_undo_waits_for_the_first_entry_about_the_contact() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let made = office
        .save(
            owner,
            json!([{"kind":"contact","add":{"first_name":"Ada"}}]),
        )
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR NO KEY UPDATE",
        office.business.workspace
    )
    .fetch_all(&mut *held)
    .await
    .unwrap();
    let undo = json!({"id":made["mark"],"operation_id":Uuid::new_v4()});
    let note = json!([{"kind":"note","add":{"text":"First","about":[{"kind":"contact","id":id}]}}]);
    let (_, (answer, ())) = tokio::join!(office.save(admin, note), async {
        until_waiting(&mut held, 1).await;
        tokio::join!(office.ok(owner, "records/undo", undo), async {
            until_waiting(&mut held, 2).await;
            held.commit().await.unwrap();
        })
    });
    assert_eq!(answer["stayed"][0]["because"], "about", "{answer}");
    assert!(office.read(owner, id).await["trashed_at"].is_null());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn losing_a_deal_while_its_last_open_task_goes_to_the_trash() {
    use super::super::native_blocks::deals::{self, Options};
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let stages = Options::of(&office, "stage").await;
    let reasons = Options::of(&office, "lost_because").await;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    for _ in 0..8 {
        let deal = deals::add(
            &office,
            json!({"name":"Trial","contacts":[contact],"stage":stages.id("Proposal")}),
        )
        .await;
        let task = office
            .save(
                owner,
                json!([{"kind":"task","add":{"title":"Call","about":[{"kind":"deal","id":deal}]}}]),
            )
            .await;
        let id = &task["records"][0]["id"];
        let request = json!([{"kind":"deal","id":deal,"edit":[
            {"field":"stage","saw":stages.id("Proposal"),"want":stages.id("Lost")},
            {"field":"lost_because","want":reasons.id("Price")},
            {"field":"try_again_on","want":"2030-10-10"}
        ]}]);
        let (lost, deleted) = tokio::join!(
            office.save(owner, request),
            office.save(admin, json!([{"kind":"task","id":id,"trash":true}]))
        );
        assert_eq!(lost["also"][0]["kind"], "task");
        office.check_task_links(2).await;
        office
            .ok(
                admin,
                "records/undo",
                json!({"id":deleted["mark"],"operation_id":Uuid::new_v4()}),
            )
            .await;
        office.check_task_links(2).await;
        office
            .save(owner, json!([{"kind":"deal","id":deal,"trash":true}]))
            .await;
        office
            .ok(
                owner,
                "records/erase",
                json!({"ids":[deal],"operation_id":Uuid::new_v4()}),
            )
            .await;
        office.check_task_links(0).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "queue an erase behind a save of a note that names the person"
)]
async fn a_line_added_to_a_note_that_names_somebody_never_locks_out_their_erase() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    for append in [true, false] {
        let contact = office.add(owner, json!({"first_name":"Ada"})).await;
        let text = format!("Met @[contact:{contact}]");
        let made = office
            .save(owner, json!([{"kind":"note","add":{"text":text}}]))
            .await;
        let id = &made["records"][0]["id"];
        office
            .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
            .await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT id FROM notes WHERE workspace_id=$1 FOR NO KEY UPDATE",
            office.business.workspace
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let more = if append {
            json!([{"kind":"note","id":id,"append":"More"}])
        } else {
            let edit = json!({"field":"text","saw":text,"want":format!("{text}\nMore")});
            json!([{"kind":"note","id":id,"edit":[edit]}])
        };
        let erase = json!({"ids":[contact],"operation_id":Uuid::new_v4()});
        let (saved, (erased, ())) =
            tokio::join!(office.post(admin, "records/save", saving(more)), async {
                until_waiting(&mut held, 1).await;
                tokio::join!(office.post(owner, "records/erase", erase), async {
                    until_waiting(&mut held, 2).await;
                    held.commit().await.unwrap();
                })
            });
        assert!(saved.0.is_success(), "{} {}", saved.0, saved.1);
        assert!(erased.0.is_success(), "{} {}", erased.0, erased.1);
        let now = office.read(owner, id.as_str().unwrap()).await;
        let gap = if append { "\n\n" } else { "\n" };
        assert_eq!(now["text"], format!("{text}{gap}More"));
    }
}
