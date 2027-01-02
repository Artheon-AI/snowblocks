//! What an undo does to deals once an option that they said or say is gone, or stays after all.
use serde_json::{Value, json};

use super::endings::Sales;
use super::options::stayed;
use super::{Options, add, company, undo};

impl Sales {
    /// Give this option away for the other one.
    async fn gives(&self, list: &str, id: &Value, to: &Value) -> Value {
        let gone = json!({ "id": id, "remove": { "to": to } });
        self.changes(list, gone).await
    }
}

/// Proposal goes, comes back, and then its other stage goes. Whoever takes the return back finds
/// nowhere to put the deals, so the stage stays and so do they.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_option_that_stays_keeps_its_deals() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    let gone = sales.drops("Proposal", "Meeting").await;
    let back = undo(&sales.office, &gone["mark"]).await;
    sales.drops("Meeting", "New").await;
    let undone = undo(&sales.office, &back["undo"]).await;
    assert_eq!(stayed(&undone), [["option", "", "linked"]]);
    assert_eq!(sales.stage(&id).await, "Proposal");

    let (price, timing) = (sales.reasons.id("Price"), sales.reasons.id("Timing"));
    sales.loses(&id, "Price").await;
    let gone = sales.gives("lost_because", price, timing).await;
    let back = undo(&sales.office, &gone["mark"]).await;
    let other = &sales.offered("lost_because").await[2]["id"];
    sales.gives("lost_because", timing, other).await;
    let undone = undo(&sales.office, &back["undo"]).await;
    assert_eq!(stayed(&undone), [["option", "", "linked"]]);
    assert_eq!(sales.read(&id).await["lost_because"], *price);

    let nora = json!({ "first_name": "Nora" });
    let nora = sales.office.add(&sales.office.business.owner, nora).await;
    let roles = Options::of(&sales.office, "contacts.role").await;
    let [first, second, third] = [0, 1, 2].map(|at| roles.0[at]["id"].clone());
    let about = json!({ "contacts": [{ "id": nora, "role": first }] });
    let id = add(&sales.office, about).await;
    let gone = sales.gives("role", &first, &second).await;
    let back = undo(&sales.office, &gone["mark"]).await;
    sales.gives("role", &second, &third).await;
    undo(&sales.office, &back["undo"]).await;
    assert_eq!(sales.read(&id).await["contacts"][0]["role"], first);
}

/// Even an empty field cannot get a removed option back.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_puts_no_removed_option_over_another_one() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let (price, timing) = (sales.reasons.id("Price"), sales.reasons.id("Timing"));
    sales.loses(id, "Price").await;
    let later = sales
        .sets("deal", id, json!({ "lost_because": timing }))
        .await;
    sales.gives("lost_because", price, timing).await;
    let undone = undo(&sales.office, &later["mark"]).await;
    assert_eq!(stayed(&undone), [["deal", "lost_because", "invalid"]]);
    assert_eq!(sales.read(id).await["lost_because"], *timing);

    let types = sales.offered("type").await;
    let [first, second] = [0, 1].map(|at| types[at]["id"].clone());
    sales.sets("deal", id, json!({ "type": first })).await;
    let changed = sales.sets("deal", id, json!({ "type": second })).await;
    let emptied = sales.sets("deal", id, json!({ "type": null })).await;
    sales.gives("type", &second, &first).await;
    let skipped = undo(&sales.office, &emptied["mark"]).await;
    assert_eq!(stayed(&skipped), [["deal", "type", "invalid"]]);
    assert!(sales.read(id).await["type"].is_null());
    let skipped = undo(&sales.office, &changed["mark"]).await;
    assert_eq!(stayed(&skipped), [["deal", "type", "changed"]]);
    assert!(sales.read(id).await["type"].is_null());

    let nora = json!({ "first_name": "Nora" });
    let nora = sales.office.add(&sales.office.business.owner, nora).await;
    let roles = Options::of(&sales.office, "contacts.role").await;
    let [first, second] = [0, 1].map(|at| roles.0[at]["id"].clone());
    let about = json!({ "contacts": [{ "id": nora, "role": first }] });
    let id = &add(&sales.office, about).await;
    let was = sales.read(id).await["contacts"][0].clone();
    let mut other = was.clone();
    other["role"] = second.clone();
    let to = json!([{ "field": "contacts", "saw": was, "want": other }]);
    let owner = &sales.office.business.owner;
    let later = sales.office.save(owner, super::edit("deal", id, to)).await;
    sales.gives("role", &first, &second).await;
    undo(&sales.office, &later["mark"]).await;
    assert_eq!(sales.read(id).await["contacts"][0]["role"], second);
}

/// A deal can still say a reason that the team removed. It is lost for that one, and not for none.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_board_counts_a_removed_reason_by_its_name() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Price").await;
    let (price, timing) = (sales.reasons.id("Price"), sales.reasons.id("Timing"));
    let reasons = async || {
        let owner = &sales.office.business.owner;
        let board = sales.office.ok(owner, "crm/pipeline", json!({})).await;
        let all = board["lost_because"].as_array().unwrap().clone();
        let mut all = all.into_iter();
        let mut count = |reason: &Value| {
            let one = all.find(|one| one["reason"] == *reason);
            one.map(|one| one["count"].as_i64().unwrap())
        };
        [count(price), count(&Value::Null)]
    };
    sales.removes(price).await;
    assert_eq!(reasons().await, [Some(1), None]);
    sales
        .sets("deal", id, json!({ "lost_because": timing }))
        .await;
    assert_eq!(reasons().await, [None, None]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_source_moves_every_kind_and_follows_a_chain_back() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let sources = sales.offered("source").await;
    let [a, b, c] = [0, 1, 2].map(|i| sources[i]["id"].clone());
    let contact = office
        .add(owner, json!({"first_name":"Ada","source":a}))
        .await;
    let firm = super::company(office, "Wind").await;
    sales.sets("company", &firm, json!({"source":a})).await;
    let sale = add(office, json!({"company":{"id":firm},"source":a})).await;
    let check = async |expected: &Value| {
        for record in [&sale, &firm, &contact] {
            assert_eq!(office.read(owner, record).await["source"], *expected);
        }
    };
    let remove = |id: &Value, to: &Value| json!({"operation_id":uuid::Uuid::new_v4(),"list":"source","id":id,"remove":{"to":to}});
    let path = "records/options/change";
    let why = office.post(owner, path, remove(&a, &Value::Null)).await.1;
    assert_eq!(why["records"], 3);
    let first = sales.gives("source", &a, &b).await;
    assert_eq!(first["records"], 3);
    check(&b).await;
    let second = sales.gives("source", &b, &c).await;
    check(&c).await;
    let follows = async || {
        let options = Options::of(office, "source").await;
        options.0[0]["successor"].clone()
    };
    assert_eq!(follows().await, c);
    let cleared = office.ok(owner, path, remove(&c, &json!("none"))).await;
    check(&Value::Null).await;
    assert_eq!(follows().await, Value::Null);
    undo(office, &cleared["mark"]).await;
    assert_eq!(follows().await, c);
    undo(office, &second["mark"]).await;
    assert_eq!(follows().await, b);
    undo(office, &first["mark"]).await;
    check(&a).await;
}
