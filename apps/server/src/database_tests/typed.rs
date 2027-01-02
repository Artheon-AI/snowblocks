//! Own fields as a filter, an order and a copy that the operator can repair.
use serde_json::{Value, json};
use uuid::Uuid;

use super::records::Office;

async fn field(office: &Office, name: &str, of: &str) -> Value {
    office
        .ok(
            &office.business.owner,
            "records/fields/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"contact","add":{"name":name,"type":of}}),
        )
        .await["field"]
        .clone()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn with_and_without_a_typed_column() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let first = field(&office, "Score", "number").await;
    for n in 2..=20 {
        field(&office, &format!("Rating {n}"), "rating").await;
    }
    let last = field(&office, "Points", "number").await;
    let a = first["key"].as_str().unwrap();
    let b = last["key"].as_str().unwrap();
    let mut ids = Vec::new();
    for (name, value) in [("Tim", json!(11)), ("Amy", json!(2)), ("Jon", Value::Null)] {
        ids.push(
            office
                .add(who, json!({"first_name":name,(a):value,(b):value}))
                .await,
        );
    }
    for key in [a, b] {
        let list = |q| office.ok(who, "records/list", q);
        let sorted = list(json!({"kind":"contact","sort":[{"field":key}],"limit":1})).await;
        assert_eq!(sorted["records"][0]["id"], ids[1]);
        let more =
            list(json!({"kind":"contact","sort":[{"field":key}],"cursor":sorted["next"]})).await;
        assert_eq!(more["records"][0]["id"], ids[0]);
        assert_eq!(more["records"][1]["id"], ids[2]);
        let filter = json!({"field":key,"is":"more_than","value":5});
        let found = list(json!({"kind":"contact","where":[filter]})).await;
        assert_eq!(found["count"], 1);
        assert_eq!(found["records"][0]["id"], ids[0]);
    }
}

async fn agrees(office: &Office) {
    let count = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM rebuild_typed_values($1)"#,
        office.business.workspace
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(count, 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_copy_agrees() {
    use super::{
        actions::joins,
        undo::{edit, undo},
    };
    let office = Office::alone().await;
    let who = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let score = field(&office, "Score", "number").await;
    let key = score["key"].as_str().unwrap();
    let id = office
        .add(&editor, json!({"first_name":"Ada",(key):18}))
        .await;
    agrees(&office).await;
    let changes = json!([edit(&json!(id), json!([{"field":key,"saw":18,"want":39}]))]);
    let changed = office.save(who, changes).await;
    agrees(&office).await;
    undo(&office, who, &changed["mark"]).await;
    agrees(&office).await;
    let remove = json!({"membership_id":editor.membership,"records_to":who.account});
    assert_eq!(office.post(who, "members/remove", remove).await.0, 204);
    let moved = office
        .ok(
            who,
            "records/hand-over",
            json!({"from":editor.account,"to":who.account,"operation_id":Uuid::new_v4()}),
        )
        .await;
    assert_eq!(moved["moved"]["contact"], 1);
    agrees(&office).await;
    for trash in [true, false, true] {
        office
            .save(who, json!([{"kind":"contact","id":id,"trash":trash}]))
            .await;
        agrees(&office).await;
    }
    office
        .ok(
            who,
            "records/erase",
            json!({"operation_id":Uuid::new_v4(),"ids":[id]}),
        )
        .await;
    agrees(&office).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_repair_reports_only_the_records_that_differed() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let score = field(&office, "Score", "number").await;
    let key = score["key"].as_str().unwrap();
    let id = office.add(who, json!({"first_name":"Ada",(key):18})).await;
    let second = office.add(who, json!({"first_name":"Ben"})).await;
    office.add(who, json!({"first_name":"Cal"})).await;
    let db = office.db.pool().unwrap();
    let workspace = office.business.workspace;
    sqlx::query!(
        "UPDATE typed_contacts SET n1=-1,t1='wrong' WHERE workspace_id=$1 AND id=$2",
        workspace,
        Uuid::parse_str(&id).unwrap()
    )
    .execute(db)
    .await
    .unwrap();
    sqlx::query!(
        "DELETE FROM typed_contacts WHERE workspace_id=$1 AND id=$2",
        workspace,
        Uuid::parse_str(&second).unwrap()
    )
    .execute(db)
    .await
    .unwrap();
    let changed =
        sqlx::query_scalar!(r#"SELECT record_id::text AS "id!" FROM rebuild_typed_values()"#)
            .fetch_all(db)
            .await
            .unwrap();
    assert_eq!(changed.len(), 2);
    assert!(changed.contains(&id) && changed.contains(&second));
    agrees(&office).await;
    let found = office
        .ok(
            who,
            "records/list",
            json!({"kind":"contact","where":[{"field":key,"is":"more_than","value":10}]}),
        )
        .await;
    assert_eq!(found["records"][0]["id"], id);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_sum_of_own_amounts_uses_the_rate_when_asked() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let workspace = office.business.workspace;
    let db = office.db.pool().unwrap();
    let group = field(&office, "Team", "text").await;
    let team = group["key"].as_str().unwrap();
    let amount = field(&office, "Budget", "money").await;
    let budget = amount["key"].as_str().unwrap();
    for n in 2..=20 {
        field(&office, &format!("Rating {n}"), "rating").await;
    }
    let other = field(&office, "Cost", "money").await;
    let cost = other["key"].as_str().unwrap();
    let add = |name, value| {
        office.add(
            who,
            json!({"first_name":name,(team):"One",
        (budget):{"once":value},(cost):{"once":value}}),
        )
    };
    add("Amy", "18").await;
    let change = json!({"from":{"time_zone":"UTC","currency":"EUR"},"to":{"time_zone":"UTC","currency":"USD"}});
    assert_eq!(office.post(who, "settings", change).await.0, 204);
    let id = add("Bea", "25").await;
    agrees(&office).await;
    for (rate, total) in [(2, "61"), (3, "79")] {
        sqlx::query!(
            "INSERT INTO workspace_currencies(workspace_id,currency,rate) VALUES ($1,'EUR',$2::int)
            ON CONFLICT (workspace_id,currency) DO UPDATE SET rate=excluded.rate",
            workspace,
            rate
        )
        .execute(db)
        .await
        .unwrap();
        for key in [budget, cost] {
            let grouped = crate::records::grouped(
                db,
                (crate::native_blocks::crm::KINDS, "contact"),
                workspace,
                team,
                key,
            )
            .await;
            assert_eq!(grouped, vec![("One".to_owned(), total.to_owned())]);
            let listed = office
                .ok(
                    who,
                    "records/list",
                    json!({"kind":"contact","sort":[{"field":key}]}),
                )
                .await;
            assert_eq!(listed["records"][0]["id"], id);
        }
        agrees(&office).await;
    }
}
