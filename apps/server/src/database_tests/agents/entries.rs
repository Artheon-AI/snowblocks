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
        file["next"].as_str().unwrap().contains("file_add"),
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
async fn a_task_for_a_viewer_is_refused_with_those_who_can_have_it() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    joins(&door.db, &business, "viewer").await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let team = typed(&["member", "list"]).await;
    let named = |role: &str| {
        let mut team = team["members"].as_array().unwrap().iter();
        let one = team.find(|one| one["role"] == role).unwrap();
        one["username"].as_str().unwrap().to_owned()
    };
    let reader = named("viewer");
    let to_them = format!("owner={reader}");
    let added = typed(&["record", "add", "task", "Call"]).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let edit = json!({"records":[{"id":id,"version":1,"set":{"owner":reader}}]});
    let (asked, _) = call(&door, &theirs, "record_edit", edit).await;
    let next = asked["next"].as_str().unwrap_or_default();
    assert!(next.starts_with("Choose somebody who can edit."), "{asked}");
    for refused in [
        typed(&["record", "add", "task", "Write", &to_them]).await,
        typed(&["record", "edit", id, &to_them]).await,
        asked,
    ] {
        assert_eq!(
            refused["message"], "A Viewer cannot be given this, so nothing was saved.",
            "{refused}"
        );
        let mut offered: Vec<_> = refused["choices"]
            .as_array()
            .unwrap()
            .iter()
            .map(|one| one["name"].as_str().unwrap().to_owned())
            .collect();
        offered.sort();
        let mut can = vec![named("owner"), named("admin")];
        can.sort();
        assert_eq!(offered, can, "{refused}");
    }
    // A list still finds the tasks of everybody, and a contact can be theirs.
    let found = typed(&[
        "record",
        "list",
        "task",
        "--where",
        &format!("owner is {reader}"),
    ])
    .await;
    assert_eq!(found["records"], json!([]), "{found}");
    let contact = typed(&["record", "add", "contact", "name=Ira", &to_them]).await;
    assert!(contact["change"].is_string(), "{contact}");
    let fields = typed(&["record", "fields", "task"]).await;
    let owner = fields["fields"].as_array().unwrap().iter();
    let owner = owner.clone().find(|one| one["field"] == "owner").unwrap();
    assert!(
        owner["about"].as_str().unwrap().contains("who can edit"),
        "{owner}"
    );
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

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn tasks_finished_by_name_or_id_report_the_last_step_once() {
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
    let id = &deal["records"][0]["id"];
    let task = typed(&[
        "record",
        "add",
        "task",
        "Send proposal",
        "due=friday",
        "about=Pilot",
    ])
    .await;
    let day = &task["records"][0]["due"];
    assert!(day.is_string(), "{task}");
    let other = tool(
        "record_add",
        json!({"kind":"task","records":[{"title":"Call","about":["Pilot"],"due":"tomorrow"}]}),
    )
    .await;
    let second = &other["records"][0]["id"];
    let list = typed(&[
        "record",
        "list",
        "task",
        "--where",
        "due is before today",
        "--where",
        "finished is empty",
    ])
    .await;
    assert_eq!(list["count"], 0, "{list}");
    assert!(list["for_day"].is_string());
    let refused = typed(&["record", "edit", "Send proposal", "finished_at=today"]).await;
    assert_eq!(refused["error"], "read_only", "{refused}");
    let refused = tool(
        "record_edit",
        json!({"records":[{"id":"Send proposal","set":{"finished_by":"nora"}}]}),
    )
    .await;
    assert!(
        refused["next"]
            .as_str()
            .is_some_and(|s| s.contains("task_finish")),
        "{refused}"
    );
    let done = tool("task_finish", json!({"tasks":["Send proposal",second]})).await;
    assert_eq!(done["without_next_step"][0]["id"], *id, "{done}");
    assert_eq!(done["without_next_step"][0]["name"], "Pilot");
    assert_eq!(done["without_next_step"].as_array().unwrap().len(), 1);
    let reopened = typed(&["task", "reopen", "Send proposal"]).await;
    assert!(reopened["change"].is_string(), "{reopened}");
    let deals = tool(
        "record_list",
        json!({"kind":"deal","where":["next_step is filled in"]}),
    )
    .await;
    assert_eq!(
        deals["records"][0]["next_step"]["name"], "Send proposal",
        "{deals}"
    );
    let done = typed(&["task", "finish", "Send proposal"]).await;
    assert_eq!(done["without_next_step"][0]["id"], *id, "{done}");
    let opened = tool("task_reopen", json!({"tasks":["Send proposal"]})).await;
    assert!(opened["change"].is_string(), "{opened}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn finishing_tasks_does_not_disclose_a_task_or_deal_of_another_workspace() {
    let door = Door::open().await;
    let here = Business::start(&door.db).await;
    let there = Business::start(&door.db).await;
    let foreign = agent(&door, &there.owner).await;
    let mine = agent(&door, &here.owner).await;
    let viewer = joins(&door.db, &here, "viewer").await;
    let reads = agent(&door, &viewer).await;
    let (task, failed) = call(
        &door,
        &foreign,
        "record_add",
        json!({"kind":"task","records":[{"title":"Private"}]}),
    )
    .await;
    assert!(!failed, "{task}");
    let other = &task["records"][0]["id"];
    let absent = serde_json::to_value(uuid::Uuid::new_v4()).unwrap();
    let (own, failed) = call(
        &door,
        &mine,
        "record_add",
        json!({"kind":"task","records":[{"title":"Visit"}]}),
    )
    .await;
    assert!(!failed, "{own}");
    for tool in ["task_finish", "task_reopen"] {
        let refused = call(
            &door,
            &reads,
            tool,
            json!({"tasks":[own["records"][0]["id"]]}),
        )
        .await;
        assert!(refused.1, "{refused:?}");
        let hidden = call(&door, &mine, tool, json!({"tasks":[other]})).await;
        let missing = call(&door, &mine, tool, json!({"tasks":[absent]})).await;
        assert!(missing.1);
        assert_eq!(hidden, missing);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn paused_closed_and_trashed_deals_agree_on_their_next_step() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let mine = agent(&door, &business.owner).await;
    let tool = async |tool: &str, given: Value| {
        let (answer, failed) = call(&door, &mine, tool, given).await;
        assert!(!failed, "{tool} {answer}");
        answer
    };
    let add = tool(
        "record_add",
        json!({"kind":"deal","records":[
            {"name":"Paused","new_contact":"Ada West","paused_until":"tomorrow"},
            {"name":"Closed","new_contact":"Bea West"},
            {"name":"Gone","new_contact":"Carla West"}
        ]}),
    )
    .await;
    let task = tool(
        "record_add",
        json!({"kind":"task","records":[
            {"title":"Call","about":["Paused","Closed","Gone"],"due":"Friday"}
        ]}),
    )
    .await;
    tool(
        "record_edit",
        json!({"records":[{"id":"Closed","set":{"stage":"Won"}}]}),
    )
    .await;
    tool(
        "record_remove",
        json!({"records":[add["records"][2]["id"]]}),
    )
    .await;
    let list = tool(
        "record_list",
        json!({"kind":"deal","sort":"next_step desc"}),
    )
    .await;
    assert_eq!(list["records"][0]["name"], "Paused", "{list}");
    assert_eq!(
        list["records"][0]["next_step"]["due"],
        task["records"][0]["due"]
    );
    assert_eq!(list["records"][1]["name"], "Closed");
    assert!(list["records"][1]["next_step"].is_null());
    let board = tool(
        "pipeline_show",
        json!({"sort":"next_step","where":["next_step is filled in"]}),
    )
    .await;
    assert!(board["for_day"].is_string(), "{board}");
    assert_eq!(
        board["stages"][0]["first"][0]["next_step"]["name"], "Call",
        "{board}"
    );
    let done = tool("task_finish", json!({"tasks":["Call"]})).await;
    assert_eq!(
        done["without_next_step"].as_array().unwrap().len(),
        1,
        "{done}"
    );
    assert_eq!(done["without_next_step"][0]["name"], "Paused");
    let again = tool("task_finish", json!({"tasks":["Call"]})).await;
    assert_eq!(again["without_next_step"], json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_terminal_and_tools_name_snowblocks_and_can_take_back_a_page() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |name: &str, body: Value| call(&door, &theirs, name, body).await.0;
    let mut ids = Vec::new();
    for name in ["Pilot", "Trial"] {
        let added = typed(&[
            "record",
            "add",
            "deal",
            &format!("name={name}"),
            "new_company=Fir",
            "stage=Won",
        ])
        .await;
        assert!(added["change"].is_string(), "{added}");
        ids.push(added["records"][0]["id"].as_str().unwrap().to_owned());
    }
    // As on an upgrade, both deals have a contract and neither has a task.
    let pool = door.db.pool().unwrap();
    sqlx::query!(
        "UPDATE deals SET monthly=20,months=12,currency='EUR' WHERE workspace_id=$1",
        business.workspace
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO crm_settings(workspace_id,made_tasks_at) VALUES ($1,NULL)",
        business.workspace
    )
    .execute(pool)
    .await
    .unwrap();
    // A person got to another deal first and deleted the result.
    let won = typed(&[
        "record",
        "add",
        "deal",
        "name=Current",
        "new_company=Fir",
        "stage=Won",
        "value=100/month for 12 months",
    ])
    .await;
    assert!(won["change"].is_string(), "{won}");
    let removed = typed(&["record", "remove", won["also"][0]["id"].as_str().unwrap()]).await;
    assert!(removed["change"].is_string(), "{removed}");
    crate::native_blocks::crm::make_missing(&door.db).await;
    let list = typed(&["record", "list", "task"]).await;
    assert_eq!(list["records"].as_array().unwrap().len(), 2, "{list}");
    let shown = typed(&["record", "show", "Renew: Pilot"]).await;
    assert_eq!(shown["record"]["added_by"]["name"], "Snowblocks", "{shown}");
    let id = shown["record"]["id"].as_str().unwrap();
    let seen = tool("record_show", json!({"record":id})).await;
    assert_eq!(seen["record"]["added_by"]["name"], "Snowblocks");
    let history = typed(&["record", "history", id]).await;
    assert_eq!(
        history["entries"][0]["person"]["name"], "Snowblocks",
        "{history}"
    );
    let told = tool("record_history", json!({"record":id})).await;
    assert_eq!(told["entries"][0]["person"]["name"], "Snowblocks");
    let other = typed(&["record", "show", "Renew: Trial"]).await;
    let other = other["record"]["id"].as_str().unwrap();
    let edited = typed(&["record", "edit", other, "title=Call"]).await;
    assert!(edited["change"].is_string());
    let undo = tool("record_undo", json!({"id":told["entries"][0]["id"]})).await;
    assert_eq!(undo["stayed_count"], 1, "{undo}");
    let corrected = typed(&["record", "edit", &ids[1], "value=20/month for 13 months"]).await;
    assert_eq!(corrected["also"][0]["id"], other, "{corrected}");
    let corrected = typed(&["record", "edit", &ids[0], "value=20/month for 11 months"]).await;
    assert_eq!(corrected["also"], json!([]), "{corrected}");
    assert!(typed(&["record", "show", id]).await["record"]["trashed_at"].is_string());
    assert_eq!(
        typed(&["record", "show", other]).await["record"]["title"],
        "Call"
    );
    tool("record_undo", json!({"id":undo["undo"]})).await;
    assert!(typed(&["record", "show", id]).await["record"]["trashed_at"].is_null());
}
