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

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_has_no_name_goes_by_their_address_and_nobody_in_the_trash_is_shown() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let mine = agent(&door, &business.owner).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &mine, tool, given).await.0;

    let mail = "omar@gmail.com";
    let new = json!({ "kind": "deal", "records": [{ "name": "Pilot", "new_contact": mail }] });
    let added = tool("record_add", new).await;
    assert_eq!(added["also"][0]["name"], mail, "{added}");
    let deal = &added["records"][0];
    assert_eq!(deal["contacts"][0]["name"], mail);
    let id = deal["id"].as_str().unwrap();
    let omar = added["also"][0]["id"].as_str().unwrap();
    let removed = typed(&["record", "remove", omar]).await;
    assert_eq!(removed["records"][0]["name"], mail, "{removed}");
    let shown = typed(&["record", "show", "Pilot"]).await;
    assert_eq!(shown["record"]["contacts"], json!([]), "{shown}");
    typed(&["record", "restore", omar]).await;
    // The history says whom the deal lost.
    typed(&["record", "edit", id, "new_company=Lind"]).await;
    typed(&["record", "edit", id, &format!("contacts-={mail}")]).await;
    let told = tool("record_history", json!({ "record": id })).await;
    assert_eq!(
        told["entries"][0]["fields"][0]["before"]["name"], mail,
        "{told}"
    );

    // Two who share a number.
    let number = "+420 601 000 001";
    for email in ["ada@gmail.com", "eli@gmail.com"] {
        typed(&[
            "record",
            "add",
            "contact",
            &format!("emails={email}"),
            &format!("phones={number}"),
        ])
        .await;
    }
    let several = tool("record_show", json!({ "record": number })).await;
    let names = several["choices"].as_array().unwrap().iter();
    let mut names: Vec<_> = names.map(|one| one["name"].as_str().unwrap()).collect();
    names.sort_unstable();
    assert_eq!(names, ["ada@gmail.com", "eli@gmail.com"], "{several}");

    // A name can fit another record tomorrow.
    let refused = typed(&["record", "remove", "Pilot"]).await;
    let message = refused["message"].as_str().unwrap();
    assert_eq!(
        message,
        "This takes the ID of a record, and \"Pilot\" is none."
    );
    let refused = typed(&["record", "undo", "Pilot"]).await;
    let message = refused["message"].as_str().unwrap();
    assert_eq!(
        message,
        "This takes the ID of a change, and \"Pilot\" is none."
    );

    let many: Vec<_> = (0..51).map(|at| format!("p{at}@gmail.com")).collect();
    let new = json!({ "kind": "deal", "records": [{ "name": "Big", "new_contact": many }] });
    let refused = tool("record_add", new).await;
    let message = "A deal has up to 50 contacts, so nothing was saved.";
    assert_eq!(refused["message"], message, "{refused}");
    assert_eq!(refused["problems"][0]["reason"], "too_many");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_value_is_read_as_it_can_be_written() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;

    let new = |name: &str, value: &str| json!({ "name": name, "new_company": name, "stage": "Meeting", "value": value });
    let year = new("Berg", "10,000 a year");
    let both = new("Lind", "1.5k + 600 a month for 24 months");
    let added = tool(
        "record_add",
        json!({ "kind": "deal", "records": [year, both] }),
    )
    .await;
    let berg = &added["records"][0];
    let value = json!({ "monthly": "833.333333", "months": 12, "currency": "EUR", "total": "10000",
        "worth": "10000" });
    assert_eq!(berg["value"], value, "{added}");
    let id = berg["id"].as_str().unwrap();

    // The whole answer goes back as it is, and as the words that somebody would type.
    let edit = |value: Value| json!({ "records": [{ "id": id, "version": 1, "set": { "value": value } }] });
    let words = "833.333333 a month for 12 months".into();
    for same in [value, words] {
        let again = tool("record_edit", edit(same)).await;
        assert_eq!(again["records"][0]["version"], 1, "{again}");
    }
    let wrong = tool("record_edit", edit("a lot".into())).await;
    let said = wrong["message"].as_str().unwrap();
    assert!(said.starts_with("Not an amount"), "{wrong}");
    let dollars = tool("record_edit", edit("$5".into())).await;
    let said = dollars["message"].as_str().unwrap();
    assert!(said.contains("EUR only"), "{dollars}");

    let more = ["--where", "value more than 12k", "--sort", "value desc"];
    let list = typed(&[&["record", "list", "deal"][..], &more].concat()).await;
    assert_eq!(list["records"][0]["name"], "Lind", "{list}");
    let sums =
        json!({ "currency": "EUR", "total": "15900", "expected": "4770", "without_rate": 0 });
    assert_eq!((&list["count"], &list["sums"]), (&json!(1), &sums));
    let sorted = json!({ "kind": "deal", "sort": "value" });
    let sorted = tool("record_list", sorted).await;
    assert_eq!(sorted["records"][0]["name"], "Berg", "{sorted}");
    assert_eq!(sorted["sums"]["total"], "25900");
}
