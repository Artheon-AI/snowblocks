//! A company that nobody has yet, named with a contact in a terminal or by an agent.
use serde_json::{Value, json};

use super::door::Door;
use super::records::in_a_terminal;
use super::work::{agent, call};
use crate::database_tests::Business;
use crate::database_tests::actions::Server;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_mistyped_company_is_refused_and_a_new_one_comes_with_its_contact() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await;
    let count = async |kind: &str| typed(&["record", "list", kind]).await["count"].take();

    let there = typed(&["record", "add", "company", "name=Fjellpost"]).await;
    let there = &there["records"][0]["id"];
    let ines = ["record", "add", "contact", "name=Ines Moreau"];
    let refused = typed(&[&ines[..], &["companies=Fjelpost"]].concat()).await;
    assert_eq!(refused["error"], "unknown_name");
    assert_eq!(
        refused["message"],
        r#"No company is called "Fjelpost". Closest: Fjellpost."#
    );

    // An agent gets the same, but no name of somebody else in a sentence of ours.
    let add = |fields: Value| json!({ "kind": "contact", "records": [fields] });
    let mistyped = add(json!({ "name": "Ines Moreau", "companies": ["Fjelpost"] }));
    let (refused, failed) = tool("record_add", mistyped).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["error"], "unknown_name");
    assert_eq!(refused["message"], r#"No company is called "Fjelpost"."#);
    let next = refused["next"].as_str().unwrap();
    assert!(
        next.contains("new_company") && !next.contains("Fj"),
        "{next}"
    );
    assert_eq!(refused["choices"][0]["id"], *there);
    assert_eq!(refused["choices"][0]["name"], "Fjellpost");
    let far = add(json!({ "name": "Ines Moreau", "companies": ["Quarry Nine"] }));
    let (refused, _) = tool("record_add", far).await;
    assert!(refused["choices"].is_null(), "{refused}");
    // Who only asks is not told to add somebody.
    let list = json!({ "kind": "contact", "where": ["companies is Fjelpost"] });
    let (refused, _) = tool("record_list", list).await;
    assert_eq!(refused["error"], "unknown_name", "{refused}");
    assert!(!refused["next"].as_str().unwrap().contains("new_company"));
    assert_eq!([count("company").await, count("contact").await], [1, 0]);

    // With the word it is added, whichever way it is written, and beside one that is there.
    let both = add(json!({
        "name": "Ines Moreau", "companies": ["Fjellpost"],
        "new_company": { "name": "Fjelpost", "job_title": "Buyer" },
    }));
    let (added, failed) = tool("record_add", both).await;
    assert!(!failed, "{added}");
    let also = &added["also"][0];
    assert_eq!([&also["kind"], &also["name"]], ["company", "Fjelpost"]);
    let companies = added["records"][0]["companies"].as_array().unwrap();
    let new = json!({ "id": also["id"], "name": "Fjelpost", "job_title": "Buyer" });
    assert!(companies.len() == 2 && companies.contains(&new), "{added}");
    // Whoever has the name by now is meant.
    let omar = [
        "record",
        "add",
        "contact",
        "name=Omar",
        "new_company=fjellpost",
    ];
    let omar = typed(&omar).await;
    assert_eq!(omar["also"], json!([]), "{omar}");
    assert_eq!(omar["records"][0]["companies"][0]["id"], *there);
    assert_eq!([count("company").await, count("contact").await], [2, 2]);

    // The same for a contact that is there. The answer names the new one.
    let id = omar["records"][0]["id"].as_str().unwrap();
    for (word, name) in [("new_company=", "Quarry Nine"), ("new_company+=", "Mill")] {
        let edited = typed(&["record", "edit", id, &format!("{word}{name}")]).await;
        assert_eq!(edited["also"][0]["name"], name, "{edited}");
        let after = &edited["records"][0]["replaced"][0]["after"];
        assert_eq!(after["name"], name, "{edited}");
        assert_eq!(after["id"], edited["also"][0]["id"]);
    }
    let set = json!({ "id": id, "set": { "new_company": "Harbour" } });
    let (edited, _) = tool("record_edit", json!({ "records": [set] })).await;
    assert_eq!(edited["also"][0]["name"], "Harbour", "{edited}");
    let undo = json!({ "id": edited["change"] });
    let (undone, failed) = tool("record_undo", undo).await;
    assert!(!failed, "{undone}");
    assert_eq!([count("company").await, count("contact").await], [4, 2]);

    // What cannot be a name is refused with what was typed.
    let long = "x".repeat(201);
    for (wrong, error) in [("", "usage"), (&*long, "records_refused")] {
        let change = json!({ "id": id, "set": { "new_company": wrong } });
        let (refused, _) = tool("record_edit", json!({ "records": [change] })).await;
        assert_eq!(refused["error"], error, "{refused}");
        if error == "records_refused" {
            let problem = &refused["problems"][0];
            assert_eq!(problem["field"], "companies", "{refused}");
            assert_eq!(problem["want"], json!({ "name": wrong }), "{refused}");
        }
    }

    let nameless = add(json!({ "name": "Ada", "new_company": "" }));
    let (refused, _) = tool("record_add", nameless).await;
    assert_eq!(refused["error"], "usage", "{refused}");

    // Of two with the same name nobody guesses.
    typed(&["record", "add", "company", "name=Fjellpost"]).await;
    let ada = [
        "record",
        "add",
        "contact",
        "name=Ada",
        "new_company=Fjellpost",
    ];
    let refused = typed(&ada).await;
    assert_eq!(refused["error"], "ambiguous_name", "{refused}");
    assert_eq!(refused["choices"].as_array().unwrap().len(), 2);
}
