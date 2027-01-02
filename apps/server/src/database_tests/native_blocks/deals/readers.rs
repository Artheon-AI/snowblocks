//! The reminder of a deal that belongs to somebody who can only read goes to whoever saves.
use serde_json::{Value, json};

use super::super::super::undo::{agent, at_a_terminal, undo};
use super::endings::Sales;
use super::{company, edit, joins};

const DAY: &str = "2130-03-03";

fn loss(sales: &Sales) -> Value {
    json!({ "stage": sales.stages.id("Lost"), "lost_because": sales.reasons.id("Price"),
        "try_again_on": DAY })
}

async fn owner_of(sales: &Sales, id: &Value) -> Value {
    sales.read(id.as_str().unwrap()).await["owner"].clone()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_lost_or_won_deal_of_a_viewer_gives_its_task_to_whoever_saves() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let owner = &office.business.owner;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let editor = joins(&office.db, &office.business, "editor").await;
    at_a_terminal(office, &editor).await;
    let berg = company(office, "Berg").await;
    let mut ids = Vec::new();
    for _ in 0..4 {
        let id = sales.sells(&berg, "Proposal").await;
        sales
            .sets("deal", &id, json!({ "owner": viewer.account }))
            .await;
        ids.push(id);
    }
    // Several at once.
    let mut both = Vec::new();
    for id in &ids[..2] {
        let edits = sales.edits(id, &loss(&sales)).await;
        both.extend(edit("deal", id, edits).as_array().unwrap().clone());
    }
    let lost = office.save(owner, json!(both)).await;
    assert_eq!(lost["also"].as_array().unwrap().len(), 2, "{lost}");
    for task in lost["also"].as_array().unwrap() {
        assert_eq!(owner_of(&sales, &task["id"]).await, json!(owner.account));
    }
    // An agent saves for its person.
    let edits = sales.edits(&ids[2], &loss(&sales)).await;
    let lost = agent(office, &editor, edit("deal", &ids[2], edits)).await;
    let task = lost["also"][0]["id"].clone();
    assert_eq!(owner_of(&sales, &task).await, json!(editor.account));
    let won = json!({ "stage": sales.stages.id("Won"),
        "value": { "monthly": "600", "months": 24, "currency": "EUR" } });
    let won = sales.sets("deal", &ids[3], won).await;
    let task = won["also"]
        .as_array()
        .unwrap()
        .iter()
        .find(|one| one["kind"] == "task")
        .unwrap();
    assert_eq!(owner_of(&sales, &task["id"]).await, json!(owner.account));
    // A new deal that is lost already.
    let mut new = loss(&sales);
    new["company"] = json!({ "id": berg });
    new["owner"] = json!(viewer.account);
    let new = office
        .save(owner, json!([{ "kind": "deal", "add": new }]))
        .await;
    let task = &new["also"][0]["id"];
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reminder_passes_a_viewer_by_and_follows_to_the_next_owner() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let editor = joins(&office.db, &office.business, "editor").await;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let goes = async |to: uuid::Uuid| sales.sets("deal", id, json!({ "owner": to })).await;
    goes(admin.account).await;
    let lost = sales.sets("deal", id, loss(&sales)).await;
    let task = &lost["also"][0]["id"];
    assert_eq!(owner_of(&sales, task).await, json!(admin.account));
    goes(viewer.account).await;
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
    // A name decides nothing about whose it is, whoever gives it.
    let renamed = sales.edits(id, &json!({ "name": "Hill" })).await;
    office.save(&editor, edit("deal", id, renamed)).await;
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
    goes(editor.account).await;
    assert_eq!(owner_of(&sales, task).await, json!(editor.account));
    // Both ways of an undo give it to somebody who can finish it.
    let given = goes(viewer.account).await;
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
    let back = undo(office, owner, &given["mark"]).await;
    assert_eq!(owner_of(&sales, task).await, json!(editor.account));
    undo(office, owner, &back["undo"]).await;
    assert_eq!(sales.read(id).await["owner"], json!(viewer.account));
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_keeps_the_reminder_they_had_until_the_deal_goes_on() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales
        .sets("deal", id, json!({ "owner": editor.account }))
        .await;
    let lost = sales.sets("deal", id, loss(&sales)).await;
    let task = &lost["also"][0]["id"];
    office.becomes(&editor, "editor", "viewer").await;
    // No other change of the deal takes it from them, and it comes back with its day.
    for change in [
        json!({ "name": "Hill" }),
        json!({ "try_again_on": "2130-04-04" }),
        json!({ "try_again_on": null }),
        json!({ "try_again_on": "2130-05-05" }),
    ] {
        sales.sets("deal", id, change.clone()).await;
        assert_eq!(
            owner_of(&sales, task).await,
            json!(editor.account),
            "{change}"
        );
    }
    let now = sales.read(task.as_str().unwrap()).await;
    assert_eq!(now["title"], "Try Hill again");
    assert_eq!(now["due"], "2130-05-05");
    // One that is made from now on is for somebody who can finish it.
    let finished = json!([{ "kind": "task", "id": task, "finish": true }]);
    office.save(owner, finished).await;
    let again = sales
        .sets("deal", id, json!({ "try_again_on": "2130-06-06" }))
        .await;
    let other = &again["also"][0]["id"];
    assert_ne!(other, task);
    assert_eq!(owner_of(&sales, other).await, json!(owner.account));
    sales
        .sets("deal", id, json!({ "owner": admin.account }))
        .await;
    assert_eq!(owner_of(&sales, other).await, json!(admin.account));
    assert_eq!(owner_of(&sales, task).await, json!(editor.account));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn after_an_undo_that_kept_the_reminder_from_a_viewer_it_still_follows_the_deal() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let editor = joins(&office.db, &office.business, "editor").await;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let goes = async |to: uuid::Uuid| sales.sets("deal", id, json!({ "owner": to })).await;
    goes(editor.account).await;
    let lost = sales.sets("deal", id, loss(&sales)).await;
    let task = &lost["also"][0]["id"];
    let given = goes(admin.account).await;
    office.becomes(&editor, "editor", "viewer").await;
    let back = undo(office, owner, &given["mark"]).await;
    assert_eq!(back["stayed"][0]["because"], "only_reads", "{back}");
    assert_eq!(sales.read(id).await["owner"], json!(editor.account));
    assert_eq!(owner_of(&sales, task).await, json!(admin.account));
    goes(owner.account).await;
    assert_eq!(owner_of(&sales, task).await, json!(owner.account));
}
