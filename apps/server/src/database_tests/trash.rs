//! What it means for a record to be in the trash, as a program sends it to the routes. `race` is
//! about many at once.
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::records::{Office, saving};
use super::{Business, Person};

fn trash(kind: &str, id: &Value) -> Value {
    json!({ "kind": kind, "id": id, "trash": true })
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

    // Nobody is like it, and somebody else can have its addresses.
    let draft = json!({ "draft": { "kind": "contact", "add": nora["add"] } });
    let similar = office.ok(owner, "records/similar", draft).await;
    assert_eq!(similar["similar"], json!([]));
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
    let new = (0..500).map(|at| {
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
