//! Only a direct read of the record gets its text.
mod all;
mod append;
mod mentions;
mod stretches;
use serde_json::{Value, json};

use super::super::records::Office;
use super::super::undo::undo;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_open_record_has_the_whole_text() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let text = format!("{}\nA lighthouse", "ř".repeat(200));
    let add = json!({"kind":"note","add":{"text":text}});
    let both = office.save(owner, json!([add, add])).await;
    let id = both["records"][0]["id"].as_str().unwrap();
    let read = office.read(owner, id).await;
    assert_eq!(read["text"], text);
    assert_eq!(read["name"], "Untitled");
    assert!(read.get("partial").is_none());
    let list = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"note","search":"lighthouse"}),
        )
        .await;
    assert_eq!(list["count"], 2);
    assert!(!list.to_string().contains("lighthouse"));
    let first = &list["records"][0];
    assert_eq!(first["partial"], true);
    assert_eq!(first["excerpt"], "ř".repeat(160));
    assert!(first.get("text").is_none());
    // Whoever only looks at a line gets the same by its ID.
    let line = json!({"ids":[first["id"]],"short":true});
    let line = office.ok(owner, "records/read", line).await;
    assert_eq!(line["records"][0], *first);
    let changed = office
        .save(
            owner,
            json!([{"kind":"note","id":id,"edit":[
                {"field":"text","saw":text,"want":format!("{} sunset", "s".repeat(250))}
            ]}]),
        )
        .await;
    let history = office.ok(owner, "records/history", json!({"id":id})).await;
    assert_eq!(history["linked"][0]["partial"], true);
    assert_eq!(history["entries"][0]["fields"][0]["field"], "text");
    assert!(!history.to_string().contains("lighthouse"));
    assert!(!history.to_string().contains("sunset"));
    undo(&office, owner, &changed["mark"]).await;
    assert_eq!(office.read(owner, id).await["text"], text);
    office
        .save(owner, json!([{"kind":"note","id":id,"trash":true}]))
        .await;
    let trash = office
        .ok(owner, "records/list", json!({"kind":"note","trash":true}))
        .await;
    assert_eq!(trash["records"][0]["name"], "Untitled");
    assert!(!trash.to_string().contains("lighthouse"));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_limits_count_characters_and_the_whole_set_of_links() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contacts =
        (0..51).map(|at| json!({"kind":"contact","add":{"first_name":format!("Guest {at}")}}));
    let contacts = office.save(owner, contacts.collect()).await;
    let links: Vec<_> = contacts["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| json!({"kind":"contact","id":one["id"]}))
        .collect();
    let text = "ř".repeat(50_000);
    let title = "Ř".repeat(400);
    let note = json!({"kind":"note","add":{"title":title,"text":text,"about":&links[..50]}});
    let task = json!({"kind":"task","add":{"title":title,"about":&links[..50],"owner":null}});
    let both = office.save(owner, json!([note, task])).await;
    let id = both["records"][0]["id"].as_str().unwrap();
    assert_eq!(office.read(owner, id).await["text"], text);
    let task_id = both["records"][1]["id"].as_str().unwrap();
    assert!(office.read(owner, task_id).await["owner"].is_null());
    for (kind, id) in [("note", id), ("task", task_id)] {
        let edit = json!([{"kind":kind,"id":id,"edit":[{"field":"about","want":links[50]}]}]);
        assert_eq!(office.refused(owner, edit).await[0]["reason"], "too_many");
        let add = json!([{"kind":kind,"add":{"title":format!("{title}!")}}]);
        assert_eq!(office.refused(owner, add).await[0]["field"], "title");
    }
    let add = json!([{"kind":"note","add":{"text":format!("{text}!")}}]);
    assert_eq!(office.refused(owner, add).await[0]["field"], "text");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_reads_and_another_workspace_finds_nothing() {
    use super::super::Business;
    use super::super::actions::joins;
    use super::super::records::saving;
    use axum::http::StatusCode;
    use uuid::Uuid;

    let office = Office::open().await;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let other = Business::start(&office.db).await;
    let owner = &office.business.owner;
    for kind in ["task", "note"] {
        let new = json!([{"kind":kind,"add":{"title":"First meeting"}}]);
        let made = office.save(owner, new.clone()).await;
        let id = made["records"][0]["id"].as_str().unwrap();
        assert_eq!(office.read(&viewer, id).await, office.read(owner, id).await);
        for values in [
            new,
            json!([{"kind":kind,"id":id,"edit":[{"field":"title","saw":"First meeting","want":"Next"}]}]),
            json!([{"kind":kind,"id":id,"trash":true}]),
            json!([{"kind":kind,"id":id,"trash":false}]),
        ] {
            let (status, _) = office.post(&viewer, "records/save", saving(values)).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        let take = json!({"operation_id":Uuid::new_v4(),"id":made["mark"]});
        assert_eq!(
            office.post(&viewer, "records/undo", take).await.0,
            StatusCode::FORBIDDEN
        );
        let never = Uuid::new_v4();
        for path in ["records/read", "records/history"] {
            let ask = |id: &str| {
                if path == "records/read" {
                    json!({"ids":[id]})
                } else {
                    json!({"id":id})
                }
            };
            assert_eq!(
                office.post(&other.owner, path, ask(id)).await,
                office
                    .post(&other.owner, path, ask(&never.to_string()))
                    .await
            );
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_run_and_an_undo_link_to_the_note_without_its_text() {
    use super::super::undo::{agent, at_a_terminal};
    let office = Office::open().await;
    let owner = &office.business.owner;
    at_a_terminal(&office, owner).await;
    let text = format!("{} lighthouse", "a".repeat(200));
    let added = agent(&office, owner, json!([{"kind":"note","add":{"text":text}}])).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let more = format!("{text} on the coast");
    let edit = json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":text,"want":more}]}]);
    agent(&office, owner, edit).await;
    let run = &office.history(owner, id).await[0]["run"];
    let summary = office.ok(owner, "records/run", json!({"run":run})).await;
    assert!(summary["records"][0]["id"].is_string());
    assert!(!summary.to_string().contains("lighthouse"));
    let list = office
        .ok(owner, "records/list", json!({"kind":"note","runs":true}))
        .await;
    assert!(!list.to_string().contains("lighthouse"));
    let edit = json!([{"kind":"note","id":id,"edit":[{"field":"title","want":"First meeting"}]}]);
    office.save(&office.business.admin, edit).await;
    let left = undo(&office, owner, &added["mark"]).await;
    assert_eq!(left["stayed_count"], 1, "{left}");
    assert_eq!(left["linked"][0]["partial"], true, "{left}");
    assert!(!left.to_string().contains("lighthouse"));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_people_race_to_change_different_lines() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let added = office
        .save(owner, json!([{"kind":"note","add":{"text":"a0\nb0"}}]))
        .await;
    let id = added["records"][0]["id"].as_str().unwrap();
    for round in 0..100 {
        let next = round + 1;
        let edit = |a, b| {
            json!([{"kind":"note","id":id,"edit":[{
                "field":"text","saw":format!("a{round}\nb{round}"),"want":format!("a{a}\nb{b}")
            }]}])
        };
        tokio::join!(
            office.save(owner, edit(next, round)),
            office.save(admin, edit(round, next))
        );
        assert_eq!(
            office.read(owner, id).await["text"],
            format!("a{next}\nb{next}")
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_disputed_line_stays_saved_and_a_retry_gets_the_same_answer() {
    use super::super::records::saving;
    let office = Office::open().await;
    let owner = &office.business.owner;
    let added = office
        .save(owner, json!([{"kind":"note","add":{"text":"top\na\nb"}}]))
        .await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let edit = |saw: &str, want: &str| {
        saving(json!([{"kind":"note","id":id,
        "edit":[{"field":"text","saw":saw,"want":want}]}]))
    };
    office
        .ok(
            owner,
            "records/save",
            edit("top\na\nb", "zero\ntop\nsaved\nb"),
        )
        .await;
    let other = &office.business.admin;
    let mut replies = Vec::new();
    for want in ["top\nmine\nb", "top\nmine\nnew"] {
        let request = edit("top\na\nb", want);
        let reply = office.ok(other, "records/save", request.clone()).await;
        assert_eq!(
            reply["records"][0]["conflicts"],
            json!([{"field":"text","line":2,"want_line":1,"saw":"a","saved":"saved","want":"mine"}])
        );
        replies.push((request, reply));
    }
    assert_eq!(
        office.read(owner, id).await["text"],
        "zero\ntop\nsaved\nnew"
    );
    office
        .ok(
            owner,
            "records/save",
            edit("zero\ntop\nsaved\nnew", "later"),
        )
        .await;
    for (request, reply) in replies {
        assert_eq!(office.ok(other, "records/save", request).await, reply);
    }
    assert_eq!(office.read(owner, id).await["text"], "later");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_words_follow_a_mention_in_lists_search_reads_and_history() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Linnea"})).await;
    let mention = format!("@[contact:{contact}]");
    let text = format!("# **Meeting**\r\n\r\n[ ] [with](example.org) {mention}");
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":text}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let canonical = format!("## **Meeting**\n\n- [ ] [with](https://example.org) {mention}");
    assert_eq!(office.read(owner, id).await["text"], canonical);
    let list = async |word: &str| {
        office
            .ok(owner, "records/list", json!({"kind":"note","search":word}))
            .await
    };
    for excluded in [&contact[..8], "**", "example.org", "@[contact"] {
        assert_eq!(list(excluded).await["count"], 0, "{excluded}");
    }
    assert_eq!(
        list("Linnea").await["records"][0]["excerpt"],
        "Meeting. with Linnea"
    );
    for (word, count) in [("**", 0), (&contact[..8], 0), ("Linnea", 1)] {
        let hits = office
            .ok(
                owner,
                "records/hits",
                json!({"kind":"note","shown":["text"],"search":word}),
            )
            .await;
        assert_eq!(hits["count"], count, "{word}");
    }
    office.wait(10).await;
    let more = format!("{canonical} now");
    office
        .save(
            owner,
            json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":canonical,"want":more}]}]),
        )
        .await;
    office.save(owner,json!([{"kind":"contact","id":contact,"edit":[{"field":"first_name","saw":"Linnea","want":"Marigold"}]}])).await;
    assert_eq!(list("Linnea").await["count"], 0);
    assert_eq!(
        list("Marigold").await["records"][0]["excerpt"],
        "Meeting. with Marigold now"
    );
    assert_eq!(
        office.read(owner, id).await["mentions"],
        json!([{"kind":"contact","id":contact,"name":"Marigold"}])
    );
    let history = office.history(owner, id).await;
    assert_eq!(
        history[0]["fields"][0]["before"]["excerpt"],
        "Meeting. with Marigold"
    );
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    let mention = &office.read(owner, id).await["mentions"][0];
    assert_eq!(mention["name"], "Marigold");
    assert!(mention["trashed_at"].is_string());
    assert_eq!(
        list("Marigold").await["records"][0]["excerpt"],
        "Meeting. with Marigold now"
    );
    office
        .ok(
            owner,
            "records/erase",
            json!({"operation_id":uuid::Uuid::new_v4(),"ids":[contact]}),
        )
        .await;
    assert_eq!(list("Marigold").await["count"], 0);
    assert_eq!(
        list("meeting").await["records"][0]["excerpt"],
        "Meeting. with Removed contact now"
    );
    assert_eq!(
        office.read(owner, id).await["mentions"],
        json!([{"kind":"contact","id":contact,"name":"Removed contact"}])
    );
    assert!(
        !serde_json::to_string(&office.history(owner, id).await)
            .unwrap()
            .contains("Marigold")
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn fifty_long_notes_send_only_their_first_words() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let text = format!("{}hidden", "a".repeat(49_994));
    let note = json!({"kind":"note","add":{"text":text}});
    // A save has two seconds, and without optimization the server reads a long text slowly.
    for _ in 0..25 {
        office.save(owner, vec![note.clone(); 2].into()).await;
    }
    let page = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"note","search":"hidden"}),
        )
        .await;
    assert_eq!(page["records"].as_array().unwrap().len(), 50);
    assert!(!page.to_string().contains("hidden"));
    assert!(page.to_string().len() < 50_000);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn mentions_never_lookup_names_from_another_workspace() {
    let office = Office::open().await;
    let other = super::super::Business::start(&office.db).await;
    let owner = &office.business.owner;
    let id = office
        .add(&other.owner, json!({"first_name":"Somewhereelse"}))
        .await;
    let text = format!("@[contact:{id}] @[member:{}]", other.owner.account);
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":text}}]))
        .await;
    let note = made["records"][0]["id"].as_str().unwrap();
    let read = office.read(owner, note).await;
    assert!(read.get("mentions").is_none(), "{read}");
    assert_eq!(read["text"], text.replace('@', "\\@"));
    let list = office
        .ok(owner, "records/list", json!({"kind":"note"}))
        .await;
    assert_eq!(list["records"][0]["excerpt"], text);
    let list = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"note","search":"Somewhereelse"}),
        )
        .await;
    assert_eq!(list["count"], 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_erased_document_leaves_no_lines_in_a_repeated_answer() {
    use super::super::records::saving;
    let office = Office::open().await;
    let owner = &office.business.owner;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"saved"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let edit = |want: &str| {
        saving(
            json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":"before","want":want}]}]),
        )
    };
    let request = edit("disputed");
    let reply = office.ok(owner, "records/save", request.clone()).await;
    assert_eq!(reply["records"][0]["conflicts"][0]["want"], "disputed");
    let mut different = edit("other");
    different["operation_id"] = request["operation_id"].clone();
    for (who, body) in [
        (owner, different),
        (&office.business.admin, request.clone()),
    ] {
        assert_eq!(
            office.post(who, "records/save", body).await.1["error"],
            "operation_reused"
        );
    }
    office
        .save(owner, json!([{"kind":"note","id":id,"trash":true}]))
        .await;
    office
        .ok(
            owner,
            "records/erase",
            json!({"operation_id":uuid::Uuid::new_v4(),"ids":[id]}),
        )
        .await;
    assert_eq!(
        office.post(owner, "records/save", request).await.1["error"],
        "operation_reused"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn remembering_a_conflict_does_not_keep_a_temporary_claim() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Tess"})).await;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"saved"}}]))
        .await;
    let id = &made["records"][0]["id"];
    let email = "shared@x.example";
    let saved = office
        .save(
            owner,
            json!([
                {"kind":"note","id":id,"edit":[{"field":"text","saw":"first","want":"mine"}]},
                {"kind":"contact","id":contact,"edit":[{"field":"emails","saw":email,"want":null}]}
            ]),
        )
        .await;
    assert!(saved["revision"].is_null());
    assert_eq!(saved["records"][0]["conflicts"][0]["want"], "mine");
    assert!(
        office.read(owner, &contact).await["emails"]
            .as_array()
            .is_none_or(Vec::is_empty)
    );
    office.add(owner, json!({"emails":[email]})).await;
}

/// How many notes stand with a record, the names of them in the order of their titles, and the
/// kinds that can change that.
async fn around(office: &Office, who: &super::super::Person, id: &Value) -> (i64, Vec<String>) {
    let list = json!({"kind":"note","sort":[{"field":"title"}],
        "where":[{"field":"around","is":"is","value":id}]});
    let list = office.ok(who, "records/list", list).await;
    let depends = list["depends_on"].as_array().unwrap();
    for kind in ["company", "contact", "deal", "note"] {
        assert!(depends.contains(&json!(kind)), "{depends:?}");
    }
    let names = list["records"].as_array().unwrap().iter();
    let names = names.map(|one| one["name"].as_str().unwrap().to_owned());
    (list["count"].as_i64().unwrap(), names.collect())
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_has_the_notes_of_its_contacts_and_deals_once_each() {
    use super::super::actions::joins;
    use super::super::undo::undo;

    let office = Office::open().await;
    let owner = &office.business.owner;
    let viewer = &joins(&office.db, &office.business, "viewer").await;
    let made = office
        .save(owner, json!([{"kind":"company","add":{"name":"Lind"}},{"kind":"company","add":{"name":"Berg"}}]))
        .await;
    let (company, other) = (&made["records"][0]["id"], &made["records"][1]["id"]);
    let at = |id| json!([{ "id": id }]);
    let made = office
        .save(
            owner,
            json!([
                {"kind":"contact","add":{"first_name":"Nora","companies":at(company)}},
                {"kind":"contact","add":{"first_name":"Emil","companies":at(other)}},
                {"kind":"deal","add":{"name":"Harbour","company":company}},
            ]),
        )
        .await;
    let [nora, emil, deal] = [0, 1, 2].map(|at| &made["records"][at]["id"]);
    let link = |kind: &str, id: &Value| json!({"kind":kind,"id":id});
    let note =
        |title: &str, about: Value| json!({"kind":"note","add":{"title":title,"about":about}});
    office
        .save(
            owner,
            json!([
                note(
                    "1 all",
                    json!([
                        link("company", company),
                        link("contact", nora),
                        link("deal", deal)
                    ])
                ),
                note("2 nora", json!([link("contact", nora)])),
                note("3 deal", json!([link("deal", deal)])),
                note("4 emil", json!([link("contact", emil)])),
                note("5 nobody", json!([])),
                note("6 gone", json!([link("company", company)])),
            ]),
        )
        .await;
    let gone = around(&office, owner, company).await;
    assert_eq!(gone.0, 4, "{gone:?}");
    let trash = |kind: &str, id: &Value, trash: bool| json!([{"kind":kind,"id":id,"trash":trash}]);
    let found = json!({"kind":"note","search":"gone"});
    let found = office.ok(owner, "records/list", found).await;
    office
        .save(owner, trash("note", &found["records"][0]["id"], true))
        .await;
    for who in [owner, viewer] {
        let all = ["1 all", "2 nora", "3 deal"].map(str::to_owned).to_vec();
        assert_eq!(around(&office, who, company).await, (3, all));
        // Nobody else gathers: a contact and a deal have what is about themselves.
        let own = ["1 all", "2 nora"].map(str::to_owned).to_vec();
        assert_eq!(around(&office, who, nora).await, (2, own));
        let own = ["1 all", "3 deal"].map(str::to_owned).to_vec();
        assert_eq!(around(&office, who, deal).await, (2, own));
    }
    // What is reached only through a record in the trash goes along, and comes back with it.
    let deleted = office.save(owner, trash("contact", nora, true)).await;
    let left = ["1 all", "3 deal"].map(str::to_owned).to_vec();
    assert_eq!(around(&office, owner, company).await, (2, left));
    undo(&office, owner, &deleted["mark"]).await;
    assert_eq!(around(&office, owner, company).await.0, 3);
    // Whoever moves to another company takes theirs along.
    let moves = json!([{"kind":"contact","id":nora,"edit":[
        {"field":"companies","saw":{"id":company}}, {"field":"companies","want":{"id":other}}]}]);
    office.save(owner, moves).await;
    assert_eq!(around(&office, owner, company).await.0, 2);
    let other = around(&office, owner, other).await;
    let theirs = ["1 all", "2 nora", "4 emil"].map(str::to_owned).to_vec();
    assert_eq!(other, (3, theirs));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_note_that_nobody_wrote_in_is_refused_and_one_emptied_later_stays() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let about = json!([{"kind":"contact","id":contact}]);
    for add in [
        json!({"about":about}),
        json!({"title":" ","text":"\n","about":about}),
    ] {
        let refused = office
            .refused(owner, json!([{"kind":"note","add":add}]))
            .await;
        assert_eq!(refused[0]["reason"], "invalid", "{refused:?}");
        assert_eq!(refused[0]["field"], "text");
    }
    let made = office
        .save(
            owner,
            json!([{"kind":"note","add":{"text":"a","about":about}}]),
        )
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let edit = json!([{"field":"text","saw":"a","want":null}]);
    office
        .save(owner, json!([{"kind":"note","id":id,"edit":edit}]))
        .await;
    assert_eq!(office.read(owner, id).await["version"], 2);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_name_of_a_change_or_a_run_is_no_name_for_a_record() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"a"}}]))
        .await;
    let undone = undo(&office, owner, &made["mark"]).await;
    for taken in [&made["mark"], &undone["undo"]] {
        let add = json!([{"kind":"note","id":taken,"add":{"text":"b"}}]);
        let refused = office.refused(owner, add).await;
        assert_eq!(refused[0]["reason"], "used", "{refused:?}");
    }
}
