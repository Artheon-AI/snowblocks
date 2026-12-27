//! A person in a terminal and an agent of somebody else, both at work on the same records.
use serde_json::{Value, json};

use super::Door;
use super::work::{agent, call};
use crate::database_tests::actions::{Server, joins};
use crate::database_tests::{Business, Person};
use crate::platform::Database;

/// Whoever types signed in from there.
async fn in_a_terminal(db: &Database, who: &Person) {
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1 AND kind = 'browser'",
        who.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_person_and_an_agent_change_one_contact() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;

    let nora = ["--name", "Nora Lind", "--email", "Nora@Lind.example"];
    let added = typed(&[&["record", "add", "contact"], &nora[..]].concat()).await;
    let id = added["record"]["id"].as_str().unwrap();
    let (read, _) = call(&door, &theirs, "record_show", json!({ "record": id })).await;
    assert_eq!(
        read["record"],
        json!({
            "kind": "contact", "id": id, "version": 1, "name": "Nora Lind",
            "first_name": "Nora", "last_name": "Lind",
            "emails": ["Nora@Lind.example"], "main_email": "Nora@Lind.example",
        })
    );

    // Both decide from the first version, about different fields.
    let renamed = [
        "record",
        "edit",
        id,
        "--version",
        "1",
        "--name",
        "Nora Berg",
    ];
    let renamed = typed(&renamed).await;
    assert_eq!(renamed["record"]["version"], 2, "{renamed}");
    let change = json!({
        "record": id, "version": 1,
        "add_email": ["nora@berg.example"], "remove_email": ["nora@lind.example"],
    });
    let (changed, failed) = call(&door, &theirs, "record_edit", change).await;
    assert!(!failed, "{changed}");
    assert_eq!(changed["record"]["version"], 3);
    assert_eq!(
        changed["replaced"].as_array().unwrap().len(),
        3,
        "{changed}"
    );

    // The same field, still from the first version, and one with it that would fit.
    let change = json!({
        "record": id, "version": 1, "name": "Nora Holm", "add_email": ["nora@holm.example"],
    });
    let (refused, failed) = call(&door, &theirs, "record_edit", change).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["error"], "records_refused");
    let [problem] = &refused["problems"].as_array().unwrap()[..] else {
        panic!("Only the name is in the way: {refused}");
    };
    assert_eq!(
        [
            &problem["field"],
            &problem["saw"],
            &problem["want"],
            &problem["saved"]
        ],
        ["last_name", "Lind", "Holm", "Berg"]
    );
    let next = refused["next"].as_str().unwrap();
    assert!(next.contains("record_show"), "{next}");
    let now = typed(&["record", "show", id]).await;
    assert_eq!(now["record"]["version"], 3);
    assert_eq!(now["record"]["name"], "Nora Berg");
    assert_eq!(now["record"]["emails"], json!(["nora@berg.example"]));

    // Whoever has an address is named, but not in a sentence that an agent could take for ours.
    let again = json!({ "kind": "contact", "name": "N. Berg", "email": ["NORA@berg.example"] });
    let (taken, failed) = call(&door, &theirs, "record_add", again).await;
    assert!(failed, "{taken}");
    assert_eq!(
        taken["problems"][0]["has"],
        json!({ "kind": "contact", "id": id, "name": "Nora Berg" })
    );
    for ours in ["message", "next"] {
        assert!(!taken[ours].as_str().unwrap().contains("Nora"), "{taken}");
    }

    let more = json!({ "record": id, "version": 3, "name": "Nora van Berg" });
    call(&door, &theirs, "record_edit", more).await;
    // Saying the same again changes nothing, and it is no mistake.
    let more = json!({ "record": id, "version": 4, "name": "Nora van Berg" });
    let (same, failed) = call(&door, &theirs, "record_edit", more).await;
    assert!(!failed, "{same}");
    assert_eq!(same["replaced"], json!([]));
    assert_eq!(same["record"]["version"], 4);
    let told = typed(&["record", "history", id]).await;
    says_who_did_it(&told);
}

/// The agent did the last two in one go, and the person in the terminal the first two.
fn says_who_did_it(told: &Value) {
    let [last, before, renamed, added] = &told["entries"].as_array().unwrap()[..] else {
        panic!("Only what was saved is in it: {told}");
    };
    for one in [last, before] {
        assert_eq!(one["agent"], "Claude Code (snowblocks)");
        assert_eq!(one["source"], "agent");
        assert!(
            one["person"]["username"]
                .as_str()
                .unwrap()
                .starts_with("admin-")
        );
        assert!(one["run"].is_string() && one["run"] == last["run"], "{one}");
    }
    for one in [renamed, added] {
        assert_eq!(one["source"], "terminal");
        assert!(
            one["person"]["username"]
                .as_str()
                .unwrap()
                .starts_with("owner-")
        );
    }
    assert_eq!(
        renamed["fields"],
        json!([{ "field": "last_name", "before": "Lind", "after": "Berg" }])
    );
}

/// The route decides, and both ways say who may.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_changes_no_record_from_a_terminal_or_with_an_agent() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = agent(&door, &business.owner).await;
    let nora = json!({ "kind": "contact", "name": "Nora Lind" });
    let (added, _) = call(&door, &owner, "record_add", nora).await;
    let id = added["record"]["id"].as_str().unwrap();
    let viewer = joins(&door.db, &business, "viewer").await;
    let theirs = agent(&door, &viewer).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &viewer).await;

    let lines: [(&[&str], &str, Value); 2] = [
        (
            &["record", "add", "contact", "--name", "Omar"],
            "record_add",
            json!({ "kind": "contact", "name": "Omar" }),
        ),
        (
            &["record", "edit", id, "--name", "Omar"],
            "record_edit",
            json!({ "record": id, "name": "Omar" }),
        ),
    ];
    for (line, tool, given) in lines {
        let typed = server.typed(&viewer.token, line).await;
        let (called, failed) = call(&door, &theirs, tool, given).await;
        assert!(failed, "{called}");
        for answer in [typed, called] {
            assert_eq!(answer["error"], "forbidden", "{answer}");
            let who = "Only the Owner, Admins and Editors of a workspace can change its records.";
            assert_eq!(answer["message"], who);
        }
    }
    let list = server
        .typed(&viewer.token, &["record", "list", "contact"])
        .await;
    assert_eq!(list["count"], 1);
    assert_eq!(list["records"][0]["name"], "Nora Lind");
    // An ID that was never here, and something that is no ID.
    for unknown in ["00000000-0000-4000-8000-000000000001", "Nora"] {
        for action in ["show", "history"] {
            let answer = server
                .typed(&viewer.token, &["record", action, unknown])
                .await;
            assert_eq!(answer["error"], "no_record", "{action} {unknown}: {answer}");
        }
    }
}
