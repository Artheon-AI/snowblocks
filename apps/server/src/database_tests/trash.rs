//! What it means for a record to be in the trash, as a program sends it to the routes. `race` is
//! about many at once.
use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::time::{Duration, Instant, sleep};
use uuid::Uuid;

use super::actions::joins;
use super::records::{Office, saving};
use super::{Business, Person};
use crate::native_blocks::crm::KINDS;
use crate::records::tidy;

fn trash(kind: &str, id: &Value) -> Value {
    json!({ "kind": kind, "id": id, "trash": true })
}

fn back(kind: &str, id: &Value) -> Value {
    json!({ "kind": kind, "id": id, "trash": false })
}

fn erasing(ids: impl Into<Value>) -> Value {
    json!({ "operation_id": Uuid::new_v4(), "ids": ids.into() })
}

/// The IDs of one kind, after every answer about its list said the same.
async fn listed(office: &Office, who: &Person, kind: &str) -> Vec<Value> {
    let asked = json!({ "kind": kind });
    let list = office.ok(who, "records/list", asked.clone()).await;
    let ids = office.ok(who, "records/ids", asked).await;
    let rows = list["records"].as_array().unwrap().iter();
    let rows: Vec<_> = rows.map(|one| one["id"].clone()).collect();
    assert_eq!(ids["ids"], json!(rows));
    assert_eq!(list["count"], rows.len());
    rows
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deleted_record_is_out_of_the_way() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let nora = json!({ "kind": "contact", "add": {
        "first_name": "Nora", "last_name": "Lind", "emails": ["Nora@lind.example", "n@home.example"],
        "phones": ["+420 777 123 456"], "linkedin": "linkedin.com/in/nora",
    } });
    let saved = office.save(owner, json!([nora])).await;
    let (id, lind) = (&saved["records"][0]["id"], &saved["also"][0]["id"]);
    let before = office.read(owner, id.as_str().unwrap()).await;

    let gone = saving(json!([trash("contact", id)]));
    let deleted = office.ok(admin, "records/save", gone.clone()).await;
    let answer = json!([{ "kind": "contact", "id": id, "version": 2, "replaced": [] }]);
    assert_eq!(deleted["records"], answer);
    assert_eq!(office.ok(admin, "records/save", gone).await, deleted);
    assert_eq!(listed(&office, owner, "contact").await, [] as [Value; 0]);

    // Whoever has its ID sees everything that it had, and since when it is there.
    let mut now = office.read(owner, id.as_str().unwrap()).await;
    let since = now.as_object_mut().unwrap().remove("trashed_at").unwrap();
    assert!(since.as_str().unwrap().ends_with('Z'), "{since}");
    let mut expected = before.clone();
    expected["version"] = 2.into();
    assert_eq!(now, expected);
    // Before that it was not there.
    let asked = json!({ "ids": [id], "version": 1 });
    let then = office.ok(owner, "records/read", asked).await;
    assert_eq!(then["records"][0], before);
    let history = office.history(owner, id.as_str().unwrap()).await;
    assert_eq!(
        (&history[0]["what"], &history[0]["fields"]),
        (&"deleted".into(), &json!([]))
    );
    let who = history[0]["person"]["username"].as_str().unwrap();
    assert!(who.starts_with("admin-"));

    // Whoever types it again hears where it is, and somebody else can have its addresses.
    let draft = json!({ "draft": { "kind": "contact", "add": nora["add"] } });
    let similar = office.ok(owner, "records/similar", draft).await;
    let [like] = &similar["similar"][0]["records"].as_array().unwrap()[..] else {
        panic!("Only one is like it: {similar}");
    };
    assert_eq!((&like["id"], &like["trashed_at"]), (id, &since));
    assert_eq!(
        like["because"],
        json!(["email", "profile", "name", "phone"])
    );
    let again = office.save(owner, json!([nora])).await;
    let second = &again["records"][0]["id"];
    assert_eq!(again["also"], json!([]), "Their company is still there");
    let read = office.read(owner, second.as_str().unwrap()).await;
    assert_eq!(read["emails"], before["emails"]);
    assert_eq!(read["main_company"], *lind);

    // What is in the trash stays as it is.
    let rename = json!([{ "kind": "contact", "id": id, "edit": [
        { "field": "first_name", "saw": "Nora", "want": "Ina" },
        { "field": "emails", "want": "ina@lind.example" },
    ] }]);
    let problems = office.refused(owner, rename).await;
    let told: Vec<_> = problems.iter().map(|one| &one["reason"]).collect();
    assert_eq!(told, ["trashed"]);
    let twice = office.save(owner, json!([trash("contact", id)])).await;
    assert_eq!(twice["revision"], Value::Null);
    assert_eq!(twice["records"][0]["version"], 2);
    assert_eq!(
        listed(&office, owner, "contact").await,
        std::slice::from_ref(second)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deleted_company_is_found_by_nobody() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = |name: &str, more: Value| {
        let mut add = json!({ "first_name": name });
        add.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        json!({ "kind": "contact", "add": add })
    };
    let nora = contact("Nora", json!({ "emails": ["nora@lind.example"] }));
    let saved = office.save(owner, json!([nora])).await;
    let (nora, lind) = (&saved["records"][0]["id"], &saved["also"][0]["id"]);
    office.save(owner, json!([trash("company", lind)])).await;
    assert_eq!(listed(&office, owner, "company").await, [] as [Value; 0]);

    // The contact keeps the link, and the answer says that nobody should show it.
    let asked = json!({ "ids": [nora] });
    let read = office.ok(owner, "records/read", asked).await;
    let kept = &read["records"][0];
    assert_eq!(kept["version"], 1);
    assert_eq!(kept["main_company"], *lind);
    assert_eq!(read["linked"][0]["id"], *lind);
    assert!(read["linked"][0]["trashed_at"].is_string(), "{read}");

    // Nobody new gets there, by its ID or by its domain, also in the save that deletes it.
    let joining = contact("Omar", json!({ "companies": [{ "id": lind }] }));
    let [problem] = &office.refused(owner, json!([joining])).await[..] else {
        panic!("Only the link is in the way");
    };
    assert_eq!(
        (&problem["reason"], &problem["field"]),
        (&"missing".into(), &"companies".into())
    );
    let omar = contact("Omar", json!({ "emails": ["omar@lind.example"] }));
    let saved = office.save(owner, json!([omar])).await;
    let second = &saved["also"][0]["id"];
    assert!(second.is_string() && second != lind, "{saved}");
    let joining = contact("Pia", json!({ "companies": [{ "id": second }] }));
    let both = json!([joining, trash("company", second)]);
    assert_eq!(office.refused(owner, both).await[0]["reason"], "missing");
    let pia = contact("Pia", json!({ "emails": ["pia@lind.example"] }));
    let saved = office
        .save(owner, json!([pia, trash("company", second)]))
        .await;
    let third = &saved["also"][0]["id"];
    assert!(third.is_string() && third != second, "{saved}");
    assert_eq!(
        listed(&office, owner, "company").await,
        std::slice::from_ref(third)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn many_records_are_deleted_as_one_change() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let new = (0..250).map(|at| {
        json!({ "kind": "contact", "add": { "first_name": format!("Mo {at:03}"),
            "emails": [format!("mo{at}@many.example"), format!("mo{at}@home.example")],
            "companies": [] } })
    });
    let saved = office.save(owner, new.collect()).await;
    let ids = saved["records"].as_array().unwrap().iter();
    let ids: Vec<_> = ids.map(|one| one["id"].clone()).collect();
    let mut all: Vec<_> = ids.iter().map(|id| trash("contact", id)).collect();
    // One that is not there, and nothing of it is saved.
    all[7]["id"] = "00000000-0000-4000-8000-000000000001".into();
    let problems = office.refused(owner, json!(all)).await;
    assert_eq!(
        (&problems[0]["at"], &problems[0]["reason"]),
        (&7.into(), &"missing".into())
    );
    assert_eq!(problems.len(), 1);
    // An address goes from one of them to somebody new in the same save.
    all[7] =
        json!({ "kind": "contact", "add": { "emails": ["MO3@many.example"], "companies": [] } });
    let deleted = office.save(owner, json!(all)).await;
    assert_eq!(deleted["revision"], 2);
    let left = listed(&office, owner, "contact").await;
    assert_eq!(left, [ids[7].clone(), deleted["records"][7]["id"].clone()]);
    let kept = office.read(owner, ids[3].as_str().unwrap()).await;
    assert_eq!(kept["main_email"], "mo3@many.example");

    for wrong in [
        json!([{ "kind": "contact", "id": ids[7], "trash": true, "edit": [{ "field": "first_name", "want": "Bo" }] }]),
        json!([{ "kind": "contact", "trash": true }]),
    ] {
        let (status, _) = office.post(owner, "records/save", saving(wrong)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_comes_back_without_what_somebody_else_has_now() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = json!([{ "kind": "contact", "add": {
        "first_name": "Nora", "emails": ["Nora@lind.example", "n@home.example"],
        "phones": ["+420 777 123 456"], "linkedin": "linkedin.com/in/nora",
    } }]);
    let saved = office.save(owner, nora).await;
    let (id, lind) = (&saved["records"][0]["id"], &saved["also"][0]["id"]);
    let before = office.read(owner, id.as_str().unwrap()).await;
    office
        .save(owner, json!([trash("contact", id), trash("company", lind)]))
        .await;
    let omar = json!([{ "kind": "contact", "add": { "first_name": "Omar", "last_name": "Said",
        "emails": ["nora@LIND.example"] } }]);
    let saved = office.save(owner, omar).await;
    let (omar, other) = (&saved["records"][0]["id"], &saved["also"][0]["id"]);

    let returns = saving(json!([back("contact", id), back("company", lind)]));
    let answer = office.ok(owner, "records/save", returns.clone()).await;
    let [contact, company] = &answer["records"].as_array().unwrap()[..] else {
        panic!("{answer}");
    };
    let has = json!({ "kind": "contact", "id": omar, "name": "Omar Said" });
    let taken = json!([{ "field": "emails", "value": "Nora@lind.example", "has": has }]);
    assert_eq!(
        (&contact["version"], &contact["taken"]),
        (&3.into(), &taken)
    );
    assert_eq!(company["taken"][0]["has"]["id"], *other);
    assert_eq!(office.ok(owner, "records/save", returns).await, answer);

    let now = office.read(owner, id.as_str().unwrap()).await;
    let mut expected = before.clone();
    expected["version"] = 3.into();
    expected["emails"] = json!(["n@home.example"]);
    expected["main_email"] = "n@home.example".into();
    assert_eq!(now, expected);
    // Its other address is its own again.
    let same = json!([{ "kind": "contact", "add": { "emails": ["N@home.example"] } }]);
    assert_eq!(office.refused(owner, same).await[0]["has"]["id"], *id);
    let company = office.read(owner, lind.as_str().unwrap()).await;
    assert_eq!(company["domains"], Value::Null);
    let told = office.history(owner, id.as_str().unwrap()).await;
    assert_eq!(told[0]["what"], "restored");
    assert_eq!(told[0]["fields"].as_array().unwrap().len(), 2, "{told:?}");

    // Every version is what it was then.
    let trashed = [false, true, false];
    for (version, trashed) in (1..).zip(trashed) {
        let asked = json!({ "ids": [id], "version": version });
        let then = office.ok(owner, "records/read", asked).await["records"][0].clone();
        let addresses = if version == 3 { 1 } else { 2 };
        assert_eq!(then["emails"].as_array().unwrap().len(), addresses);
        assert_eq!(then["trashed_at"].is_string(), trashed, "{version}");
    }
    let twice = office.save(owner, json!([back("contact", id)])).await;
    assert_eq!(twice["revision"], Value::Null);
}

/// Whoever is in the trash never takes the place of somebody who is not.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn look_alikes_outside_the_trash_come_first() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let same = |name: &str| {
        json!({ "kind": "contact", "add": { "first_name": name,
        "phones": ["+420 777 123 456"], "companies": [] } })
    };
    let many = office.save(owner, json!(vec![same("Nora"); 7])).await;
    let many = many["records"].as_array().unwrap().iter();
    let gone: Vec<_> = many.map(|one| trash("contact", &one["id"])).collect();
    office.save(owner, json!(gone)).await;
    // They have less in common, and are still first.
    let there = office.save(owner, json!([same("Omar"), same("Mia")])).await;
    let there: Vec<_> = [0, 1].map(|at| &there["records"][at]["id"]).into();
    let draft = json!({ "draft": { "kind": "contact", "add": same("Nora")["add"] } });
    let similar = office.ok(owner, "records/similar", draft).await;
    let records = similar["similar"][0]["records"].as_array().unwrap();
    assert_eq!(records.len(), 5);
    let first: Vec<_> = records[..2].iter().map(|one| &one["id"]).collect();
    assert!(there.iter().all(|id| first.contains(id)), "{similar}");
    let trashed = records.iter().filter(|one| one["trashed_at"].is_string());
    assert_eq!(trashed.count(), 3);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_trash_lists_the_last_one_first() {
    let office = Office::open().await;
    let Business { owner, .. } = &office.business;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let many: Vec<_> = (0..53)
        .map(|at| {
            let name = format!("Person {at}");
            json!({ "kind": "contact", "add": { "first_name": name, "companies": [] } })
        })
        .collect();
    let saved = office.save(owner, json!(many)).await;
    let ids = saved["records"].as_array().unwrap().iter();
    let ids: Vec<_> = ids.map(|one| one["id"].clone()).collect();
    let (together, alone) = ids[..52].split_at(51);
    let gone: Vec<_> = together.iter().map(|id| trash("contact", id)).collect();
    office.save(owner, json!(gone)).await;
    office
        .save(owner, json!([trash("contact", &alone[0])]))
        .await;

    let asked = json!({ "kind": "contact", "trash": true });
    let first = office.ok(&viewer, "records/list", asked.clone()).await;
    let rows = first["records"].as_array().unwrap();
    assert_eq!((&first["count"], rows.len()), (&json!(52), 50));
    assert_eq!(rows[0]["id"], alone[0]);
    assert!(rows.iter().all(|one| one["trashed_at"].is_string()));
    let mut rest = asked.clone();
    rest["cursor"] = first["next"].clone();
    let last = office.ok(&viewer, "records/list", rest).await;
    assert_eq!(last["next"], Value::Null);
    let last = last["records"].as_array().unwrap();
    let listed: Vec<_> = rows
        .iter()
        .chain(last)
        .map(|one| one["id"].clone())
        .collect();
    let only = office.ok(&viewer, "records/ids", asked.clone()).await;
    assert_eq!(only["ids"], json!(listed));
    let mut all = listed.clone();
    all.sort_by_key(Value::to_string);
    let mut expected = ids[..52].to_vec();
    expected.sort_by_key(Value::to_string);
    assert_eq!(all, expected);

    // Nothing of it is in the other list, and what comes back is in that one again.
    assert_eq!(self::listed(&office, owner, "contact").await, ids[52..]);
    office
        .save(owner, json!([back("contact", &alone[0])]))
        .await;
    let now = office.ok(&viewer, "records/list", asked).await;
    assert_eq!(now["count"], 51);
    // The place in one list is none in the other.
    let mut wrong = json!({ "kind": "contact", "cursor": first["next"] });
    let (status, _) = office.post(&viewer, "records/list", wrong.clone()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    wrong["trash"] = true.into();
    office.ok(&viewer, "records/list", wrong).await;
}

/// Every table in the database that has this word somewhere.
#[expect(
    clippy::disallowed_methods,
    reason = "a table that nobody knows of yet counts as well"
)]
pub(super) async fn places_with(office: &Office, word: &str) -> Vec<String> {
    let pool = office.db.pool().unwrap();
    let tables = sqlx::query_scalar!(
        r#"SELECT c.oid::regclass::text AS "table!" FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1"#
    );
    let tables = tables.fetch_all(pool).await.unwrap();
    assert!(tables.len() > 20, "{tables:?}");
    let mut found = Vec::new();
    for table in tables {
        let query = format!("SELECT count(*) FROM {table} t WHERE t::text ILIKE $1");
        let query = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(query));
        let query = query.bind(format!("%{word}%"));
        if query.fetch_one(pool).await.unwrap() > 0 {
            found.push(table);
        }
    }
    found
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_is_left_of_what_was_erased() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let editor = &joins(&office.db, &office.business, "editor").await;
    let word = &format!("w{}", Uuid::new_v4().simple());
    let email = format!("{word}@lind.example");
    let nora = json!({ "kind": "contact", "add": {
        "first_name": word, "last_name": word, "emails": [email], "phones": ["+420 777 123 456"],
        "linkedin": format!("linkedin.com/in/{word}"), "location": word,
    } });
    let adding = saving(json!([nora]));
    let saved = office.ok(owner, "records/save", adding.clone()).await;
    let id = &saved["records"][0]["id"];
    let other = json!([{ "kind": "company", "add": { "name": "Other" } }]);
    let other = &office.save(owner, other).await["records"][0]["id"];
    // Omar works at a company with the word, and somewhere else as well.
    let company = json!([{ "kind": "company", "add": {
        "name": word, "website": format!("{word}.example"), "description": word } }]);
    let company = &office.save(owner, company).await["records"][0]["id"];
    let omar = |more: Value| json!([{ "kind": "contact", "add": { "first_name": "Omar", "companies": more } }]);
    let [both, one] = [
        json!([{ "id": company }, { "id": other }]),
        json!([{ "id": company }]),
    ];
    let both = &office.save(owner, omar(both)).await["records"][0]["id"];
    let one = &office.save(owner, omar(one)).await["records"][0]["id"];
    // So does a deal with both of them.
    let deal = json!([{ "kind": "deal", "add": { "name": word, "company": { "id": company },
        "contacts": [{ "id": id }] } }]);
    let deal = &office.save(owner, deal).await["records"][0]["id"];
    // Each has a history with the word in it.
    let edits = json!([
        { "kind": "deal", "id": deal, "edit": [
            { "field": "name", "saw": word, "want": format!("{word} pilot") } ] },
        { "kind": "contact", "id": id, "edit": [
            { "field": "last_name", "saw": word, "want": format!("{word}-lind") },
            { "field": "emails", "saw": email, "want": null },
            { "field": "emails", "want": format!("{word}@home.example") } ] },
        { "kind": "company", "id": company, "edit": [
            { "field": "description", "saw": word, "want": format!("{word} again") } ] },
    ]);
    let edited = office.save(owner, edits).await;
    assert_eq!(edited["revision"], 7, "{edited}");
    let [task, note, kept] = entries_about(&office, word, id, company, deal, other).await;
    let all = json!([id, company, deal, task, note]);
    let (status, answer) = office
        .post(
            owner,
            "records/erase",
            erasing(json!([id, company, deal, Uuid::nil()])),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let told = answer["problems"].as_array().unwrap().iter();
    let told: Vec<_> = told.map(|one| &one["reason"]).collect();
    assert_eq!(told[..3], ["not_trashed"; 3], "{answer}");
    assert_eq!(told[3..], ["missing"], "{answer}");
    // An undo remembers what it could not put back.
    let later = json!([{ "kind": "company", "id": company, "edit": [
        { "field": "description", "saw": format!("{word} again"), "want": "Later" } ] }]);
    office.save(owner, later).await;
    let undo = json!({ "operation_id": Uuid::new_v4(), "id": edited["mark"] });
    let undone = office.ok(owner, "records/undo", undo).await;
    assert_eq!(undone["stayed_count"], 1, "{undone}");
    let gone = [
        ("contact", id),
        ("company", company),
        ("deal", deal),
        ("task", &task),
        ("note", &note),
    ];
    let gone = gone.map(|(kind, id)| trash(kind, id));
    office.save(owner, json!(gone)).await;
    assert!(places_with(&office, word).await.len() >= 5);

    let (status, _) = office
        .post(editor, "records/erase", erasing(all.clone()))
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let erase = erasing(all.clone());
    let answer = office.ok(admin, "records/erase", erase.clone()).await;
    assert_eq!(answer["ids"], all);
    assert_eq!(office.ok(admin, "records/erase", erase).await, answer);
    assert_eq!(places_with(&office, word).await, [""; 0]);
    let read = office.ok(owner, "records/read", json!({ "ids": all }));
    assert_eq!(read.await["records"], json!([]));

    let kept = office.read(owner, kept.as_str().unwrap()).await;
    assert_eq!(kept["text"], "Kept");
    assert_eq!(kept["about"][0]["id"], *other);
    assert_eq!(kept["about"].as_array().unwrap().len(), 1);

    only_history_stays(&office, id, nora, adding).await;

    // Whoever has another company is at that one now, and that is news.
    let now = office.read(owner, both.as_str().unwrap()).await;
    assert_eq!((&now["main_company"], &now["version"]), (other, &2.into()));
    let told = office.history(owner, both.as_str().unwrap()).await;
    let moved = json!([{ "field": "main_company", "before": company, "after": other }]);
    assert_eq!(told[0]["fields"], moved);
    let now = office.read(owner, one.as_str().unwrap()).await;
    assert_eq!(
        (&now["main_company"], &now["version"]),
        (&Value::Null, &1.into())
    );
}

/// A save can name a record and leave it as it is, as an import does that says everything again.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_save_keeps_nothing_of_a_record_that_it_left_alone() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let named = |name: &str| json!({ "kind": "contact", "add": { "first_name": name } });
    let both = office.save(owner, json!([named("Nora"), named("Omar")]));
    let both = both.await["records"].clone();
    let says = |id: &Value, saw: Value, want: &str| {
        json!({ "kind": "contact", "id": id, "edit": [
            { "field": "first_name", "saw": saw, "want": want }] })
    };
    let (nora, omar) = (&both[0]["id"], &both[1]["id"]);
    let mut asked = saving(json!([
        says(nora, json!("Nora"), "Nora"),
        says(omar, json!("Omar"), "Omid"),
    ]));
    let answer = office.ok(owner, "records/save", asked.clone()).await;
    office.save(owner, json!([trash("contact", nora)])).await;
    office
        .ok(owner, "records/erase", erasing(json!([nora])))
        .await;
    assert_eq!(
        office.ok(owner, "records/save", asked.clone()).await,
        answer
    );
    // Nobody can find out what it said by trying names, because none is the wrong one.
    asked["records"][0] = says(nora, json!("Somebody"), "Else");
    assert_eq!(
        office.ok(owner, "records/save", asked.clone()).await,
        answer
    );
    asked["records"][1] = says(omar, json!("Omar"), "Else");
    let (_, refused) = office.post(owner, "records/save", asked).await;
    assert_eq!(refused["error"], "operation_reused");
}

/// The same save gives the address to somebody new.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_comes_back_hears_who_took_the_address_in_the_same_save() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = |name: &str| {
        json!({ "kind": "contact", "add": { "first_name": name,
            "emails": ["nora@x.example"], "companies": [] } })
    };
    let first = office.save(owner, json!([nora("Nora")])).await["records"][0]["id"].clone();
    office.save(owner, json!([trash("contact", &first)])).await;
    let asked = saving(json!([nora("Nina"), back("contact", &first)]));
    let answer = office.ok(owner, "records/save", asked.clone()).await;
    let has = json!({ "kind": "contact", "id": answer["records"][0]["id"], "name": "Nina" });
    assert_eq!(answer["records"][1]["taken"][0]["has"], has, "{answer}");
    assert_eq!(office.ok(owner, "records/save", asked).await, answer);
}

