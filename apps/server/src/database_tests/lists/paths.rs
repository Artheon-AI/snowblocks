//! A list that depends on what another record says.
use super::{Office, Value, fields, ids, json, names, new, trash};
use uuid::Uuid;

async fn add_field(office: &Office, kind: &str, name: &str, of: &str) -> String {
    let mut add = json!({"name":name, "type":of});
    if of == "choice" {
        add["options"] = json!([{"name":"Silver"},{"name":"Gold"}]);
    }
    let input = json!({"operation_id":Uuid::new_v4(),"kind":kind,"add":add});
    let answer = office
        .ok(&office.business.owner, "records/fields/change", input)
        .await;
    answer["field"]["key"].as_str().unwrap().to_owned()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_main_company_decides_which_contacts_fit_and_in_what_order() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let key = add_field(&office, "company", "Tier", "choice").await;
    let fields = fields(&office, "company").await;
    let options = &fields.iter().find(|f| f["field"] == key).unwrap()["options"];
    let gold = &options[1]["id"];
    let at = ids(&office
        .save(
            who,
            json!([
                new(
                    "company",
                    &json!({"name":"Aster","employees":5, (key.clone()): gold})
                ),
                new(
                    "company",
                    &json!({"name":"Zeta","employees":8,(key.clone()):options[0]["id"]})
                )
            ]),
        )
        .await);
    office
        .save(
            who,
            json!([
                new(
                    "contact",
                    &json!({"first_name":"Ada","companies":[{"id":at[0]}]})
                ),
                new(
                    "contact",
                    &json!({"first_name":"Bo","companies":[{"id":at[1]},{"id":at[0]}]})
                ),
                new("contact", &json!({"first_name":"Cy"}))
            ]),
        )
        .await;
    let server = crate::database_tests::actions::Server::start(&office.db).await;
    let answer = server
        .typed(
            &who.token,
            &[
                "record",
                "list",
                "contact",
                "--where",
                "company.own.tier is Gold",
                "--sort",
                "company.Employees",
            ],
        )
        .await;
    assert_eq!(answer["count"], 1, "{answer}");
    let tier = format!("company.{key}");
    let by = json!({"kind":"contact","sort":[{"field":tier}]});
    assert_eq!(names(&office, who, by).await, ["Bo", "Ada", "Cy"]);
    let ask = json!({"kind":"contact","where":[{"field":tier,"is":"is","value":gold}]});
    let answer = office.ok(who, "records/list", ask.clone()).await;
    assert_eq!(answer["count"], 1);
    assert_eq!(answer["records"][0]["name"], "Ada");
    assert_eq!(answer["depends_on"], json!(["company", "contact"]));
    let large = json!({"kind":"contact","where":[{"field":"company.employees","is":"more_than","value":6}],"sort":[{"field":"company.name"}]});
    assert_eq!(names(&office, who, large).await, ["Bo"]);
    office.save(who, json!([trash("company", &at[0])])).await;
    assert!(names(&office, who, ask).await.is_empty());
    let empty = json!({"kind":"contact","where":[{"field":tier,"is":"empty"}]});
    assert_eq!(names(&office, who, empty).await, ["Ada", "Cy"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_contact_can_include_a_deal_and_one_can_rule_it_out() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let key = add_field(&office, "contact", "Fit", "rating").await;
    let status = fields(&office, "contact").await;
    let statuses = &status.iter().find(|f| f["field"] == "status").unwrap()["options"];
    let first = &statuses[0]["id"];
    let at = ids(&office
        .save(
            who,
            json!([
                new(
                    "contact",
                    &json!({"first_name":"Ada","location":"Oslo","status":first,(key.clone()):5})
                ),
                new(
                    "contact",
                    &json!({"first_name":"Bo","status":statuses[1]["id"]})
                )
            ]),
        )
        .await);
    office
        .save(
            who,
            json!([
                new(
                    "deal",
                    &json!({"name":"One","contacts":[{"id":at[1]},{"id":at[0]}]})
                ),
                new("deal", &json!({"name":"Two","contacts":[{"id":at[1]}]})),
                new("deal", &json!({"name":"Three","company":{"new":"Elm"}}))
            ]),
        )
        .await;
    let only = async |field: &str, is: &str, value: Value| {
        let condition = json!({"field":field,"is":is,"value":value});
        names(&office, who, json!({"kind":"deal","where":[condition]})).await
    };
    assert_eq!(only("contacts.status", "is", first.clone()).await, ["One"]);
    assert_eq!(
        only("contacts.status", "is_not", first.clone()).await,
        ["Three", "Two"]
    );
    assert_eq!(
        only("contacts.location", "empty", Value::Null).await,
        ["Three", "Two"]
    );
    assert_eq!(
        only("contacts.location", "contains", json!("oslo")).await,
        ["One"]
    );
    assert_eq!(
        only(&format!("contacts.{key}"), "more_than", json!(4)).await,
        ["One"]
    );
    let query = json!({"kind":"deal","sort":[{"field":"contacts.name"},{"field":"name"}]});
    assert_eq!(names(&office, who, query).await, ["One", "Two", "Three"]);
    office.save(who, json!([trash("contact", &at[0])])).await;
    assert!(
        only("contacts.status", "is", first.clone())
            .await
            .is_empty()
    );
}
