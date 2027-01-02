//! A list that depends on what another record says.
use super::{Office, Value, fields, ids, json, names, new, trash};
use axum::http::StatusCode;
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
    assert_eq!(names(&office, who, ask).await, Vec::<String>::new());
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
    // Nobody can say which of the two contacts decides.
    for asked in [
        json!({"kind":"deal","sort":[{"field":"contacts.name"}]}),
        json!({"kind":"deal","sort":[{"field":format!("contacts.{key}")}]}),
        json!({"kind":"deal","group":"contacts.status"}),
    ] {
        let (status, _) = office.post(who, "records/list", asked.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{asked}");
    }
    let server = crate::database_tests::actions::Server::start(&office.db).await;
    for by in ["--sort", "--group"] {
        let line = ["record", "list", "deal", by, "contacts.status"];
        let answer = server.typed(&who.token, &line).await;
        assert_eq!(
            answer["message"],
            "There can be several contacts, so nothing can be ordered or grouped by them."
        );
    }
    office.save(who, json!([trash("contact", &at[1])])).await;
    office.save(who, json!([trash("contact", &at[0])])).await;
    assert_eq!(
        only("contacts.status", "is", first.clone()).await,
        Vec::<String>::new()
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn heads_count_and_add_every_match_and_open_in_the_order_of_the_list() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let tier = add_field(&office, "company", "Tier", "choice").await;
    let budget = add_field(&office, "company", "Budget", "money").await;
    let fields = fields(&office, "company").await;
    let options = &fields.iter().find(|f| f["field"] == tier).unwrap()["options"];
    let (silver, gold) = (&options[0]["id"], &options[1]["id"]);
    let add = |name: &str, t: &Value, size: i32, cost: &str| {
        new(
            "company",
            &json!({
                "name":name,(tier.clone()):t,"employees":size,
                (budget.clone()):{"once":cost,"currency":"EUR"}
            }),
        )
    };
    office
        .save(
            who,
            json!([
                add("A", gold, 10, "3.04"),
                add("B", gold, 15, "5.90"),
                add("C", silver, 30, "9"),
                add("D", &Value::Null, 50, "2"),
                add("E", silver, 1, "200")
            ]),
        )
        .await;
    let mut ask = json!({"kind":"company","group":tier,"sum":["employees",budget],"limit":1,
        "sort":[{"field":"employees","descending":true}],
        "where":[{"field":"employees","is":"more_than","value":2}]});
    for (name, count, sum, money) in [
        ("Silver", 1, "30", "9"),
        ("Gold", 2, "25", "8.94"),
        ("No tier", 1, "50", "2"),
    ] {
        let page = office.ok(who, "records/list", ask.clone()).await;
        assert_eq!(page["count"], 4);
        let head = &page["groups"][0];
        assert_eq!(head["name"], name);
        assert_eq!(head["count"], count);
        assert_eq!(head["sums"]["employees"]["total"], sum);
        assert_eq!(head["sums"][&budget]["total"], money);
        assert_eq!(head["sums"][&budget]["currency"], "EUR");
        ask["cursor"] = page["next"].clone();
    }
    assert!(ask["cursor"].is_null());
    let ask = json!({"kind":"company","group":tier,"within":{"value":gold},
        "sort":[{"field":"employees","descending":true}]});
    assert_eq!(names(&office, who, ask).await, ["B", "A"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn ratings_checks_and_linked_groups_open_on_their_exact_rows() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let rating = add_field(&office, "contact", "Fit", "rating").await;
    let flag = add_field(&office, "contact", "Ready", "yes_no").await;
    let choice = add_field(&office, "company", "Tier", "choice").await;
    let fields = fields(&office, "company").await;
    let silver = &fields.iter().find(|f| f["field"] == choice).unwrap()["options"][0]["id"];
    let at = ids(&office
        .save(
            who,
            json!([
                new("company", &json!({"name":"Zeta",(choice.clone()):silver})),
                new("company", &json!({"name":"Aster"}))
            ]),
        )
        .await);
    office.save(who,json!([
        new("contact",&json!({"first_name":"Ada","companies":[{"id":at[0]}],(rating.clone()):2,(flag.clone()):true})),
        new("contact",&json!({"first_name":"Bo","companies":[{"id":at[1]}],(rating.clone()):5,(flag.clone()):false})),
        new("contact",&json!({"first_name":"Cy"}))
    ])).await;
    let tier = format!("company.{choice}");
    let totals = office
        .ok(
            who,
            "records/list",
            json!({"kind":"contact","group":tier,"sum":[rating]}),
        )
        .await;
    assert_eq!(totals["groups"][0]["sums"][&rating]["total"], "2");
    assert_eq!(totals["groups"][1]["sums"][&rating]["total"], "5");
    for (field, expected) in [
        (
            rating.clone(),
            vec![
                ("5 of 5", vec!["Bo"]),
                ("2 of 5", vec!["Ada"]),
                ("No fit", vec!["Cy"]),
            ],
        ),
        (
            flag,
            vec![("Ready", vec!["Ada"]), ("Not ready", vec!["Bo", "Cy"])],
        ),
        (
            "main_company".to_owned(),
            vec![
                ("Aster", vec!["Bo"]),
                ("Zeta", vec!["Ada"]),
                ("No main company", vec!["Cy"]),
            ],
        ),
        (
            format!("company.{choice}"),
            vec![("Silver", vec!["Ada"]), ("No tier", vec!["Bo", "Cy"])],
        ),
    ] {
        let input = json!({"kind":"contact","group":field});
        let answer = office.ok(who, "records/list", input.clone()).await;
        assert_eq!(answer["groups"].as_array().unwrap().len(), expected.len());
        for (at, (name, rows)) in expected.iter().enumerate() {
            let group = &answer["groups"][at];
            assert_eq!(group["name"], *name);
            assert_eq!(group["count"], rows.len());
            let mut open = input.clone();
            open["within"] = json!({"value":group["value"]});
            assert_eq!(names(&office, who, open).await, *rows);
        }
    }
    let input = json!({"kind":"contact","group":format!("company.{choice}"),"sum":["open_deals"]});
    let answer = office.ok(who, "records/list", input).await;
    assert_eq!(answer["depends_on"], json!(["company", "contact", "deal"]));

    office.save(who, json!([trash("company", &at[0])])).await;
    let input = json!({"kind":"contact","group":"main_company","sum":[rating]});
    let answer = office.ok(who, "records/list", input).await;
    assert_eq!(answer["groups"].as_array().unwrap().len(), 2);
    let absent = &answer["groups"][1];
    assert!(absent["value"].is_null());
    assert_eq!(absent["count"], 2);
    assert_eq!(absent["sums"][&rating]["total"], "2");
    assert_eq!(answer["depends_on"], json!(["company", "contact"]));
}
