//! Put a removal ahead of each writer in the lock queue.
use super::{CHANGE, Office, ask, edit};
use crate::database_tests::{accounts::until_waiting, records::saving};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "queue two writers behind the options lock"
)]
async fn no_writer_puts_back_an_option_that_went_while_it_waited() {
    let office = Office::open().await;
    let who = &office.business.owner;
    for action in ["edit", "add", "change", "undo"] {
        let field = office
            .ok(
                who,
                CHANGE,
                ask(json!({"add":{"type":"choice","name":format!("Rank {action}")}})),
            )
            .await;
        let key = field["field"]["key"].as_str().unwrap();
        let list = format!("contact.{key}");
        let path = "records/options/change";
        let made = office
            .ok(
                who,
                path,
                json!({"operation_id":Uuid::new_v4(),"list":list,"add":{"name":"Silver"}}),
            )
            .await;
        let silver = &made["option"]["id"];
        let id = office.add(who, json!({"first_name":"Ada"})).await;
        let set = |saw: &Value, want: &Value| {
            json!([edit(
                &json!(id),
                json!([{"field":key,"saw":saw,"want":want}])
            )])
        };
        let (route, body) = match action {
            "add" => (
                "records/save",
                saving(json!([{"kind":"contact","add":{"first_name":"Bea",(key):silver}}])),
            ),
            "edit" => ("records/save", saving(set(&Value::Null, silver))),
            "change" => (
                "records/change",
                json!({"operation_id":Uuid::new_v4(),"kind":"contact","ids":[id],"set":{(key):silver}}),
            ),
            _ => {
                office.save(who, set(&Value::Null, silver)).await;
                let clear = office.save(who, set(silver, &Value::Null)).await;
                (
                    "records/undo",
                    json!({"operation_id":Uuid::new_v4(),"id":clear["mark"]}),
                )
            }
        };
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            format!("{}/options", office.business.workspace),
        )
        .execute(&mut *held)
        .await
        .unwrap();
        let remove = office.post(
            who,
            path,
            json!({"operation_id":Uuid::new_v4(),"list":list,"id":silver,"remove":{}}),
        );
        tokio::pin!(remove);
        tokio::select! {
            () = until_waiting(&mut held, 1) => (),
            answer = &mut remove => panic!("The removal passed the lock: {answer:?}"),
        }
        let save = office.post(who, route, body);
        tokio::pin!(save);
        tokio::select! {
            () = until_waiting(&mut held, 2) => (),
            answer = &mut save => panic!("The {action} passed the removal: {answer:?}"),
        }
        held.commit().await.unwrap();
        let (removed, saved) = tokio::join!(remove, save);
        assert_eq!(removed.0, 200);
        if action == "undo" {
            assert_eq!(saved.1["stayed"][0]["because"], "invalid", "{saved:?}");
        } else {
            assert!(saved.0.is_client_error(), "{action}: {saved:?}");
        }
        assert!(office.read(who, &id).await[key].is_null());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_full_list_refuses_one_more_option() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let options = (0..250)
        .map(|i| json!({"name":format!("Rank {i}")}))
        .collect::<Vec<_>>();
    let field = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"type":"choice","name":"Rank","options":options}})),
        )
        .await;
    let key = field["field"]["key"].as_str().unwrap();
    let list = format!("contact.{key}");
    let more = json!({"operation_id":Uuid::new_v4(),"list":list,"add":{"name":"Extra"}});
    assert_eq!(
        office.post(who, "records/options/change", more).await.1,
        json!({"error":"option_limit","most":250})
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn customer_stays_even_renamed_and_a_status_cannot_be_cleared() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let all = office
        .ok(who, "records/fields", json!({"kind":"company"}))
        .await;
    let choices = all["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == "status")
        .unwrap()["options"]
        .as_array()
        .unwrap();
    let find = |name: &str| choices.iter().find(|c| c["name"] == name).unwrap()["id"].clone();
    let path = "records/options/change";
    let customer = find("Customer");
    let prospect = find("Prospect");
    office.ok(who,path,json!({"operation_id":Uuid::new_v4(),"list":"status","id":customer,"edit":{"name":"Buyer"}})).await;
    for (id, to) in [(customer, prospect.clone()), (prospect, json!("none"))] {
        let remove =
            json!({"operation_id":Uuid::new_v4(),"list":"status","id":id,"remove":{"to":to}});
        assert_eq!(
            office.post(who, path, remove).await.1["error"],
            "option_fixed"
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_form_swaps_names_and_moves_several_choices_to_one_new_option() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let rows = ["A", "B", "C", "D"].map(|name| json!({"name":name}));
    let create = ask(json!({"add":{"type":"several","name":"Rank","options":rows}}));
    let made = office.ok(who, CHANGE, create).await;
    let key = made["field"]["key"].as_str().unwrap();
    let options = async || {
        let all = office
            .ok(who, "records/fields", json!({"kind":"contact"}))
            .await;
        let field = all["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == key)
            .unwrap();
        field["options"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["removed"] != true)
            .map(|o| json!({"id":o["id"],"name":o["name"],"colour":o["colour"]}))
            .collect::<Vec<_>>()
    };
    let before = options().await;
    let [a, b, c, d] = [0, 1, 2, 3].map(|i| before[i]["id"].clone());
    let id = office
        .add(who, json!({"first_name":"Ada",(key):[a,b]}))
        .await;
    let added = Uuid::new_v4();
    let form = ask(
        json!({"id":made["field"]["id"],"saw":{"options":before},"edit":{"options":[
            {"id":c,"name":"D"},{"id":d,"name":"C"},{"id":added,"new":true,"name":"E"},
            {"id":a,"remove":{"to":added}},{"id":b,"remove":{"to":added}}
        ]}}),
    );
    let saved = office.ok(who, CHANGE, form).await;
    let after = options().await;
    assert_eq!(after.len(), 3);
    assert_eq!(office.read(who, &id).await[key], json!([added]));
    let back = super::undo(&office, who, &saved["mark"]).await;
    assert_eq!(options().await, before, "{back}");
    let values = office.read(who, &id).await;
    let values = values[key].as_array().unwrap();
    assert!(values.contains(&a) && values.contains(&b) && values.len() == 2);
    let redo = super::undo(&office, who, &back["undo"]).await;
    assert_eq!(options().await, after, "{redo}");
    assert_eq!(office.read(who, &id).await[key], json!([added]));
}
