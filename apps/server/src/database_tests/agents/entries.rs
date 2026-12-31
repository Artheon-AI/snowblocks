//! The shared commands and the tools use the same names, access and history.
use serde_json::{Value, json};

use super::door::Door;
use super::records::in_a_terminal;
use super::work::{agent, call};
use crate::database_tests::Business;
use crate::database_tests::actions::{Server, joins};

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_task_and_a_note_in_a_terminal_and_through_an_agent() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;
    let deal = typed(&[
        "record",
        "add",
        "deal",
        "name=Pilot",
        "new_contact=Ada West",
    ])
    .await;
    assert!(deal["change"].is_string(), "{deal}");
    for (kind, title) in [("task", "Call Ada"), ("note", "First meeting")] {
        let added = typed(&[
            "record",
            "add",
            kind,
            title,
            "about=Pilot",
            "about=Ada West",
        ])
        .await;
        assert!(added["change"].is_string(), "{added}");
        let record = &added["records"][0];
        let id = record["id"].as_str().unwrap();
        assert_eq!(record["about"].as_array().unwrap().len(), 2);
        let given = json!({"kind":kind,"search":"Pilot"});
        let found = tool("record_list", given).await;
        assert_eq!(found["records"][0]["id"], id, "{found}");
        let edit = json!({"records":[{"id":title,"version":1,"set":{"title":"Follow up"}}]});
        let changed = tool("record_edit", edit).await;
        assert!(changed["change"].is_string(), "{changed}");
        assert_eq!(changed["records"][0]["name"], "Follow up");
        let shown = typed(&["record", "show", "Follow up"]).await;
        assert_eq!(shown["record"]["id"], id, "{shown}");
        let taken = tool("record_undo", json!({"id":changed["change"]})).await;
        assert_eq!(taken["changes"], 1, "{taken}");
        assert_eq!(taken["left"], 0);
        let ids = json!({"records":[id]});
        assert!(tool("record_remove", ids).await["change"].is_string());
        assert!(typed(&["record", "restore", id]).await["change"].is_string());
        let history = tool("record_history", json!({"record":title})).await;
        assert_eq!(history["entries"][0]["what"], "restored", "{history}");
        let new = json!({"kind":kind,"records":[{"title":title,"about":["Pilot","Ada West"]}]});
        let same = tool("record_add", new).await;
        assert!(same["change"].is_string(), "{same}");
        assert!(same["records"][0].get("similar").is_none());
        let found = tool("record_show", json!({"record":title})).await;
        assert_eq!(found["error"], "ambiguous_name", "{found}");
        assert_eq!(found["choices"].as_array().unwrap().len(), 2);
    }
    let close = typed(&["record", "show", "First meting"]).await;
    assert_eq!(close["error"], "no_record", "{close}");
    assert!(
        close["choices"].to_string().contains("First meeting"),
        "{close}"
    );
    let file = tool(
        "record_add",
        json!({"kind":"file","records":[{"name":"Offer.pdf"}]}),
    )
    .await;
    assert_eq!(file["error"], "upload_required");
    assert!(
        file["next"].as_str().unwrap().contains("file add"),
        "{file}"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_and_their_agent_see_entries_but_cannot_change_them() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let mine = agent(&door, &business.owner).await;
    let reader = joins(&door.db, &business, "viewer").await;
    let reads = agent(&door, &reader).await;
    for kind in ["task", "note"] {
        let add = json!({"kind":kind,"records":[{"title":"Visit"}]});
        let (added, failed) = call(&door, &mine, "record_add", add.clone()).await;
        assert!(!failed, "{added}");
        let id = &added["records"][0]["id"];
        let (seen, failed) = call(&door, &reads, "record_show", json!({"record":id})).await;
        assert!(!failed, "{seen}");
        let edit = json!({"records":[{"id":id,"version":1,"set":{"title":"Visit later"}}]});
        for (tool, given) in [
            ("record_add", add),
            ("record_edit", edit),
            ("record_remove", json!({ "records": [id] })),
            ("record_restore", json!({ "records": [id] })),
            ("record_undo", json!({ "id": added["change"] })),
        ] {
            let (refused, failed) = call(&door, &reads, tool, given).await;
            assert!(failed && refused["error"].is_string(), "{tool}: {refused}");
        }
        let (after, _) = call(&door, &reads, "record_show", json!({"record":id})).await;
        assert_eq!(after, seen);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_replaces_only_the_lines_it_read_and_tools_take_literal_text() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let mine = agent(&door, &business.owner).await;
    let tool = async |tool: &str, given: Value| call(&door, &mine, tool, given).await.0;
    let text = "@notes.md\n| <script> |\n| --- |";
    let add = tool(
        "record_add",
        json!({"kind":"note","records":[{"text":text}]}),
    )
    .await;
    let id = add["records"][0]["id"].as_str().unwrap();
    let show = async || tool("record_show", json!({"record":id})).await["record"].clone();
    assert_eq!(show().await["text"], text);
    let edit = async |version: Value, text: &str| {
        let mut one = json!({"id":id,"set":{"text":text}});
        if !version.is_null() {
            one["version"] = version;
        }
        tool("record_edit", json!({"records":[one]})).await
    };
    let refused = edit(Value::Null, "gone").await;
    assert_eq!(refused["error"], "no_version", "{refused}");
    assert_eq!(show().await["text"], text);
    edit(1.into(), "first\n| <script> |\n| --- |").await;
    let answer = edit(1.into(), "next\n| letters |\n| --- |").await;
    assert_eq!(
        answer["records"][0]["conflicts"][0]["want"], "next",
        "{answer}"
    );
    assert_eq!(show().await["text"], "first\n| letters |\n| --- |");
    // Only spaces and tabs are empty in a document.
    edit(3.into(), "\u{a0}").await;
    assert_eq!(show().await["text"], "\u{a0}");
}
