//! The history keeps one version for a stretch, but every save still has an answer.
use super::super::super::records::saving;
use super::{Office, undo};
use serde_json::{Value, json};

fn edit(id: &str, saw: &str, want: &str) -> Value {
    json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":saw,"want":want}]}])
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_first_stretch_goes_to_the_trash_with_all_its_words() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let about = json!([{"kind":"contact","id":contact}]);
    let first = office
        .save(
            owner,
            json!([{"kind":"note","add":{"text":"T","about":about}}]),
        )
        .await;
    let id = first["records"][0]["id"].as_str().unwrap();
    let request = saving(edit(id, "T", "The"));
    let middle = office.ok(owner, "records/save", request.clone()).await;
    let last = office.save(owner, edit(id, "The", "The end")).await;
    let history = office.history(owner, id).await;
    assert_eq!(history.len(), 1, "{history:?}");
    assert_eq!(history[0]["what"], "added");
    assert_eq!(history[0]["version"], 3);
    assert_eq!(middle["joined"], first["mark"]);
    assert_eq!(last["joined"], first["mark"]);
    assert_eq!(office.ok(owner, "records/save", request).await, middle);
    let recent = office.ok(owner, "records/history", json!({})).await;
    assert_eq!(recent["entries"].as_array().unwrap().len(), 2);
    let back = undo(&office, owner, &middle["mark"]).await;
    assert_eq!(
        back["stretch"],
        "This took back a stretch of 3 saves, which began with the note itself. The note is in \
         the trash. To bring it back, undo this undo or restore it."
    );
    let gone = office.read(owner, id).await;
    assert!(gone["trashed_at"].is_string(), "{gone}");
    assert_eq!(gone["text"], "The end");
    let links = gone["about"].as_array().unwrap();
    assert_eq!(links.len(), 1);
    assert_eq!(links[0]["id"], contact);
    assert_eq!(undo(&office, owner, &first["mark"]).await["changes"], 0);
    undo(&office, owner, &back["undo"]).await;
    assert!(office.read(owner, id).await["trashed_at"].is_null());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_compares_lines_in_both_directions() {
    let office = Office::open().await;
    let (writer, other) = (&office.business.owner, &office.business.admin);
    let add = office
        .save(other, json!([{"kind":"note","add":{"text":"a\nb\nc"}}]))
        .await;
    let id = add["records"][0]["id"].as_str().unwrap();
    let first = office.save(writer, edit(id, "a\nb\nc", "A\nb\nc")).await;
    office.save(writer, edit(id, "A\nb\nc", "A\nB\nc")).await;
    office.save(other, edit(id, "A\nB\nc", "A\nnew\nC")).await;
    let back = undo(&office, writer, &first["mark"]).await;
    assert_eq!(office.read(writer, id).await["text"], "a\nnew\nC");
    assert_eq!(back["stayed_count"], 1, "{back}");
    office.save(other, edit(id, "a\nnew\nC", "a\nnew\nD")).await;
    undo(&office, writer, &back["undo"]).await;
    assert_eq!(office.read(writer, id).await["text"], "A\nnew\nD");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stretch_ends_at_ten_minutes_or_one_hour() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let add = office
        .save(owner, json!([{"kind":"note","add":{"text":"0"}}]))
        .await;
    let id = add["records"][0]["id"].as_str().unwrap();
    let mut start = add["mark"].clone();
    for (i, pause) in [9, 10, 9, 9, 9, 9, 9, 9, 5, 1].into_iter().enumerate() {
        office.wait(pause).await;
        let next = office
            .save(owner, edit(id, &i.to_string(), &(i + 1).to_string()))
            .await;
        if i == 1 || i == 9 {
            assert!(next["joined"].is_null(), "{i}: {next}");
            start = next["mark"].clone();
        } else {
            assert_eq!(next["joined"], start, "{i}");
        }
    }
    let history = office.history(owner, id).await;
    assert_eq!(history.len(), 3);
    for (version, word) in [(2, "1"), (10, "9"), (11, "10")] {
        let read = office
            .ok(owner, "records/read", json!({"ids":[id],"version":version}))
            .await;
        assert_eq!(read["records"][0]["text"], word, "{read}");
        assert_eq!(read["records"][0]["version"], version);
    }
    let lost = office
        .ok(owner, "records/read", json!({"ids":[id],"version":5}))
        .await;
    assert!(lost["records"].as_array().unwrap().is_empty(), "{lost}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_pages_of_one_writer_save_at_once_and_repeat_the_merged_answer() {
    let office = Office::open().await;
    let (writer, other) = (&office.business.owner, &office.business.admin);
    let add = office
        .save(other, json!([{"kind":"note","add":{"text":"a\nb"}}]))
        .await;
    let id = add["records"][0]["id"].as_str().unwrap();
    let a = saving(edit(id, "a\nb", "A\nb"));
    let b = saving(edit(id, "a\nb", "a\nB"));
    let save = async |request: &Value| office.ok(writer, "records/save", request.clone()).await;
    let (first, last) = tokio::join!(save(&a), save(&b));
    assert_eq!(office.read(writer, id).await["text"], "A\nB");
    assert_eq!(office.history(writer, id).await.len(), 2);
    office.save(writer, edit(id, "A\nB", "A\nB\nC")).await;
    assert_eq!(first, save(&a).await);
    assert_eq!(last, save(&b).await);
    undo(&office, writer, &first["mark"]).await;
    assert_eq!(office.read(writer, id).await["text"], "a\nb");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_that_waited_takes_the_whole_stretch_and_redo_keeps_later_lines() {
    use super::super::super::accounts::until_waiting;
    use crate::platform::Write;
    let office = Office::open().await;
    let (writer, other) = (&office.business.owner, &office.business.admin);
    let add = office
        .save(other, json!([{"kind":"note","add":{"text":"a\nb"}}]))
        .await;
    let id = add["records"][0]["id"].as_str().unwrap();
    let first = office.save(writer, edit(id, "a\nb", "A\nb")).await;
    let race = async |mark: &Value, saw: &str, want: &str| {
        let mut held = Write::begin(&office.db).await.unwrap();
        sqlx::query!(
            "SELECT id FROM notes WHERE workspace_id=$1 AND id=$2 FOR NO KEY UPDATE",
            office.business.workspace,
            uuid::Uuid::parse_str(id).unwrap()
        )
        .fetch_one(held.db())
        .await
        .unwrap();
        let write = office.save(writer, edit(id, saw, want));
        let take = async {
            until_waiting(held.db(), 1).await;
            let release = async {
                until_waiting(held.db(), 2).await;
                held.finish().await.unwrap();
            };
            tokio::join!(undo(&office, writer, mark), release).0
        };
        tokio::join!(write, take).1
    };
    let back = race(&first["mark"], "A\nb", "AA\nb").await;
    assert_eq!(office.read(writer, id).await["text"], "a\nb", "{back}");
    race(&back["undo"], "a\nb", "a\nB").await;
    assert_eq!(office.read(writer, id).await["text"], "AA\nB");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn about_between_saves_has_no_intermediate_words_and_is_spared_by_undo() {
    let office = Office::open().await;
    let (writer, other) = (&office.business.owner, &office.business.admin);
    let made = office
        .save(writer, json!([{"kind":"note","add":{"text":"First"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let contact = office.add(writer, json!({"first_name":"Ada"})).await;
    let link = json!({"kind":"contact","id":contact});
    office
        .save(
            other,
            json!([{"kind":"note","id":id,"edit":[{"field":"about","want":link}]}]),
        )
        .await;
    let end = office.save(writer, edit(id, "First", "Last")).await;
    assert_eq!(end["joined"], made["mark"]);
    let old = office
        .ok(writer, "records/read", json!({"ids":[id],"version":2}))
        .await;
    assert!(old["records"].as_array().unwrap().is_empty(), "{old}");
    let kept = undo(&office, writer, &made["mark"]).await;
    assert_eq!(kept["stayed_count"], 1, "{kept}");
    assert!(office.read(writer, id).await["trashed_at"].is_null());
    let after = office.save(writer, edit(id, "Last", "Again")).await;
    assert!(after["joined"].is_null(), "{after}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn mixed_changes_stand_alone_and_a_stretch_keeps_both_fields() {
    let office = Office::open().await;
    let writer = &office.business.owner;
    let contact = office.add(writer, json!({"first_name":"Ada"})).await;
    let made = office
        .save(
            writer,
            json!([{"kind":"note","add":{"title":"First","text":"a"}}]),
        )
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let both = office
        .save(
            writer,
            json!([{"kind":"note","id":id,"edit":[
        {"field":"about","want":{"kind":"contact","id":contact}},
        {"field":"text","saw":"a","want":"b"}]}]),
        )
        .await;
    assert!(both["joined"].is_null());
    let start = office.save(writer, edit(id, "b", "c")).await;
    assert!(start["joined"].is_null());
    let field = json!({"field":"title","saw":"First","want":"Second"});
    let title = office
        .save(writer, json!([{"kind":"note","id":id,"edit":[field]}]))
        .await;
    let end = office.save(writer, edit(id, "c", "d")).await;
    assert_eq!(end["joined"], start["mark"]);
    let batch = office
        .save(
            writer,
            json!([edit(id,"d","e")[0],{"kind":"note","add":{"text":"Another"}}]),
        )
        .await;
    assert!(batch["joined"].is_null());
    let after = office.save(writer, edit(id, "e", "f")).await;
    assert!(after["joined"].is_null());
    let old = office
        .ok(writer, "records/read", json!({"ids":[id],"version":2}))
        .await;
    let before = &old["records"][0];
    assert_eq!(before["title"], "First");
    assert_eq!(before["text"], "b");
    undo(&office, writer, &title["mark"]).await;
    let kept = office.read(writer, id).await;
    assert_eq!(kept["title"], "First");
    assert_eq!(kept["text"], "f");
}
