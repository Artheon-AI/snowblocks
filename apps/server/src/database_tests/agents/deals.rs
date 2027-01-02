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

/// "The pilot with Halden is lost, too expensive, try again in March."
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_loss_is_one_change_with_its_reason() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;
    let set = |set: Value| json!({ "records": [{ "id": "Halden, pilot", "set": set }] });
    let shown = async || typed(&["record", "show", "Halden, pilot"]).await["record"].take();

    typed(&[
        "record",
        "add",
        "deal",
        "name=Halden, pilot",
        "new_company=Halden",
        "stage=Proposal",
    ])
    .await;
    // Without a reason it hears which ones there are.
    let refused = tool("record_edit", set(json!({ "stage": "Lost" }))).await;
    let message = "A lost deal needs a reason, so nothing was saved.";
    assert_eq!(refused["message"], message, "{refused}");
    assert!(
        refused["choices"].to_string().contains("\"Price\""),
        "{refused}"
    );
    let lost = json!({ "stage": "Lost", "lost_because": "Price", "lost_note": "Too expensive",
        "try_again_on": "2031-03-01" });
    let saved = tool("record_edit", set(lost)).await;
    let now = shown().await;
    assert_eq!(
        (&now["stage"], &now["lost_in"]),
        (&json!("Lost"), &json!("Proposal"))
    );
    tool("record_undo", json!({ "id": saved["change"] })).await;
    let now = shown().await;
    assert_eq!(now["stage"], "Proposal");
    for field in [
        "lost_because",
        "lost_note",
        "try_again_on",
        "lost_in",
        "closed",
    ] {
        assert_eq!(now[field], Value::Null, "{field}");
    }

    // Each of these says what is in the way in words of its own.
    for (field, says) in [
        ("lost_because=Price", "Only a lost deal says why"),
        ("lost_note=Too much", "Only a lost deal says why"),
        ("try_again_on=2031-03-01", "Only a lost deal has a day"),
        ("paused_until=2020-01-01", "Only an open deal can be paused"),
        ("closed=2020-01-01", "Closed is the day on which"),
        ("stage=", "An open deal always has a stage"),
    ] {
        let refused = typed(&["record", "edit", "Halden, pilot", field]).await;
        let message = refused["message"].as_str().unwrap();
        assert!(message.starts_with(says), "{field}: {refused}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_win_says_who_is_a_customer_now_and_what_an_undo_leaves() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;

    let new = json!({ "kind": "deal", "records": [{ "name": "Halden, pilot", "new_company": "Halden" }] });
    let company = tool("record_add", new).await["also"][0]["id"].take();
    // A win names the company, and its undo says why something stays.
    let won = tool(
        "record_edit",
        json!({ "records": [{ "id": "Halden, pilot", "set": { "stage": "won" } }] }),
    )
    .await;
    let also = json!([{ "id": company, "name": "Halden", "kind": "company", "replaced": [
        { "field": "status", "before": "Prospect", "after": "Customer" }] }]);
    assert_eq!(won["also"], also, "{won}");
    let second = [
        "record",
        "add",
        "deal",
        "name=Second",
        "company=Halden",
        "stage=Won",
    ];
    assert_eq!(typed(&second).await["also"], json!([]));
    let undone = typed(&["record", "undo", won["change"].as_str().unwrap()]).await;
    let stayed = &undone["stayed"][0];
    assert_eq!(
        [
            &stayed["name"],
            &stayed["because"],
            &stayed["now"],
            &stayed["why"]
        ],
        [
            "Halden",
            "holds",
            "Customer",
            "another deal of this company is won"
        ],
        "{undone}"
    );

    let nothing = typed(&["crm", "edit"]).await;
    assert_eq!(nothing["error"], "usage", "{nothing}");
    let off = typed(&["crm", "edit", "--won-makes-customer", "off"]).await;
    assert_eq!(off["crm"]["won_makes_customer"], "off", "{off}");
    let third = ["record", "add", "deal", "new_company=Lind", "stage=Won"];
    typed(&third).await;
    let lind = tool("record_show", json!({ "record": "Lind" })).await;
    assert!(
        lind["error"].is_string() || lind["record"]["status"] == "Prospect",
        "{lind}"
    );
    let shown = tool("crm_show", json!({})).await;
    assert_eq!(shown["crm"]["won_makes_customer"], "off");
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

/// Whoever types only a number means the currency that the deal has. That goes for a terminal and for
/// an agent as in the app.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_number_alone_keeps_the_currency_of_the_deal() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| server.typed(&business.owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;
    typed(&["crm", "edit", "--currency", "GBP", "--rate", "1.25"]).await;
    let deal = ["record", "add", "deal", "name=Pilot", "new_company=Berg"];
    let added = typed(&[&deal[..], &["value=£450 a month"]].concat()).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let value = async || {
        let shown = typed(&["record", "show", id]).await;
        let value = &shown["record"]["value"];
        json!([value["total"], value["currency"]])
    };
    typed(&["record", "edit", id, "value=700"]).await;
    assert_eq!(value().await, json!(["700", "GBP"]));
    let edit = |value: &str| json!({ "records": [{ "id": id, "set": { "value": value } }] });
    tool("record_edit", edit("600 a month")).await;
    assert_eq!(value().await, json!(["7200", "GBP"]));
    tool("record_edit", edit("€800")).await;
    assert_eq!(value().await, json!(["800", "EUR"]));
    // One without a value has nothing to keep.
    typed(&["record", "edit", id, "value="]).await;
    typed(&["record", "edit", id, "value=900"]).await;
    assert_eq!(value().await, json!(["900", "EUR"]));
}

/// A deal without a name is called like its company, and only one of the two has a stage.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_name_that_two_kinds_have_means_the_one_with_these_fields() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await;
    let deal = json!({ "kind": "deal", "records": [{ "new_company": "Nordlys" }] });
    let (added, failed) = tool("record_add", deal).await;
    assert!(!failed, "{added}");
    let edit = |set: Value| json!({ "records": [{ "id": "Nordlys", "set": set }] });
    for (set, kind) in [
        (json!({ "stage": "Meeting" }), "deal"),
        (json!({ "employees": 12 }), "company"),
    ] {
        let (edited, failed) = tool("record_edit", edit(set)).await;
        assert!(!failed, "{edited}");
        assert_eq!(edited["records"][0]["kind"], kind, "{edited}");
    }
    // Both have a name and an owner, so nobody guesses.
    for set in [json!({ "name": "Nord" }), json!({ "owner": null })] {
        let (asked, _) = tool("record_edit", edit(set)).await;
        assert_eq!(asked["error"], "ambiguous_name", "{asked}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn agents_and_people_change_options_with_the_same_rights() {
    let door = Door::open().await;
    let team = Business::start(&door.db).await;
    let editor = joins(&door.db, &team, "editor").await;
    let owner = agent(&door, &team.owner).await;
    let editor = agent(&door, &editor).await;
    let viewer = agent(&door, &joins(&door.db, &team, "viewer").await).await;
    for (who, manages) in [(&owner, true), (&editor, false), (&viewer, false)] {
        let (added, failed) = call(
            &door,
            who,
            "option_add",
            json!({"kind":"industry","name":"Logistics"}),
        )
        .await;
        if manages {
            assert!(!failed, "{added}");
            assert!(added["change"].is_string());
            let (_, failed) = call(&door, who, "record_undo", json!({"id":added["change"]})).await;
            assert!(!failed);
        } else {
            assert_eq!(added["error"], "forbidden", "{added}");
        }
    }
    let (_, failed) = call(
        &door,
        &owner,
        "field_add",
        json!({"kind":"company","name":"Tier","type":"choice","options":"Gold, Silver"}),
    )
    .await;
    assert!(!failed);
    let add = json!({"kind":"company","records":[{"name":"Cloud","Tier":"Silver"}]});
    let (saved, failed) = call(&door, &editor, "record_add", add).await;
    assert!(!failed, "{saved}");
    let show = json!({"record":saved["records"][0]["id"]});
    let remove = json!({"kind":"company.Tier","option":"silver","to":"Gold"});
    let (_, failed) = call(&door, &viewer, "option_remove", remove.clone()).await;
    assert!(failed);
    for who in [&editor, &owner] {
        let (removed, failed) = call(&door, who, "option_remove", remove.clone()).await;
        assert!(!failed, "{removed}");
        let (record, _) = call(&door, who, "record_show", show.clone()).await;
        assert!(record.to_string().contains("Gold"), "{record}");
        let (back, failed) = call(&door, who, "record_undo", json!({"id":removed["change"]})).await;
        assert!(!failed, "{back}");
        let (record, _) = call(&door, who, "record_show", show.clone()).await;
        assert!(record.to_string().contains("Silver"), "{record}");
    }
}
