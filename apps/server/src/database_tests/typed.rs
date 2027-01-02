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
    let overflow = field(&office, "Points", "number").await;
    assert_eq!(place(&office, &first).await, Some(1));
    assert_eq!(place(&office, &overflow).await, None);
    let a = first["key"].as_str().unwrap();
    let b = overflow["key"].as_str().unwrap();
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

async fn rebuild(office: &Office) -> Vec<String> {
    use sqlx::Row;
    #[expect(
        clippy::disallowed_methods,
        reason = "exercise the operator's complete transaction"
    )]
    let command = sqlx::raw_sql(include_str!("../../rebuild-typed-values.sql"));
    let changed = command.fetch_all(office.db.pool().unwrap()).await.unwrap();
    changed
        .iter()
        .map(|row| row.get::<Uuid, _>("record_id").to_string())
        .collect()
}

async fn agrees(office: &Office) {
    assert_eq!(rebuild(office).await, Vec::<String>::new());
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
    let edits = json!([edit(&json!(id), json!([{"field":key,"saw":18,"want":39}]))]);
    let changed = office.save(who, edits).await;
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
    let linked = json!({"first_name":"Dee","companies":[{"new":"Elm"}]});
    let linked = office.add(who, linked).await;
    let db = office.db.pool().unwrap();
    let workspace = office.business.workspace;
    sqlx::query!(
        "UPDATE typed_contacts SET main_company=NULL WHERE workspace_id=$1 AND id=$2",
        workspace,
        Uuid::parse_str(&linked).unwrap()
    )
    .execute(db)
    .await
    .unwrap();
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
    let changed = rebuild(&office).await;
    assert_eq!(changed.len(), 3);
    assert!(
        [&id, &second, &linked]
            .iter()
            .all(|one| changed.contains(one))
    );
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
async fn change(office: &Office, who: &super::Person, field: &Value, mut wish: Value) -> Value {
    wish["id"] = field["id"].clone();
    wish["operation_id"] = json!(Uuid::new_v4());
    wish["kind"] = json!("contact");
    office.ok(who, "records/fields/change", wish).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_place_of_a_column_used_again() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let editor = super::actions::joins(&office.db, &office.business, "editor").await;
    let old = field(&office, "Budget", "number").await;
    let key = old["key"].as_str().unwrap();
    let id = office.add(who, json!({"first_name":"Ada",(key):18})).await;
    let other = office.add(who, json!({"first_name":"Bea"})).await;
    let trash = || {
        office.ok(
            who,
            "records/fields",
            json!({"kind":"contact","trash":true}),
        )
    };
    let remove = || change(&office, &editor, &old, json!({"remove":{"count":1}}));
    remove().await;
    agrees(&office).await;
    let trashed = trash().await;
    assert_eq!(trashed["fields"][0]["id"], old["id"]);
    assert!(trashed["fields"][0]["trashed_at"].is_string());
    let beside = field(&office, "Score", "number").await;
    assert_eq!(place(&office, &beside).await, Some(2));
    let filled = |key: &str| {
        office.ok(
            who,
            "records/list",
            json!({"kind":"contact","where":[{"field":key,"is":"filled"}]}),
        )
    };
    assert_eq!(filled(beside["key"].as_str().unwrap()).await["count"], 0);
    change(&office, &editor, &old, json!({"restore":true})).await;
    assert_eq!(filled(key).await["count"], 1);
    agrees(&office).await;
    remove().await;
    let erase =
        || json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":old["id"],"erase":true});
    assert_eq!(
        office
            .post(&editor, "records/fields/change", erase())
            .await
            .0,
        403
    );
    let request = erase();
    let done = office
        .ok(who, "records/fields/change", request.clone())
        .await;
    assert_eq!(done["field"]["what"], "erased");
    assert_eq!(office.ok(who, "records/fields/change", request).await, done);
    assert_eq!(trash().await["fields"], json!([]));
    let gone = office
        .post(
            who,
            "records/fields/change",
            json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":old["id"],"restore":true}),
        )
        .await;
    assert_eq!(gone.1["error"], "field_unknown");
    cleaned(&office, key).await;
    let new = field(&office, "Budget", "number").await;
    assert_eq!(place(&office, &new).await, Some(1));
    let new_key = new["key"].as_str().unwrap();
    assert_ne!(key, new_key);
    assert_eq!(filled(new_key).await["count"], 0);
    let groups = crate::records::grouped(
        office.db.pool().unwrap(),
        (crate::native_blocks::crm::KINDS, "contact"),
        office.business.workspace,
        "name",
        new_key,
    )
    .await;
    assert_eq!(
        groups,
        vec![
            ("Ada".to_owned(), "0".to_owned()),
            ("Bea".to_owned(), "0".to_owned())
        ]
    );
    let ordered = office
        .ok(
            who,
            "records/list",
            json!({"kind":"contact","sort":[{"field":new_key}]}),
        )
        .await;
    assert_eq!(ordered["records"][0]["id"], id.min(other));
    agrees(&office).await;
}

async fn place(office: &Office, field: &Value) -> Option<i32> {
    sqlx::query_scalar!(
        "SELECT slot FROM record_fields WHERE workspace_id=$1 AND key=$2",
        office.business.workspace,
        field["key"].as_str().unwrap()
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap()
}

async fn cleaned(office: &Office, key: &str) {
    let workspace = office.business.workspace;
    let db = office.db.pool().unwrap();
    // Complete one round, as on restart, even if the first worker was interrupted.
    office.db.live.stop();
    crate::records::tidy(office.db.clone(), crate::native_blocks::crm::KINDS).await;
    let remains = sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT FROM record_fields WHERE workspace_id=$1 AND key=$2
            UNION ALL SELECT FROM record_options WHERE workspace_id=$1 AND list='contact.' || $2
            UNION ALL SELECT FROM contacts WHERE workspace_id=$1 AND own ? substr($2,5)) AS "any!""#,
        workspace,key
    ).fetch_one(db).await.unwrap();
    assert!(!remains);
    agrees(office).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_field_keeps_its_options_and_values_for_thirty_days() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let add = json!({"operation_id":Uuid::new_v4(),"kind":"contact",
        "add":{"name":"Tier","type":"choice","options":[{"name":"Gold"},{"name":"Silver"}]}});
    let tier = &office.ok(who, "records/fields/change", add).await["field"];
    let key = tier["key"].as_str().unwrap();
    let describe = || office.ok(who, "records/fields", json!({"kind":"contact"}));
    let fields = describe().await;
    let choices = fields["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == key)
        .unwrap();
    let gold = &choices["options"][0]["id"];
    let id = office
        .add(who, json!({"first_name":"Ada",(key):gold}))
        .await;
    let remove = || change(&office, who, tier, json!({"remove":{"count":1}}));
    remove().await;
    agrees(&office).await;
    change(&office, who, tier, json!({"restore":true})).await;
    assert_eq!(describe().await, fields);
    assert_eq!(office.read(who, &id).await[key], *gold);
    agrees(&office).await;
    remove().await;
    office
        .save(who, json!([{"kind":"contact","id":id,"trash":true}]))
        .await;
    agrees(&office).await;
    sqlx::query!("UPDATE record_fields SET removed_at=now()-interval '31 days' WHERE workspace_id=$1 AND key=$2",
        office.business.workspace,key).execute(office.db.pool().unwrap()).await.unwrap();
    let restore =
        json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":tier["id"],"restore":true});
    assert_eq!(
        office.post(who, "records/fields/change", restore).await.1["error"],
        "field_unknown"
    );
    cleaned(&office, key).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_cannot_erase_a_field_for_the_owner() {
    let office = Office::open().await;
    let who = &office.business.owner;
    super::undo::at_a_terminal(&office, who).await;
    let tier = field(&office, "Tier", "choice").await;
    change(&office, who, &tier, json!({"remove":{"count":0}})).await;
    let erase = json!({"operation_id":Uuid::new_v4(),"kind":"contact","id":tier["id"],"agent":"Helper","erase":true});
    assert_eq!(
        office.post(who, "records/fields/change", erase).await.0,
        403
    );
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
        let answer = office
            .ok(
                who,
                "records/list",
                json!({"kind":"contact","group":"owner","sum":[budget,cost]}),
            )
            .await;
        assert_eq!(answer["groups"].as_array().unwrap().len(), 1);
        for key in [budget, cost] {
            assert_eq!(
                answer["groups"][0]["sums"][key],
                json!({
                    "currency":"USD","total":total,"without_rate":0
                })
            );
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

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_says_which_field_was_erased_and_keeps_its_value_out() {
    use super::undo::{edit, undo};
    let office = Office::alone().await;
    let who = &office.business.owner;
    let old = field(&office, "Budget", "number").await;
    let key = old["key"].as_str().unwrap();
    let id = office.add(who, json!({"first_name":"Ada",(key):18})).await;
    let edits =
        json!([{"field":key,"saw":18,"want":39},{"field":"first_name","saw":"Ada","want":"Ida"}]);
    let changed = office.save(who, json!([edit(&json!(id), edits)])).await;
    change(&office, who, &old, json!({"remove":{"count":1}})).await;
    let erased = change(&office, who, &old, json!({"erase":true})).await;
    cleaned(&office, key).await;
    let undone = undo(&office, who, &erased["mark"]).await;
    assert_eq!(undone["stayed"][0]["id"], old["id"], "{undone}");
    assert_eq!(undone["stayed"][0]["because"], "erased");
    let undone = undo(&office, who, &changed["mark"]).await;
    assert_eq!(undone["stayed_count"], 1, "{undone}");
    assert_eq!(undone["stayed"][0]["field"], key);
    assert_eq!(undone["stayed"][0]["because"], "erased");
    assert!(undone["stayed"][0]["want"].is_null());
    assert_eq!(office.read(who, &id).await["first_name"], "Ada");
    cleaned(&office, key).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_search_in_names_and_own_text_counts_records_and_marks_each_matching_cell() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let remark = field(&office, "Remark", "text").await;
    let key = remark["key"].as_str().unwrap();
    let both = office
        .add(who, json!({"first_name":"Éva",(key):"Eva"}))
        .await;
    let name = office.add(who, json!({"first_name":"Evan"})).await;
    let own = office
        .add(who, json!({"first_name":"Max",(key):"Éva"}))
        .await;
    let gone = office
        .add(who, json!({"first_name":"Eva",(key):"eva"}))
        .await;
    office
        .save(who, json!([{"kind":"contact","id":gone,"trash":true}]))
        .await;
    let ask = json!({"kind":"contact","shown":["name",key],"search":"eva"});
    let list = office.ok(who, "records/list", ask.clone()).await;
    assert_eq!(list["count"], 3);
    let found = office.ok(who, "records/hits", ask).await;
    assert_eq!(found["count"], 4);
    for (id, fields) in [(both, json!([0, 1])), (name, json!([0])), (own, json!([1]))] {
        let row = found["hits"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] == id)
            .unwrap();
        assert_eq!(row["fields"], fields);
    }
}
