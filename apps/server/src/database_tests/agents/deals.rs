//! A deal as somebody has it in a terminal, and as their agent has it.
use serde_json::{Value, json};

use super::door::Door;
use super::records::in_a_terminal;
use super::work::{agent, call};
use crate::database_tests::Business;
use crate::database_tests::actions::{Server, joins};

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_comes_with_its_company_and_goes_through_its_stages() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| {
        let (answer, failed) = call(&door, &theirs, tool, given).await;
        assert_eq!(failed, answer["error"].is_string(), "{answer}");
        answer
    };

    let pilot = ["record", "add", "deal", "name=Pilot"];
    let about = [
        "new_company=Fjellpost",
        r#"new_contact={"contact":"Ines Moreau","role":"decides"}"#,
    ];
    assert_eq!(typed(&pilot).await["error"], "records_refused");
    let nobody = json!({ "kind": "deal", "records": [{ "name": "Pilot" }] });
    let next = tool("record_add", nobody).await["next"].take();
    let next = next.as_str().unwrap();
    assert!(next.starts_with("Choose a company or a contact."), "{next}");
    let added = typed(&[&pilot[..], &about].concat()).await;
    let deal = &added["records"][0];
    assert_eq!(
        [&deal["stage"], &deal["company"]["name"]],
        ["New", "Fjellpost"],
        "{added}"
    );
    assert_eq!(deal["contacts"][0]["role"], "Decides");
    let also = added["also"].as_array().unwrap().iter();
    let mut also: Vec<_> = also.map(|one| one["name"].as_str().unwrap()).collect();
    also.sort_unstable();
    assert_eq!(also, ["Fjellpost", "Ines Moreau"]);
    let id = &deal["id"];

    // An agent finds it by the contact, and has to name a stage that there is.
    let list = json!({ "kind": "deal", "search": "ines" });
    assert_eq!(tool("record_list", list).await["records"][0]["id"], *id);
    let stage =
        |stage: &str| json!({ "records": [{ "id": id, "version": 1, "set": { "stage": stage } }] });
    let refused = tool("record_edit", stage("Offer")).await;
    let choices: Vec<_> = refused["choices"].as_array().unwrap().iter().collect();
    assert_eq!(choices.len(), 6, "{refused}");
    for end in ["Won", "lost"] {
        let refused = tool("record_edit", stage(end)).await;
        assert!(
            refused["message"].as_str().unwrap().contains("comes later"),
            "{refused}"
        );
        let new = json!({ "kind": "deal", "records": [{ "company": "Fjellpost", "stage": end }] });
        let refused = tool("record_add", new).await;
        assert!(
            refused["message"].as_str().unwrap().contains("comes later"),
            "{refused}"
        );
    }
    let moved = tool("record_edit", stage("proposal")).await;
    let said = json!([{ "field": "stage", "before": "New", "after": "Proposal" }]);
    assert_eq!(moved["records"][0]["replaced"], said);

    // Whoever decided from the first version hears who was faster.
    let id = id.as_str().unwrap();
    let late = typed(&["record", "edit", id, "--version", "1", "stage=Meeting"]).await;
    assert_eq!(late["error"], "records_refused", "{late}");
    let problem = &late["problems"][0];
    assert_eq!(
        [&problem["want"], &problem["saved"]],
        ["Meeting", "Proposal"]
    );
    let who = problem["changed"]["person"]["username"].as_str().unwrap();
    assert!(who.starts_with("admin-") && problem["changed"]["agent"].is_string());

    typed(&["record", "undo", moved["change"].as_str().unwrap()]).await;
    typed(&["record", "remove", id]).await;
    typed(&["record", "restore", id]).await;
    let shown = typed(&["record", "show", "pilot"]).await;
    assert_eq!(shown["record"]["stage"], "New", "{shown}");
    let told = tool("record_history", json!({ "record": id })).await;
    let what = told["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| &one["what"]);
    let what: Vec<_> = what.filter(|what| what.is_string()).collect();
    assert_eq!(
        what,
        ["restored", "deleted", "edited", "edited", "added"],
        "{told}"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_deals_of_one_name_are_told_apart_and_a_viewer_changes_none() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let mine = agent(&door, &business.owner).await;
    let reader = joins(&door.db, &business, "viewer").await;
    let reads = agent(&door, &reader).await;
    let records = json!([
        { "name": "Pilot", "new_company": "Berg" },
        { "name": "Pilot", "new_company": "Lind" },
    ]);
    let add = json!({ "kind": "deal", "records": records });
    let (added, failed) = call(&door, &mine, "record_add", add.clone()).await;
    assert!(!failed, "{added}");
    let (asked, _) = call(&door, &mine, "record_show", json!({ "record": "Pilot" })).await;
    assert_eq!(asked["error"], "ambiguous_name", "{asked}");
    let said = asked["choices"].to_string();
    assert!(
        said.contains("deal, Berg") && said.contains("deal, Lind"),
        "{said}"
    );

    let id = &added["records"][0]["id"];
    let (seen, failed) = call(&door, &reads, "record_show", json!({ "record": id })).await;
    assert!(!failed, "{seen}");
    let edit = json!({ "records": [{ "id": id, "version": 1, "set": { "stage": "Meeting" } }] });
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
    let (after, _) = call(&door, &reads, "record_show", json!({ "record": id })).await;
    assert_eq!(after, seen);
}
