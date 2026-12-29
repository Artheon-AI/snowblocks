//! The board of deals as somebody reads it in a terminal and moves a deal there, and as their agent
//! does.
use serde_json::{Value, json};

use super::door::Door;
use super::records::in_a_terminal;
use super::work::{agent, call};
use crate::database_tests::Business;
use crate::database_tests::actions::{Server, joins};

/// The deals that both tests begin with, by the name of their company.
fn deals() -> Value {
    json!({ "kind": "deal", "records": [
        { "name": "Pilot", "new_company": "Berg", "stage": "Meeting", "value": "12k" },
        { "name": "Pilot", "new_company": "Lind", "value": "500.25" },
        { "name": "Rollout", "new_company": "Fjord", "stage": "Meeting", "value": "100/month" },
        { "name": "Audit", "company": "Fjord", "stage": "Proposal" },
        { "name": "Sold", "company": "Fjord", "stage": "Won", "value": "7k" },
        { "name": "Gone", "company": "Fjord", "stage": "Lost", "lost_because": "Timing" },
    ] })
}

fn stage<'a>(answer: &'a Value, name: &str) -> &'a Value {
    let mut stages = answer["stages"].as_array().unwrap().iter();
    stages.find(|one| one["stage"] == name).unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_pipeline_says_in_one_answer_what_lists_say_of_each_stage() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let reader = joins(&door.db, &business, "viewer").await;
    let reads = agent(&door, &reader).await;
    for one in deals()["records"].as_array().unwrap() {
        let one = json!({ "kind": "deal", "records": [one] });
        let (added, failed) = call(&door, &theirs, "record_add", one).await;
        assert!(!failed, "{added}");
    }
    for (search, conditions) in [
        (None, vec![]),
        (Some("pilot"), vec![]),
        (None, vec!["company is Fjord"]),
        (None, vec!["value more than 1k"]),
        (
            Some("fjord"),
            vec!["value is not empty", "stage is Meeting"],
        ),
    ] {
        let asked = json!({ "search": search, "where": conditions });
        let (shown, failed) = call(&door, &reads, "pipeline_show", asked).await;
        assert!(!failed, "{shown}");
        for name in ["New", "Meeting", "Proposal", "Negotiation", "Won", "Lost"] {
            let mut conditions = conditions.clone();
            let of = format!("stage is {name}");
            conditions.push(&of);
            let list = json!({ "kind": "deal", "search": search, "where": conditions });
            let (list, _) = call(&door, &reads, "record_list", list).await;
            let of = stage(&shown, name);
            // All of these closed today.
            let of = match &of["last_91_days"] {
                Value::Null => of,
                recent => recent,
            };
            assert_eq!(
                [&of["count"], &of["sums"]],
                [&list["count"], &list["sums"]],
                "{name}: {shown}"
            );
        }
    }
    let (shown, _) = call(&door, &reads, "pipeline_show", json!({})).await;
    assert_eq!(stage(&shown, "Lost")["count"], 1, "{shown}");
    let lost = &stage(&shown, "Lost")["last_91_days"];
    let because = json!([{ "reason": "Timing", "count": 1 }]);
    assert_eq!(lost["lost_because"], because, "{shown}");
    let first = &stage(&shown, "New")["first"][0];
    assert_eq!(first["company"]["name"], "Lind", "{shown}");
    // Whoever only reads moves nothing.
    let to = json!({ "deal": "Audit", "to": "Meeting" });
    let (refused, _) = call(&door, &reads, "pipeline_move", to).await;
    assert_eq!(refused["error"], "forbidden", "{refused}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_goes_to_a_stage_and_a_place_by_their_names() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let typed = async |line: &[&str]| {
        let line = [&["pipeline", "move"], line].concat();
        server.typed(&business.owner.token, &line).await
    };
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await.0;
    for one in deals()["records"].as_array().unwrap() {
        let added = tool("record_add", json!({ "kind": "deal", "records": [one] })).await;
        assert!(added["error"].is_null(), "{added}");
    }

    let moved = typed(&["Audit", "--to", "Meeting", "--below", "Rollout"]).await;
    let replaced = json!([{ "field": "stage", "before": "Proposal", "after": "Meeting" }]);
    assert_eq!(moved["deal"]["replaced"], replaced, "{moved}");
    let shown = tool("pipeline_show", json!({})).await;
    let names = |shown: &Value| {
        let first = stage(shown, "Meeting")["first"].as_array().unwrap().clone();
        first
            .iter()
            .map(|one| one["name"].clone())
            .collect::<Vec<_>>()
    };
    let now = names(&shown);
    let at = |name: &str| now.iter().position(|one| one == name).unwrap();
    assert_eq!(at("Audit"), at("Rollout") + 1, "{now:?}");
    assert_eq!(moved["place"], at("Audit") + 1);

    // A place in the same column is in no history, and says where the card stood.
    let dropped = tool(
        "pipeline_move",
        json!({ "deal": "Audit", "above": "Rollout" }),
    )
    .await;
    assert_eq!(dropped["change"], Value::Null, "{dropped}");
    assert_eq!(dropped["deal"]["stood"]["below"]["name"], "Rollout");
    assert_eq!(dropped["note"], Value::Null);

    // What it lacks and what it does not know, each with what there is.
    let choices = |answer: &Value| answer["choices"].to_string();
    let pilot = typed(&["Pilot", "--to", "Meeting"]).await;
    assert_eq!(pilot["error"], "ambiguous_name");
    assert!(choices(&pilot).contains("deal, Berg") && choices(&pilot).contains("deal, Lind"));
    let close = typed(&["Rolout", "--to", "Meeting"]).await;
    assert_eq!(close["error"], "no_record");
    assert!(choices(&close).contains("Rollout"), "{close}");
    let company = typed(&["Fjord", "--to", "Meeting"]).await;
    assert_eq!(company["error"], "no_record", "No company: {company}");
    let offer = typed(&["Audit", "--to", "Offer"]).await;
    assert!(choices(&offer).contains("Negotiation"), "{offer}");
    let lost = typed(&["Audit", "--to", "Lost"]).await;
    assert!(choices(&lost).contains("Price"), "{lost}");
    let won = typed(&["Audit", "--to", "Won", "--below", "Sold"]).await;
    assert_eq!(won["error"], "usage", "{won}");
    assert_eq!(typed(&["Audit"]).await["error"], "usage");

    // Beside one that is elsewhere it goes on top, and the answer says so.
    let top = typed(&["Audit", "--to", "Negotiation", "--below", "Rollout"]).await;
    assert_eq!(top["place"], 1);
    assert!(top["note"].as_str().unwrap().contains("on top"), "{top}");

    // One of two with the same name goes by its ID, and a win names the customer.
    let mut pilots = pilot["choices"].as_array().unwrap().iter();
    let lind = pilots.find(|one| one["about"] == "deal, Lind").unwrap();
    let won = tool("pipeline_move", json!({ "deal": lind["id"], "to": "won" })).await;
    assert_eq!(won["also"][0]["name"], "Lind", "{won}");
    tool("record_undo", json!({ "id": won["change"] })).await;
    let price = ["Audit", "--to", "Lost", "--lost-because", "price"];
    assert_eq!(typed(&price).await["stage"], "Lost");
}