/// Say that all in the trash went there so many days ago.
async fn days_ago(office: &Office, days: i32) {
    sqlx::query!(
        "WITH company AS (UPDATE companies SET trashed_at = now() - make_interval(days => $2)
            WHERE workspace_id = $1 AND trashed_at IS NOT NULL)
        UPDATE contacts SET trashed_at = now() - make_interval(days => $2)
        WHERE workspace_id = $1 AND trashed_at IS NOT NULL",
        office.business.workspace,
        days,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_server_erases_what_was_in_the_trash_for_30_days() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let new = |name: &str| json!({ "kind": "contact", "add": { "first_name": name } });
    // More than one save can hold, and of both kinds.
    let mut all = Vec::new();
    for _ in 0..6 {
        let mut batch = vec![new("Mo"); 249];
        batch.push(json!({ "kind": "company", "add": { "name": "Old" } }));
        let saved = office.save(owner, json!(batch)).await;
        let ids = saved["records"].as_array().unwrap().iter();
        let ids = ids.map(|one| trash(one["kind"].as_str().unwrap(), &one["id"]));
        let gone: Vec<_> = ids.collect();
        office.save(owner, json!(gone)).await;
        all.extend(gone);
    }
    let last = all.pop().unwrap();
    office
        .save(owner, json!([back("company", &last["id"])]))
        .await;
    days_ago(&office, 31).await;
    office
        .save(owner, json!([trash("company", &last["id"])]))
        .await;

    let tidying = tokio::spawn(tidy(
        office.db.clone(),
        KINDS,
        crate::uploads::Store::default(),
    ));
    let left = || async {
        sqlx::query_scalar!(
            r#"SELECT (SELECT count(*) FROM contacts WHERE workspace_id = $1)
                + (SELECT count(*) FROM companies WHERE workspace_id = $1) AS "left!""#,
            office.business.workspace,
        )
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap()
    };
    let started = Instant::now();
    while left().await > 1 {
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "It takes too long"
        );
        sleep(Duration::from_millis(20)).await;
    }
    tidying.abort();
    let kept = office.read(owner, last["id"].as_str().unwrap()).await;
    assert!(kept["trashed_at"].is_string(), "{kept}");
    // Everybody sees that it was the server.
    let history = office.ok(owner, "records/history", json!({})).await;
    let newest = &history["entries"][0];
    assert_eq!(
        (&newest["source"], &newest["person"]),
        (&"server".into(), &Value::Null)
    );
    assert_eq!(newest["records"][0]["what"], "erased");
}

