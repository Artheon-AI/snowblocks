//! Only a direct read of the record gets its text.
use serde_json::json;

use super::super::records::Office;
use super::super::undo::undo;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_open_record_has_the_whole_text() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let text = format!("  {}\nA lighthouse\n", "ř".repeat(200));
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
    assert_eq!(first["excerpt"], format!("  {}", "ř".repeat(158)));
    assert!(first.get("text").is_none());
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
        .save(owner, json!([{"kind":"note","add":{"text":"a\nb"}}]))
        .await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let edit = |saw: &str, want: &str| {
        saving(json!([{"kind":"note","id":id,
        "edit":[{"field":"text","saw":saw,"want":want}]}]))
    };
    office
        .ok(owner, "records/save", edit("a\nb", "saved\nb"))
        .await;
    let other = &office.business.admin;
    let mut replies = Vec::new();
    for want in ["mine\nb", "mine\nnew"] {
        let request = edit("a\nb", want);
        let reply = office.ok(other, "records/save", request.clone()).await;
        assert_eq!(
            reply["records"][0]["conflicts"],
            json!([{"field":"text","line":0,"saw":"a","saved":"saved","want":"mine"}])
        );
        replies.push((request, reply));
    }
    assert_eq!(office.read(owner, id).await["text"], "saved\nnew");
    office
        .ok(owner, "records/save", edit("saved\nnew", "later"))
        .await;
    for (request, reply) in replies {
        assert_eq!(office.ok(other, "records/save", request).await, reply);
    }
    assert_eq!(office.read(owner, id).await["text"], "later");
}
