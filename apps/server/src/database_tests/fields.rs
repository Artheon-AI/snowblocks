//! Own fields as a page that knows only the API sees them.
mod races;
use serde_json::{Value, json};
use uuid::Uuid;

use super::actions::{Server, joins};
use super::records::Office;
use super::undo::{edit, undo};

const CHANGE: &str = "records/fields/change";

fn ask(mut wish: Value) -> Value {
    wish["operation_id"] = json!(Uuid::new_v4());
    wish["kind"] = json!("contact");
    wish
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_fields_are_one_change_and_an_old_page_keeps_their_values() {
    let office = Office::open().await;
    let editor = &joins(&office.db, &office.business, "editor").await;
    let who = &office.business.owner;
    let id = json!(office.add(who, json!({"first_name":"Ada"})).await);
    let late = edit(
        &id,
        json!([{"field":"first_name","saw":"Ada","want":"Ida"}]),
    );
    let add = ask(json!({"add":{"type":"several","name":"Markets","ask":true,
        "options":[{"name":"North"},{"name":"South"}]}}));
    let made = office.ok(editor, CHANGE, add.clone()).await;
    assert_eq!(office.ok(editor, CHANGE, add).await, made);
    let tier = office
        .ok(
            editor,
            CHANGE,
            ask(json!({"add":{"type":"text","name":"Tier"}})),
        )
        .await;
    let list = || office.ok(who, "records/fields", json!({"kind":"contact"}));
    let fields = list().await;
    let key = made["field"]["key"].as_str().unwrap();
    let other = tier["field"]["key"].as_str().unwrap();
    let markets = fields["fields"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["field"] == key)
        .unwrap();
    assert_eq!(markets["ask"], true);
    let north = &markets["options"][0]["id"];
    let south = &markets["options"][1]["id"];
    let fill = json!([{"field":key,"want":north},{"field":key,"want":south},{"field":other,"want":"Gold"}]);
    office.save(editor, json!([edit(&id, fill)])).await;
    office.save(who, json!([late])).await;
    let read = || office.read(who, id.as_str().unwrap());
    let saved = read().await;
    assert_eq!(saved[other], "Gold");
    assert_eq!(saved[key].as_array().unwrap().len(), 2);
    assert!(saved[key].as_array().unwrap().contains(north));
    assert!(saved[key].as_array().unwrap().contains(south));
    let remove = ask(json!({"id":markets["id"], "remove":{"count":1}}));
    let removed = office.ok(editor, CHANGE, remove).await;
    assert_eq!(removed["field"]["records"], 1);
    let after = read().await;
    assert_eq!(after["version"], saved["version"]);
    assert!(after.get(key).is_none());
    undo(&office, editor, &removed["mark"]).await;
    assert_eq!(read().await, saved);
    assert_eq!(list().await, fields);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_amounts_keep_their_currency_when_the_workspace_changes() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let field = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"name":"Budget","type":"money"}})),
        )
        .await;
    let key = field["field"]["key"].as_str().unwrap();
    let add = || office.add(who, json!({"first_name":"Ada",(key):{"once":"18"}}));
    let id = add().await;
    let before = office.read(who, &id).await;
    assert_eq!(before[key]["currency"], "EUR");
    let change = json!({"from":{"time_zone":"UTC","currency":"EUR"},"to":{"time_zone":"UTC","currency":"USD"}});
    assert_eq!(office.post(who, "settings", change).await.0, 204);
    assert_eq!(office.read(who, &add().await).await[key]["currency"], "USD");
    let wish = |value: Value| {
        json!([edit(
            &json!(id),
            json!([{"field":key,"saw":before[key],"want":value}])
        )])
    };
    office
        .refused(who, wish(json!({"once":"25","currency":"USD"})))
        .await;
    office.save(who, wish(json!({"once":"25"}))).await;
    assert_eq!(
        office.read(who, &id).await[key],
        json!({"once":"25","total":"25","currency":"EUR"})
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_rating_link_and_yes_or_no_keep_their_values() {
    let office = Office::open().await;
    let who = &office.business.owner;
    for (name, of, value) in [
        ("Fit", "rating", json!(5)),
        ("Site", "link", json!("not a link")),
        ("Strategic", "yes_no", json!(true)),
    ] {
        let added = office
            .ok(who, CHANGE, ask(json!({"add":{"name":name,"type":of}})))
            .await;
        let key = added["field"]["key"].as_str().unwrap();
        let id = office
            .add(who, json!({"first_name":"Ada",(key):value}))
            .await;
        assert_eq!(office.read(who, &id).await[key], value);
        if of == "rating" {
            for bad in [json!(6), json!(0), json!(2.5)] {
                office
                    .refused(
                        who,
                        json!([edit(&json!(id), json!([{"field":key,"saw":5,"want":bad}]))]),
                    )
                    .await;
            }
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_field_names_are_decided_under_the_lock() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let add = |name: &str| ask(json!({"add":{"name":name,"type":"choice"}}));
    for name in [" Name ", "EMAIL", "First name"] {
        assert_eq!(
            office.post(who, CHANGE, add(name)).await.1["error"],
            "field_name_taken"
        );
    }
    let same = tokio::join!(
        office.post(who, CHANGE, add(" Tier ")),
        office.post(who, CHANGE, add("tier"))
    );
    let mut replies = [same.0, same.1];
    replies.sort_by_key(|r| r.0);
    assert_eq!(replies[0].0, 200);
    assert_eq!(replies[1].1["error"], "field_name_taken");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_cannot_add_a_field() {
    let office = Office::open().await;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let add = |name: &str| ask(json!({"add":{"name":name,"type":"choice"}}));
    assert_eq!(office.post(&viewer, CHANGE, add("Tier")).await.0, 403);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_kind_has_room_for_a_hundred_own_fields() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let add = |name: &str| ask(json!({"add":{"name":name,"type":"choice"}}));
    for i in 0..100 {
        office.ok(who, CHANGE, add(&format!("Field {i}"))).await;
    }
    assert_eq!(
        office.post(who, CHANGE, add("Too many")).await.1["error"],
        "field_limit"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_field_removal_checks_the_count_and_never_reuses_a_key() {
    let office = Office::open().await;
    let who = &office.business.owner;
    let add = || ask(json!({"add":{"name":"Tier","type":"text"}}));
    let made = office.ok(who, CHANGE, add()).await;
    let field = &made["field"];
    let key = field["key"].as_str().unwrap();
    let id = office
        .add(who, json!({"first_name":"Ada",(key):"Gold"}))
        .await;
    let remove = |n| ask(json!({"id":field["id"],"remove":{"count":n}}));
    let (_, answer) = office.post(who, CHANGE, remove(0)).await;
    assert_eq!(answer["error"], "field_used");
    assert_eq!(answer["records"], 1);
    office.ok(who, CHANGE, remove(1)).await;
    let other = office.ok(who, CHANGE, add()).await;
    let fresh = other["field"]["key"].as_str().unwrap();
    assert_ne!(key, fresh);
    let read = office.read(who, &id).await;
    assert!(read.get(fresh).is_none());
    assert!(read.get(key).is_none());
    office
        .refused(
            who,
            json!([edit(
                &json!(id),
                json!([{"field":key,"saw":"Gold","want":"Silver"}])
            )]),
        )
        .await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn field_history_and_news_name_one_change_and_undo_keeps_a_later_name() {
    let office = Office::open().await;
    let who = &office.business.owner;
    super::undo::at_a_terminal(&office, who).await;
    let before = office
        .ok(who, "records/list", json!({"kind":"contact"}))
        .await;
    let add = ask(json!({"agent":"Helper","add":{"name":"Tier","type":"choice"}}));
    let made = office.ok(who, CHANGE, add).await;
    let start = json!({"position":0,"mark":office.business.workspace.to_string()});
    let asked = json!({"after":0,"seen":[start],"wait":false,
        "records":{"revision":before["revision"],"mark":before["mark"]}});
    let news = office.ok(who, "blocks/changes", asked).await;
    assert_eq!(news["records"]["options"], true);
    let history = office
        .ok(who, "records/history", json!({"id":made["mark"]}))
        .await;
    let entry = &history["entries"][0];
    assert_eq!(entry["shape"]["fields"], json!([made["field"]]));
    assert!(entry["run"].is_string());
    let rename = |was: &str, name: &str| {
        ask(json!({"id":made["field"]["id"],"saw":{"name":was},"edit":{"name":name}}))
    };
    let first = office.ok(who, CHANGE, rename("Tier", "Segment")).await;
    assert_eq!(
        office.post(who, CHANGE, rename("Tier", "Level")).await.1["error"],
        "field_changed"
    );
    office.ok(who, CHANGE, rename("Segment", "Level")).await;
    let kept = undo(&office, who, &first["mark"]).await;
    assert_eq!(kept["stayed"][0]["kind"], "field");
    assert_eq!(kept["stayed"][0]["now"], "Level");
    assert_eq!(kept["stayed"][0]["want"], "Tier");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(clippy::disallowed_methods, reason = "queue a removal before a save")]
async fn a_save_waits_for_a_removal_and_cannot_fill_a_field_that_went() {
    use super::accounts::until_waiting;
    let office = Office::open().await;
    let who = &office.business.owner;
    let id = office.add(who, json!({"first_name":"Ada"})).await;
    let made = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"name":"Tier","type":"text"}})),
        )
        .await;
    let field = &made["field"];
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
        CHANGE,
        ask(json!({"id":field["id"],"remove":{"count":0}})),
    );
    tokio::pin!(remove);
    tokio::select! {
        () = until_waiting(&mut held, 1) => (),
        answer = &mut remove => panic!("The removal passed the lock: {answer:?}"),
    }
    let changes = json!([edit(
        &json!(id),
        json!([{"field":field["key"],"want":"Gold"}])
    )]);
    let save = office.post(who, "records/save", super::records::saving(changes));
    tokio::pin!(save);
    tokio::select! {
        () = until_waiting(&mut held, 2) => (),
        answer = &mut save => panic!("The save passed the removal: {answer:?}"),
    }
    held.commit().await.unwrap();
    let (removed, saved) = tokio::join!(remove, save);
    assert_eq!(removed.0, 200);
    assert_eq!(saved.0, 409);
}

/// `reading.test.ts` reads the same table for the page.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_command_saves_what_the_page_reads_for_each_type() {
    let examples: Vec<Value> = serde_json::from_str(include_str!(
        "../../../../crates/actions/src/record/values.json"
    ))
    .unwrap();
    let office = Office::open().await;
    let server = Server::start(&office.db).await;
    let who = &office.business.owner;
    let mut keys = std::collections::HashMap::new();
    for example in &examples {
        let of = example["type"].as_str().unwrap();
        if !keys.contains_key(of) {
            let add = ask(json!({"add":{"name":of,"type":of}}));
            let added = office.ok(who, CHANGE, add).await;
            keys.insert(of, added["field"]["key"].as_str().unwrap().to_owned());
        }
        let key = &keys[of];
        let id = office.add(who, json!({"first_name":"Ada"})).await;
        let typed = format!("{key}={}", example["typed"].as_str().unwrap());
        let line = ["record", "edit", &id, "--version", "1", &typed];
        let answer = server.typed(&who.token, &line).await;
        let mut saved = office.read(who, &id).await[key].take();
        if let Some(money) = saved.as_object_mut() {
            money.remove("total");
        }
        let is_refused = example["refused"] == true;
        assert_eq!(saved, example["value"], "{example}: {answer}");
        assert_eq!(
            answer["error"].is_string(),
            is_refused,
            "{example}: {answer}"
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn field_counts_are_optional_and_count_each_visible_record_once() {
    let office = Office::alone().await;
    let who = &office.business.owner;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let add =
        |name: &str, of: &str| office.ok(who, CHANGE, ask(json!({"add":{"name":name,"type":of}})));
    let score = add("Score", "number").await;
    let score = score["field"]["key"].as_str().unwrap();
    let tick = add("Interested", "yes_no").await;
    let tick = tick["field"]["key"].as_str().unwrap();
    let markets = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"name":"Markets","type":"several",
        "options":[{"name":"East"},{"name":"West"}]}})),
        )
        .await;
    let key = markets["field"]["key"].as_str().unwrap();
    let list = |body| office.ok(&viewer, "records/fields", body);
    let plain = list(json!({"kind":"contact"})).await;
    assert!(plain.get("records").is_none());
    let field = |answer: &Value, key: &str| {
        answer["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == key)
            .unwrap()
            .clone()
    };
    let options = field(&plain, key);
    assert!(options.get("filled").is_none());
    let choices = &options["options"];
    office
        .add(
            who,
            json!({"first_name":"Ada",(score):0,(tick):false,
        (key):[choices[0]["id"],choices[1]["id"]]}),
        )
        .await;
    office.add(who, json!({"first_name":"Bea"})).await;
    let id = office
        .add(who, json!({"first_name":"Cal",(score):4,(tick):true}))
        .await;
    office
        .save(who, json!([{"kind":"contact","id":id,"trash":true}]))
        .await;
    let counts = list(json!({"kind":"contact","counts":true})).await;
    assert_eq!(counts["records"], 2);
    assert_eq!(field(&counts, score)["filled"], 1);
    assert_eq!(field(&counts, tick)["filled"], 0);
    assert_eq!(field(&counts, key)["filled"], 1);
    assert!(field(&counts, "first_name").get("filled").is_none());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn own_options_allow_an_editor_and_move_each_choice_once() {
    let office = Office::open().await;
    let who = &joins(&office.db, &office.business, "editor").await;
    let field = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"type":"several","name":"Rank"}})),
        )
        .await;
    let key = field["field"]["key"].as_str().unwrap();
    let path = "records/options/change";
    let wish = |mut v: Value| {
        v["operation_id"] = json!(Uuid::new_v4());
        v["list"] = json!(format!("contact.{key}"));
        v
    };
    let add = async |name: &str| {
        office
            .ok(who, path, wish(json!({"add":{"name":name}})))
            .await["option"]["id"]
            .clone()
    };
    let a = add("Sílver Moon").await;
    let b = add("Gold").await;
    let duplicate = wish(json!({"add":{"name":" SILVER   moon "}}));
    assert_eq!(
        office.post(who, path, duplicate).await.1["error"],
        "option_name_taken"
    );
    let one = office
        .add(who, json!({"first_name":"Anya",(key):[a]}))
        .await;
    let both = office
        .add(who, json!({"first_name":"Ben",(key):[a,b]}))
        .await;
    let removed = office
        .ok(who, path, wish(json!({"id":a,"remove":{"to":b}})))
        .await;
    assert_eq!(removed["records"], 2);
    assert_eq!(office.read(who, &one).await[key], json!([b]));
    assert_eq!(office.read(who, &both).await[key], json!([b]));
    undo(&office, who, &removed["mark"]).await;
    assert_eq!(office.read(who, &one).await[key], json!([a]));
    assert_eq!(
        office.read(who, &both).await[key].as_array().unwrap().len(),
        2
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_field_save_changes_its_options_and_records_or_nothing() {
    let office = Office::open().await;
    let who = &joins(&office.db, &office.business, "editor").await;
    let made=office.ok(who,CHANGE,ask(json!({"add":{"type":"choice","name":"Rank","options":[{"name":"A"},{"name":"B"},{"name":"C"}]}}))).await;
    let key = made["field"]["key"].as_str().unwrap();
    let field = async || {
        let all = office
            .ok(who, "records/fields", json!({"kind":"contact"}))
            .await;
        let mut field = all["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == key)
            .unwrap()
            .clone();
        field["options"]
            .as_array_mut()
            .unwrap()
            .retain(|o| o["removed"] != true);
        field
    };
    let before = field().await;
    let [a, b, c] = [0, 1, 2].map(|i| before["options"][i]["id"].clone());
    let record = office.add(who, json!({"first_name":"Ada",(key):a})).await;
    let rows = before["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| json!({"id":o["id"],"name":o["name"],"colour":o["colour"]}))
        .collect::<Vec<_>>();
    let mut request = ask(
        json!({"id":before["id"],"saw":{"name":"Rank","ask":false,"options":rows},
        "edit":{"name":"Tier","ask":true,"options":[{"id":c,"name":"Gold","colour":"red"},{"name":"New"},{"id":b,"name":"Silver"},{"id":a,"remove":{}}]}}),
    );
    assert_eq!(
        office.post(who, CHANGE, request.clone()).await.1["error"],
        "option_used"
    );
    assert_eq!(field().await, before);
    request["edit"]["options"][3]["remove"]["to"] = b.clone();
    let saved = office.ok(who, CHANGE, request.clone()).await;
    assert_eq!(office.ok(who, CHANGE, request.clone()).await, saved);
    let after = field().await;
    assert_eq!(after["name"], "Tier");
    assert_eq!(after["ask"], true);
    assert_eq!(after["options"][0]["colour"], "red");
    assert_eq!(after["options"][1]["name"], "New");
    assert_eq!(office.read(who, &record).await[key], b);
    request["saw"]["name"] = json!("Tier");
    request["saw"]["ask"] = json!(true);
    let stale = office.post(who, CHANGE, ask(request)).await.1;
    assert_eq!(stale["error"], "field_changed");
    assert_eq!(stale["now"]["options"][0]["name"], "Gold");
    assert_eq!(field().await, after);
    let back = undo(&office, who, &saved["mark"]).await;
    assert_eq!(field().await, before);
    assert_eq!(office.read(who, &record).await[key], a);
    undo(&office, who, &back["undo"]).await;
    assert_eq!(field().await, after);
    assert_eq!(office.read(who, &record).await[key], b);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn inline_options_save_with_the_value_and_undo_with_it() {
    let office = Office::open().await;
    let who = &joins(&office.db, &office.business, "editor").await;
    let made = office
        .ok(
            who,
            CHANGE,
            ask(json!({"add":{"type":"choice","name":"Rank"}})),
        )
        .await;
    let key = made["field"]["key"].as_str().unwrap();
    let options = async || {
        let all = office
            .ok(who, "records/fields", json!({"kind":"contact"}))
            .await;
        all["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["field"] == key)
            .unwrap()["options"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["removed"] != true)
            .cloned()
            .collect::<Vec<_>>()
    };
    let add =
        json!({"kind":"contact","add":{"first_name":"Ada",(key):{"new":"Silver","colour":"blue"}}});
    let mixed =
        json!([add,{"kind":"contact","add":{"first_name":"Bea","source":{"new":"Conference"}}}]);
    let denied = office
        .post(who, "records/save", super::records::saving(mixed))
        .await;
    assert_eq!(denied.0, 403);
    assert_eq!(options().await, Vec::<Value>::new());
    let refused = json!([add,{"kind":"contact","add":{"unknown":true}}]);
    assert_ne!(office.refused(who, refused).await, Vec::<Value>::new());
    assert_eq!(options().await, Vec::<Value>::new());
    let save = super::records::saving(json!([add]));
    let saved = office.ok(who, "records/save", save.clone()).await;
    assert_eq!(office.ok(who, "records/save", save).await, saved);
    let id = &saved["records"][0]["id"];
    let read = || office.read(who, id.as_str().unwrap());
    assert_eq!(read().await[key], options().await[0]["id"]);
    let back = undo(&office, who, &saved["mark"]).await;
    assert!(options().await.is_empty(), "{back}");
    assert!(read().await[key].is_null());
    undo(&office, who, &back["undo"]).await;
    assert_eq!(read().await[key], options().await[0]["id"]);
    let edits = json!([{"field":key,"saw":read().await[key],"want":{"new":"Gold"}}]);
    let edited = office.save(who, json!([edit(id, edits)])).await;
    assert_eq!(options().await.len(), 2);
    undo(&office, who, &edited["mark"]).await;
    assert_eq!(options().await.len(), 1);
    let another = office.add(who, json!({"first_name":"Ben"})).await;
    let silver = read().await[key].clone();
    let fill = |id: &Value, saw: Value, name: &str| {
        let changes = json!([{"field":key,"saw":saw,"want":{"new":name}}]);
        office.save(who, json!([edit(id, changes)]))
    };
    let (a, b) = tokio::join!(
        fill(id, silver, "Ice Blue"),
        fill(&json!(another), Value::Null, " Íce  BLUE ")
    );
    assert_eq!(options().await.len(), 2, "{a} {b}");
    assert_eq!(read().await[key], office.read(who, &another).await[key]);
}
