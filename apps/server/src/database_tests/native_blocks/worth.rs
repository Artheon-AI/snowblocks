//! What deals are worth, by themselves and together.
use serde_json::{Value, json};

use super::super::records::Office;

/// A deal in this stage with this value.
fn deal(stages: &Value, stage: &str, value: &Value) -> Value {
    let mut stages = stages.as_array().unwrap().iter();
    let stage = &stages.find(|one| one["name"] == stage).unwrap()["id"];
    json!({ "kind": "deal", "add": { "company": { "new": "Berg" }, "stage": stage, "value": value } })
}

async fn stages(office: &Office) -> Value {
    let asked = json!({ "kind": "deal" });
    let fields = office
        .ok(&office.business.owner, "records/fields", asked)
        .await;
    let mut fields = fields["fields"].as_array().unwrap().iter();
    fields.find(|one| one["field"] == "stage").unwrap()["options"].clone()
}

/// The deals of a list with what they are worth.
async fn list(office: &Office, conditions: Value, sort: Value) -> Value {
    let asked = json!({ "kind": "deal", "where": conditions, "sort": sort, "worth": true });
    office
        .ok(&office.business.owner, "records/list", asked)
        .await
}

fn change(id: &str, saw: &Value, want: &Value) -> Value {
    json!([{ "kind": "deal", "id": id, "edit": [{ "field": "value", "saw": saw, "want": want }] }])
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_sum_has_each_deal_of_the_list_rounded_by_itself() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = stages(&office).await;
    let deal = |stage: &str, value: Value| deal(&stages, stage, &value);
    // The chances are 10, 30 and 50 percent.
    let year = json!({ "monthly": "833.333333", "months": 12 });
    let both = json!({ "once": "1500.55", "monthly": "600", "months": 24 });
    let saved = office.save(
        owner,
        json!([
            deal("New", json!({ "once": "0.05" })),
            deal("New", json!({ "once": "0.05" })),
            deal("Meeting", year),
            deal("Proposal", both),
            deal("Proposal", Value::Null),
        ]),
    );
    let saved = saved.await["records"].take();
    let id = |at: usize| saved[at]["id"].as_str().unwrap();
    let up = json!([{ "field": "value" }]);
    let all = list(&office, json!([]), up).await;
    let sums = |total: &str, expected: &str, without: i64| json!({ "currency": "EUR", "total": total, "expected": expected, "without_rate": without });
    // 0.01 twice, and not 0.01 for both.
    assert_eq!(all["count"], 5);
    assert_eq!(all["sums"], sums("25900.65", "10950.30", 0));
    let total: Vec<_> = (all["records"].as_array().unwrap().iter())
        .map(|one| one["value"]["total"].clone())
        .collect();
    let expected = json!(["0.05", "0.05", "10000", "15900.55", null]);
    assert_eq!(json!(total), expected);
    assert_eq!(
        all["worth"],
        json!({ id(0): "0.05", id(1): "0.05", id(2): "10000", id(3): "15900.55" })
    );

    let seen = json!({ "kind": "deal", "search": "€15,900.5", "shown": ["value"] });
    let seen = office.ok(owner, "records/list", seen).await;
    assert_eq!((&seen["count"], &seen["sums"]), (&json!(1), &Value::Null));

    let more = json!([{ "field": "value", "is": "more_than", "value": "10000" }]);
    let more = list(&office, more, json!([])).await;
    assert_eq!(
        (&more["count"], &more["records"][0]["id"]),
        (&json!(1), &saved[3]["id"])
    );
    assert_eq!(more["sums"], sums("15900.55", "7950.28", 0));
    let none = json!([{ "field": "value", "is": "more_than", "value": "99999" }]);
    assert_eq!(
        list(&office, none, json!([])).await["sums"],
        sums("0", "0", 0)
    );

    // Nobody knows a rate yet, so no two currencies are added up or compared.
    sqlx::query!(
        "UPDATE workspaces SET currency = 'USD' WHERE id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let one = json!([deal("New", json!({ "once": "7" }))]);
    office.save(owner, one).await;
    let all = list(&office, json!([]), json!([])).await;
    let dollars = json!({ "currency": "USD", "total": "7", "expected": "0.70", "without_rate": 4 });
    assert_eq!(all["sums"], dollars);
    let little = json!([{ "field": "value", "is": "less_than", "value": "10" }]);
    assert_eq!(list(&office, little, json!([])).await["count"], 1);
    let filled = json!([{ "field": "value", "is": "filled" }]);
    assert_eq!(list(&office, filled, json!([])).await["count"], 5);
    // One that is there keeps its currency, and another amount in it can be saved.
    let now = office.read(owner, id(0)).await["value"].clone();
    let want = json!({ "once": "9", "currency": "EUR" });
    office.save(owner, change(id(0), &now, &want)).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_value_is_saved_exactly_or_refused() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = stages(&office).await;
    let most = json!({ "once": "999999999999.99", "monthly": "999999999999.99", "months": 240,
        "currency": "EUR" });
    let two = json!([deal(&stages, "New", &most), deal(&stages, "New", &most)]);
    let saved = office.save(owner, two).await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    let now = office.read(owner, id).await["value"].clone();
    let mut expected = most;
    expected["total"] = "240999999999997.59".into();
    assert_eq!(now, expected);
    let all = list(&office, json!([]), json!([])).await;
    assert_eq!(all["sums"]["total"], "481999999999995.18");
    for wrong in [
        json!({ "once": "1000000000000" }),
        json!({ "monthly": "1000000000000", "months": 1 }),
        // The database would round it, and nobody would hear of it.
        json!({ "once": "1.0000005" }),
        json!({ "once": "1", "currency": "XYZ" }),
        json!({ "once": "1", "currency": "USD" }),
        json!("18k"),
    ] {
        let refused = office.refused(owner, change(id, &now, &wrong)).await;
        assert_eq!(
            (&refused[0]["field"], &refused[0]["reason"]),
            (&json!("value"), &json!("invalid")),
            "{wrong}"
        );
        if let Some(once) = wrong["once"].as_str() {
            assert_eq!(refused[0]["want"]["once"], once);
        }
    }
    // What was read can be written, whole and in its parts.
    let year = json!({ "monthly": "833.333333", "months": 12, "currency": "EUR" });
    office.save(owner, change(id, &now, &year)).await;
    let now = office.read(owner, id).await["value"].clone();
    assert_eq!(now["total"], "10000");
    let again = office.save(owner, change(id, &now, &now)).await;
    assert_eq!(again["records"][0]["version"], 2);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_people_choose_between_two_whole_values() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let stages = stages(&office).await;
    let value = |once: &str, months: u64| json!({ "once": once, "monthly": "600", "months": months, "currency": "EUR" });
    let saved = office.save(owner, json!([deal(&stages, "New", &value("1500", 12))]));
    let saved = saved.await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    let saw = office.read(owner, id).await["value"].clone();
    // One changes what is paid once, and the other for how long.
    office
        .save(owner, change(id, &saw, &value("2000", 12)))
        .await;
    let refused = office
        .refused(admin, change(id, &saw, &value("1500", 24)))
        .await;
    let total = |one: &Value| one["total"].clone();
    assert_eq!(refused[0]["reason"], "changed");
    assert_eq!(total(&refused[0]["saved"]), "9200");
    assert_eq!(total(&refused[0]["want"]), "15900");
    assert_eq!(office.read(owner, id).await["value"], refused[0]["saved"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_save_says_what_its_deals_are_worth_together_also_when_it_is_repeated() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = stages(&office).await;
    let new = |value: Value| deal(&stages, "New", &value);
    let saved = office.save(
        owner,
        json!([
            new(json!({ "once": "18000" })),
            new(json!({ "once": "7200.40" })),
            new(json!({ "once": "1" })),
        ]),
    );
    let saved = saved.await["records"].take();
    let stage = |name: &str| {
        let mut all = stages.as_array().unwrap().iter();
        all.find(|one| one["name"] == name).unwrap()["id"].clone()
    };
    let won = |at: usize| {
        let edit = json!([{ "field": "stage", "saw": stage("New"), "want": stage("Won") }]);
        json!({ "kind": "deal", "id": saved[at]["id"], "edit": edit })
    };
    let asked = json!({
        "operation_id": uuid::Uuid::new_v4().to_string(),
        "records": [won(0), won(1)],
        "worth": true,
    });
    let first = office.ok(owner, "records/save", asked.clone()).await;
    let sums = json!({ "currency": "EUR", "total": "25200.40", "expected": "25200.40", "without_rate": 0 });
    assert_eq!(first["sums"], sums);
    // They are all with one company, which became a customer.
    let also = first["also"].as_array().unwrap();
    assert_eq!(
        (also.len(), &also[0]["replaced"][0]["field"]),
        (1, &json!("status"))
    );
    assert_eq!(office.ok(owner, "records/save", asked).await, first);
}
