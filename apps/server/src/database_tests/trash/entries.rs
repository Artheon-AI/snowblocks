use super::*;
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_current_links_decide_what_goes_along() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let a = office.add(owner, json!({"first_name":"Ada"})).await;
    let b = office.add(owner, json!({"first_name":"Bea"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    let both = json!([link(&a), link(&b)]);
    let made = office
        .save(
            owner,
            json!([
                {"kind":"note","add":{"text":"Both","about":both}},
                {"kind":"task","add":{"title":"Call","about":both}},
                {"kind":"note","add":{"text":"Once","about":[link(&a)]}},
                {"kind":"note","add":{"text":"Nobody"}},
                {"kind":"task","add":{"title":"Nobody"}}
            ]),
        )
        .await;
    let id = |at: usize| &made["records"][at]["id"];
    office
        .save(
            owner,
            json!([{"kind":"note","id":id(2),"edit":[{"field":"about","saw":link(&a)}]}]),
        )
        .await;
    office
        .save(
            owner,
            json!([
                trash("contact", &json!(a)),
                trash("contact", &json!(b)),
                trash("note", id(0)),
                trash("task", id(4))
            ]),
        )
        .await;
    let answer = office
        .ok(owner, "records/erase", erasing(json!([a, b])))
        .await;
    for at in 0..2 {
        let history = office.history(owner, id(at).as_str().unwrap()).await;
        assert_eq!(history[0]["what"], "erased", "{history:?}");
    }
    assert_eq!(listed(&office, owner, "task").await.len(), 0);
    let read = office
        .ok(owner, "records/read", json!({"ids":[id(2),id(3),id(4)]}))
        .await;
    assert_eq!(read["records"].as_array().unwrap().len(), 3);
    let undo = json!({"operation_id":Uuid::new_v4(),"id":answer["mark"]});
    assert_eq!(
        office.post(owner, "records/undo", undo).await.1["error"],
        "change_unknown"
    );
}
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erased_words_leave_every_version_and_every_copy() {
    use super::super::native_blocks::files::{opened, upload};
    let (dir, office) = opened().await;
    let Business { owner, admin, .. } = &office.business;
    let word = format!("Z{}", Uuid::new_v4().simple());
    let name = format!("Jo {word}");
    let email = format!("{word}@home.example");
    let contact=office.add(owner,json!({"first_name":"Jo","last_name":word,"emails":[email],"phones":["+420 777 123 456"],"companies":[]})).await;
    let other = office.add(owner, json!({"first_name":"Jo"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    let both = json!([link(&contact), link(&other)]);
    let mention = format!("@[contact:{contact}]");
    let written = format!("1. **Jo** {word} {mention}\n2. {email} and +420 777 123 456");
    let old = format!("Earlier {name}");
    let first = upload(&office, "kept").await;
    let last = upload(&office, word.clone()).await;
    let file_name = format!("{} {name}.pdf", "é".repeat(200));
    let made = office
        .save(
            owner,
            json!([
                {"kind":"note","add":{"text":old,"title":name}},
                {"kind":"task","add":{"title":name,"about":both}},
                {"kind":"file","upload":first,"add":{"name":file_name,"about":both}},
                {"kind":"file","upload":last,"add":{"name":word,"about":[link(&contact)]}},
                {"kind":"note","add":{"text":name,"about":[link(&contact)]}},
                {"kind":"note","add":{"text":name,"about":[link(&contact)]}}
            ]),
        )
        .await;
    let id = |at: usize| made["records"][at]["id"].as_str().unwrap();
    let edit = |saw: &str, want: &str| json!([{"kind":"note","id":id(0),"edit":[{"field":"text","saw":saw,"want":want}]}]);
    let again = format!("{name} {mention}");
    let changed = office.save(owner, edit(&old, &again)).await;
    let joined = office.save(owner, edit(&again, &written)).await;
    assert_eq!(joined["joined"], changed["mark"]);
    let request = saving(edit(&old, &name));
    let reply = office.ok(admin, "records/save", request.clone()).await;
    assert!(reply["records"][0]["conflicts"].is_array(), "{reply}");
    office
        .save(
            owner,
            json!([{"kind":"note","id":id(4),"edit":[{"field":"about","saw":link(&contact)}]}]),
        )
        .await;
    office
        .save(
            owner,
            json!([
                trash("contact", &json!(contact)),
                trash("note", &json!(id(5)))
            ]),
        )
        .await;
    office
        .ok(owner, "records/erase", erasing(json!([contact])))
        .await;
    assert_eq!(places_with(&office, &word).await, Vec::<String>::new());
    let now = office.read(owner, id(0)).await;
    assert_eq!(now["title"], "Removed contact");
    assert_eq!(
        now["text"],
        format!("1. **Removed contact** {mention}\n2. Removed contact and Removed contact")
    );
    assert_eq!(now["mentions"][0]["name"], "Removed contact");
    assert_eq!(office.read(owner, id(1)).await["title"], "Removed contact");
    assert_eq!(
        office.read(owner, id(2)).await["name"],
        format!("{} Removed contact.pdf", "é".repeat(200))
    );
    assert_eq!(office.read(owner, id(4)).await["text"], "Removed contact");
    assert!(office.read(owner, id(5)).await.is_null());
    let before = office
        .ok(owner, "records/read", json!({"ids":[id(0)],"version":1}))
        .await;
    assert_eq!(before["records"][0]["text"], "Earlier Removed contact");
    assert_eq!(
        office.post(admin, "records/save", request).await.1["error"],
        "operation_reused"
    );
    let undo = json!({"operation_id":Uuid::new_v4(),"id":changed["mark"]});
    office.ok(owner, "records/undo", undo).await;
    assert_eq!(
        office.read(owner, id(0)).await["text"],
        "Earlier Removed contact"
    );
    assert_eq!(places_with(&office, &word).await, Vec::<String>::new());
    let folder = dir.path().join(office.business.workspace.to_string());
    assert!(folder.join(first.as_str().unwrap()).exists());
    assert!(!folder.join(last.as_str().unwrap()).exists());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn before_erasing_list_only_passages_and_the_shared_files() {
    use super::super::native_blocks::files::{opened, upload};
    let (_dir, office) = opened().await;
    let Business { owner, admin, .. } = &office.business;
    let a = office
        .add(owner, json!({"first_name":"Ada","last_name":"Lee"}))
        .await;
    let b = office.add(owner, json!({"first_name":"Bea"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    let only = json!([link(&a)]);
    let both = json!([link(&a), link(&b)]);
    let first = upload(&office, "kept").await;
    let last = upload(&office, "gone").await;
    let passage = format!(
        "{}near Ada here @[contact:{a}] {}",
        "ř".repeat(150),
        "🐝".repeat(150)
    );
    let made = office
        .save(
            owner,
            json!([
                {"kind":"note","add":{"text":format!("Secret {} hidden",passage.repeat(51))}},
                {"kind":"task","add":{"title":"Ada","about":only}},
                {"kind":"file","upload":first,"add":{"name":"Shared.pdf","about":both}},
                {"kind":"file","upload":last,"add":{"name":"Private.pdf","about":only}},
                {"kind":"note","add":{"text":"Ada","about":only}}
            ]),
        )
        .await;
    office
        .save(
            owner,
            json!([
                trash("contact", &json!(a)),
                trash("note", &made["records"][4]["id"])
            ]),
        )
        .await;
    let ids = json!({"ids":[a]});
    let editor = joins(&office.db, &office.business, "editor").await;
    assert_eq!(
        office
            .post(&editor, "records/mentions", ids.clone())
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let preview = office.ok(admin, "records/mentions", ids).await;
    assert_eq!(preview["count"], 51);
    assert_eq!(preview["along"], json!({"note":1,"task":1,"file":1}));
    assert_eq!(
        preview["shared"],
        json!([{"id":made["records"][2]["id"],"name":"Shared.pdf"}])
    );
    let results = preview["mentions"].as_array().unwrap();
    assert_eq!(results.len(), 50);
    for one in results {
        let text = one["text"].as_str().unwrap();
        assert!(
            text.contains("near Ada here") && text.chars().count() <= 180,
            "{one}"
        );
        assert!(!text.contains("@[") && !text.contains("Secret") && !text.contains("hidden"));
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_namesake_and_a_deal_in_the_trash_are_still_other_records() {
    use super::super::native_blocks::{
        deals,
        files::{opened, upload},
    };
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let name = json!({"first_name":"Jo","last_name":"Lee","emails":["jo@example.test"]});
    let a = office.add(owner, name).await;
    let b = office
        .add(owner, json!({"first_name":"Jo","last_name":"Lee"}))
        .await;
    let deal = deals::add(&office, json!({"name":"New","contacts":[{"id":a}]})).await;
    let about = json!([{"kind":"contact","id":a},{"kind":"deal","id":deal}]);
    let first = upload(&office, "kept").await;
    let second = upload(&office, "mail").await;
    let text = format!("- **Jo Lee** {} @[contact:{b}]", "ø".repeat(49937));
    let made=office.save(owner,json!([
        {"kind":"note","add":{"text":text,"about":about}},
        {"kind":"note","add":{"text":format!("Jo Lee @[contact:{b}]")}},
        {"kind":"task","add":{"title":format!("Jo Lee {}","ø".repeat(393)),"about":about}},
        {"kind":"file","upload":first,"add":{"name":format!("Jo Lee {}.pdf","ø".repeat(244)),"about":about}},
        {"kind":"file","upload":second,"add":{"name":"jo@example.test.pdf","about":about}}
    ])).await;
    let id = |at: usize| made["records"][at]["id"].as_str().unwrap();
    office
        .save(
            owner,
            json!([trash("contact", &json!(a)), trash("deal", &json!(deal))]),
        )
        .await;
    office.ok(owner, "records/erase", erasing(json!([a]))).await;
    let note = office.read(owner, id(0)).await;
    let body = note["text"].as_str().unwrap();
    assert!(
        body.starts_with("- **Removed contact**") && body.ends_with(&format!("@[contact:{b}]"))
    );
    assert!(body.chars().count() <= 50000);
    assert_eq!(note["about"][0]["id"], deal);
    assert_eq!(note["mentions"][0]["name"], "Jo Lee");
    assert_eq!(
        office.read(owner, id(1)).await["text"],
        format!("Jo Lee @[contact:{b}]")
    );
    assert_eq!(
        office.read(owner, id(2)).await["title"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        400
    );
    let file = office.read(owner, id(3)).await;
    let name = file["name"].as_str().unwrap();
    assert_eq!(name.rsplit_once('.').unwrap().1, "pdf");
    assert_eq!(name.chars().count(), 255);
    assert_eq!(
        office.read(owner, id(4)).await["name"],
        "Removed contact.pdf"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_disputed_mention_that_never_reached_the_note_also_goes() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let word = format!("Z{}", Uuid::new_v4().simple());
    let contact = office
        .add(owner, json!({"first_name":"Ada","last_name":word}))
        .await;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"First"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let edit = |want: &str| json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":"First","want":want}]}]);
    office.save(owner, edit("Saved")).await;
    let request = saving(edit(&format!("Ada {word} @[contact:{contact}]")));
    let reply = office.ok(admin, "records/save", request.clone()).await;
    assert!(reply["records"][0]["conflicts"].is_array());
    assert_eq!(office.read(owner, id).await["text"], "Saved");
    office
        .save(owner, json!([trash("contact", &json!(contact))]))
        .await;
    office
        .ok(owner, "records/erase", erasing(json!([contact])))
        .await;
    assert_eq!(places_with(&office, &word).await, Vec::<String>::new());
    assert_eq!(
        office.post(admin, "records/save", request).await.1["error"],
        "operation_reused"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_erase_takes_only_what_somebody_was_shown() {
    use super::super::native_blocks::files::{opened, upload};
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let a = office.add(owner, json!({"first_name":"Ada"})).await;
    let b = office.add(owner, json!({"first_name":"Cy"})).await;
    let only = json!([{"kind":"contact","id":a}]);
    let both = json!([{"kind":"contact","id":a},{"kind":"contact","id":b}]);
    let content = upload(&office, "offer").await;
    let made = office
        .save(
            owner,
            json!([
                {"kind":"note","add":{"text":"First","about":only}},
                {"kind":"note","add":{"text":"Second","about":both}},
                {"kind":"file","upload":content,"add":{"name":"Offer.pdf","about":both}}
            ]),
        )
        .await;
    office
        .save(owner, json!([trash("contact", &json!(a))]))
        .await;
    let look = || async {
        let seen = office
            .ok(owner, "records/mentions", json!({"ids":[a]}))
            .await;
        seen["goes"].clone()
    };
    let erase = |saw: serde_json::Value| {
        let mut input = erasing(json!([a]));
        input["saw"] = saw;
        input
    };
    let first = look().await;
    // One more note is only about them, then the shared file is, and then nothing of both is new.
    let (second, file) = (&made["records"][1]["id"], &made["records"][2]["id"]);
    for (kind, id) in [("note", second), ("file", file)] {
        let seen = look().await;
        office
            .save(
                owner,
                json!([{"kind":kind,"id":id,"edit":[
                    {"field":"about","saw":{"kind":"contact","id":b},"want":null}]}]),
            )
            .await;
        let (status, answer) = office.post(owner, "records/erase", erase(seen)).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(answer["problems"][0]["reason"], "changed", "{answer}");
        assert!(office.read(owner, &a).await["trashed_at"].is_string());
        assert_eq!(office.read(owner, id.as_str().unwrap()).await["id"], *id);
    }
    let (_, old) = office.post(owner, "records/erase", erase(first)).await;
    assert_eq!(old["problems"][0]["reason"], "changed");
    let request = erase(look().await);
    let done = office.ok(owner, "records/erase", request.clone()).await;
    // Whoever lost the answer hears the same again, although nothing of the list is there.
    assert_eq!(office.ok(owner, "records/erase", request).await, done);
    // One that a colleague brought back is refused as that and not as another list.
    office
        .save(owner, json!([trash("contact", &json!(b))]))
        .await;
    office
        .save(owner, json!([{"kind":"contact","id":b,"trash":false}]))
        .await;
    let mut back = erasing(json!([b]));
    back["saw"] = "another".into();
    let (_, back) = office.post(owner, "records/erase", back).await;
    assert_eq!(back["problems"][0]["reason"], "not_trashed");
}