/// A list without a filter says a number that the saves keep, so here it is counted as well.
async fn counted(office: &Office, contacts: i64, companies: i64) {
    let there = sqlx::query!(
        r#"SELECT (SELECT count(*) FROM contacts WHERE workspace_id = $1 AND trashed_at IS NULL)
                AS "contacts!",
            (SELECT count(*) FROM companies WHERE workspace_id = $1 AND trashed_at IS NULL)
                AS "companies!""#,
        office.business.workspace,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!((there.contacts, there.companies), (contacts, companies));
    for (kind, count) in [("contact", contacts), ("company", companies)] {
        let owner = &office.business.owner;
        let list = office.ok(owner, "records/list", json!({ "kind": kind }));
        assert_eq!(list.await["count"], count, "{kind}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_count_of_a_list_stays_true_in_every_way_a_record_comes_and_goes() {
    let office = Office::open().await;
    let Business { owner, .. } = &office.business;
    let undo = |mark: Value| {
        let asked = json!({ "operation_id": Uuid::new_v4(), "id": mark });
        office.ok(owner, "records/undo", asked)
    };
    counted(&office, 0, 0).await;

    // Three contacts, of whom two bring along a company, and one more company.
    let new = |name: &str, address: &str| json!({ "kind": "contact", "add": { "first_name": name, "emails": [address] } });
    let lone = json!({ "kind": "company", "add": { "name": "Lone" } });
    let all = json!([
        new("Ada", "ada@berg.example"),
        new("Bo", "bo@lind.example"),
        new("Cy", "cy@lind.example"),
        lone
    ]);
    let adding = saving(all);
    let saved = office.ok(owner, "records/save", adding.clone()).await;
    counted(&office, 3, 3).await;
    // Neither a repeated save, nor one that changes nothing, nor an edit, nor a refused one counts.
    office.ok(owner, "records/save", adding).await;
    let [ada, bo, cy, lone] = [0, 1, 2, 3].map(|at| &saved["records"][at]["id"]);
    let edited = json!([{ "field": "first_name", "saw": "Ada", "want": "Ida" }]);
    let edited = json!({ "kind": "contact", "id": ada, "edit": edited });
    office.save(owner, json!([edited])).await;
    office
        .refused(owner, json!([new("Di", "bo@lind.example")]))
        .await;
    counted(&office, 3, 3).await;

    // Both kinds into the trash and one of them back, in one save.
    let gone = json!([
        trash("contact", ada),
        trash("contact", bo),
        trash("company", lone)
    ]);
    let gone = office.save(owner, gone).await;
    counted(&office, 1, 2).await;
    office.save(owner, json!([trash("contact", ada)])).await;
    counted(&office, 1, 2).await;
    office
        .save(owner, json!([back("contact", ada), trash("contact", cy)]))
        .await;
    counted(&office, 1, 2).await;
    // Of the three only two are still in the trash.
    undo(gone["mark"].clone()).await;
    counted(&office, 2, 3).await;
    // This takes everybody away whom that save added and nobody changed since.
    undo(saved["mark"].clone()).await;
    let left = office.ok(owner, "records/list", json!({ "kind": "contact" }));
    let left = left.await["count"].as_i64().unwrap();
    assert!(left < 2, "Nobody was taken back");
    let places = office.ok(owner, "records/list", json!({ "kind": "company" }));
    let places = places.await["count"].as_i64().unwrap();
    counted(&office, left, places).await;

    // Whatever is erased was in the trash, so it is no longer in the number.
    office
        .ok(owner, "records/erase", erasing(json!([cy])))
        .await;
    counted(&office, left, places).await;
    let more = office
        .save(owner, json!([new("Ed", "ed@moss.example")]))
        .await;
    counted(&office, left + 1, places + 1).await;
    let ed = &more["records"][0]["id"];
    office.save(owner, json!([trash("contact", ed)])).await;
    days_ago(&office, 31).await;
    let tidying = tokio::spawn(tidy(
        office.db.clone(),
        KINDS,
        crate::uploads::Store::default(),
    ));
    let started = Instant::now();
    while !office
        .ok(owner, "records/read", json!({ "ids": [ed] }))
        .await["records"]
        .as_array()
        .unwrap()
        .is_empty()
    {
        let in_time = started.elapsed() < Duration::from_secs(20);
        assert!(in_time, "It takes too long");
        sleep(Duration::from_millis(20)).await;
    }
    tidying.abort();
    counted(&office, left, places + 1).await;
}

async fn entries_about(
    office: &Office,
    word: &str,
    id: &Value,
    company: &Value,
    deal: &Value,
    other: &Value,
) -> [Value; 3] {
    let owner = &office.business.owner;
    let about = json!([{"kind":"contact","id":id},{"kind":"company","id":company},{"kind":"deal","id":deal}]);
    let entries = office
        .save(
            owner,
            json!([
                {"kind":"task", "add":{"title":word,"about":about}},
                {"kind":"note", "add":{"title":word,"text":word,"about":about}},
                {"kind":"note", "add":{"text":"Kept","about":[{"kind":"contact","id":id},{"kind":"company","id":other}]}}
            ]),
        )
        .await;
    [0, 1, 2].map(|i: usize| entries["records"][i]["id"].clone())
}

async fn only_history_stays(office: &Office, id: &Value, mut nora: Value, adding: Value) {
    let owner = &office.business.owner;
    // It says when it was here and who did what, and nothing else.
    let history = office.history(owner, id.as_str().unwrap()).await;
    let what: Vec<_> = history.iter().map(|one| &one["what"]).collect();
    assert_eq!(what, ["erased", "deleted", "edited", "edited", "added"]);
    assert!(history.iter().all(|one| one["fields"] == json!([])));
    // The ID and the operation are used up.
    nora["id"] = id.clone();
    assert_eq!(
        office.refused(owner, json!([nora])).await[0]["reason"],
        "used"
    );
    let (status, answer) = office.post(owner, "records/save", adding).await;
    assert_eq!(
        (status, &answer["error"]),
        (StatusCode::CONFLICT, &"operation_reused".into())
    );
}

mod entries;
