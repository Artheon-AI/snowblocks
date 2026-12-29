//! A company that nobody has yet, added with the contact who works there. `links.rs` has the same
//! for a kind that links to companies and to contacts.
use serde_json::{Value, json};
use uuid::Uuid;

use super::records::{Office, saving};
use super::{Business, Person};

fn new(name: &str) -> Value {
    json!({ "new": name })
}

fn joins(id: &Value, company: &Value) -> Value {
    json!([{ "kind": "contact", "id": id, "edit": [{ "field": "companies", "want": company }] }])
}

async fn undo(office: &Office, who: &Person, mark: &Value) -> Value {
    let asked = json!({ "operation_id": Uuid::new_v4(), "id": mark });
    office.ok(who, "records/undo", asked).await
}

async fn read(office: &Office, id: &Value) -> Value {
    let owner = &office.business.owner;
    office.read(owner, id.as_str().unwrap()).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_contact_and_their_new_company_are_one_save() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let nora = json!({ "first_name": "Nora", "owner": admin.account,
        "companies": [{ "new": " Fjellpost ", "job_title": "Buyer" }] });
    let omar = json!({ "first_name": "Omar", "companies": [new("fjellpost")] });
    let both = [&nora, &omar].map(|add| json!({ "kind": "contact", "add": add }));
    let asked = saving(both.to_vec());
    let saved = office.ok(owner, "records/save", asked.clone()).await;

    // The same name twice in one save is one company, as it was typed first.
    let [fjellpost] = &saved["also"].as_array().unwrap()[..] else {
        panic!("There is one new company: {saved}");
    };
    let company = read(&office, &fjellpost["id"]).await;
    assert_eq!(company["name"], "Fjellpost");
    assert_eq!(
        company["owner"],
        json!(admin.account),
        "That of the contact"
    );
    let there = read(&office, &saved["records"][0]["id"]).await;
    let link = json!([{ "id": fjellpost["id"], "job_title": "Buyer" }]);
    assert_eq!(
        (&there["companies"], &there["main_company"]),
        (&link, &fjellpost["id"])
    );
    let there = read(&office, &saved["records"][1]["id"]).await;
    assert_eq!(there["main_company"], fjellpost["id"]);

    // Whoever got no answer asks again and hears the same.
    assert_eq!(office.ok(owner, "records/save", asked).await, saved);

    // Somebody who names one that is there by now is linked to it, whatever the case.
    let add = json!([{ "kind": "contact", "add": { "first_name": "Ada",
        "companies": [new("FJELLPOST")] } }]);
    let ada = office.save(admin, add).await;
    assert_eq!(ada["also"], json!([]));
    let there = read(&office, &ada["records"][0]["id"]).await;
    assert_eq!(there["main_company"], fjellpost["id"]);
    // One in the trash is not there. Another legal form is another name.
    let trash = json!([{ "kind": "company", "id": fjellpost["id"], "trash": true }]);
    office.save(owner, trash).await;
    for name in ["Fjellpost", "Fjellpost AS"] {
        let add = json!({ "kind": "contact", "add": { "first_name": "Ida",
            "companies": [new(name)] } });
        let also = office.save(owner, json!([add])).await["also"].take();
        assert_eq!(also.as_array().unwrap().len(), 1, "{name}");
        assert_eq!(read(&office, &also[0]["id"]).await["name"], name);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_undo_takes_back_a_new_company_unless_somebody_uses_it() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let contact = async |name: &str| {
        let add = json!({ "first_name": name, "companies": [] });
        json!(office.add(owner, add).await)
    };
    let (nora, omar) = (contact("Nora").await, contact("Omar").await);
    let joined = office.save(owner, joins(&nora, &new("Fjellpost"))).await;
    let company = &joined["also"][0]["id"];
    assert_eq!(read(&office, &nora).await["main_company"], *company);

    // Both go back, and both come again.
    let undone = undo(&office, owner, &joined["mark"]).await;
    assert_eq!(
        [&undone["records"], &undone["stayed_count"]],
        [2, 0],
        "{undone}"
    );
    assert_eq!(read(&office, &nora).await["main_company"], Value::Null);
    assert!(read(&office, company).await["trashed_at"].is_string());
    let again = undo(&office, owner, &undone["undo"]).await;
    assert_eq!(
        [&again["records"], &again["stayed_count"]],
        [2, 0],
        "{again}"
    );
    assert_eq!(read(&office, &nora).await["main_company"], *company);
    let undone = undo(&office, owner, &again["undo"]).await;
    assert_eq!(undone["stayed_count"], 0, "{undone}");

    // Somebody else works there since, so only the contact leaves it.
    let joined = office.save(owner, joins(&nora, &new("Harbour"))).await;
    let company = &joined["also"][0]["id"];
    office
        .save(admin, joins(&omar, &json!({ "id": company })))
        .await;
    let undone = undo(&office, owner, &joined["mark"]).await;
    let stayed = [&undone["stayed"][0]["id"], &undone["stayed"][0]["because"]];
    assert_eq!(stayed, [company, &json!("linked")], "{undone}");
    assert_eq!(read(&office, &nora).await["main_company"], Value::Null);
    assert_eq!(read(&office, &omar).await["main_company"], *company);

    // The contact got a job title there since. The link stays, and so does the company.
    let joined = office.save(owner, joins(&nora, &new("Mill"))).await;
    let company = &joined["also"][0]["id"];
    let titled = json!([{ "kind": "contact", "id": nora, "edit": [{ "field": "companies",
        "saw": { "id": company }, "want": { "id": company, "job_title": "Buyer" } }] }]);
    office.save(admin, titled).await;
    let undone = undo(&office, owner, &joined["mark"]).await;
    assert!(
        read(&office, company).await["trashed_at"].is_null(),
        "{undone}"
    );
    let there = read(&office, &nora).await;
    assert_eq!(there["companies"][0]["job_title"], "Buyer");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_does_not_fit_adds_no_company() {
    let office = Office::open().await;
    let Business { owner, .. } = &office.business;
    let nora = office
        .add(
            owner,
            json!({ "first_name": "Nora", "last_name": "Lind", "companies": [] }),
        )
        .await;
    // Somebody changed the name meanwhile, and the answer has what was sent.
    let late = json!([{ "kind": "contact", "id": nora, "edit": [
        { "field": "companies", "want": new("Fjellpost") },
        { "field": "last_name", "saw": "Berg", "want": "Holm" },
    ] }]);
    let problems = office.refused(owner, late).await;
    assert_eq!(
        (problems.len(), &problems[0]["field"]),
        (1, &json!("last_name"))
    );
    for (company, field) in [
        (new("  "), "companies"),
        (json!({ "new": 5 }), "companies"),
        (new(&"n".repeat(201)), "companies"),
        (json!({ "new": "Fjellpost", "shoes": 42 }), "companies"),
    ] {
        let problems = office.refused(owner, joins(&json!(nora), &company)).await;
        let [problem] = &problems[..] else {
            panic!("{company}: {problems:?}");
        };
        let says = ["id", "field", "reason"].map(|part| &problem[part]);
        assert_eq!(says, [&json!(nora), &json!(field), &json!("invalid")]);
        assert_eq!(problem["want"], company);
    }
    let list = json!({ "kind": "company" });
    let list = office.ok(owner, "records/list", list).await;
    assert_eq!(list["count"], 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_name_finds_who_is_called_so_and_who_is_almost() {
    let office = Office::open().await;
    let Business { owner, .. } = &office.business;
    let names = ["Fjellpost", "Fjordpost AS", "Harbour Mill", "Lind"];
    let add = names.map(|name| json!({ "kind": "company", "add": { "name": name } }));
    office.save(owner, add.to_vec().into()).await;
    let nora = json!({ "first_name": "Nora", "last_name": "Lind", "emails": ["nora@x.example"] });
    office.add(owner, nora).await;
    let find = async |kind: &str, name: &str| {
        let called = json!({ "called": { "kind": kind, "name": name } });
        let found = office.ok(owner, "records/similar", called).await;
        let names = |all: &Value| -> Vec<String> {
            let all = all.as_array().into_iter().flatten();
            all.map(|one| one["name"].as_str().unwrap().to_owned())
                .collect()
        };
        (
            names(&found["similar"][0]["records"]),
            names(&found["closest"]),
        )
    };
    let (none, one) = (Vec::<String>::new(), |name: &str| vec![name.to_owned()]);
    let (there, closest) = find("company", "Fjelpost").await;
    assert_eq!(
        (there, &closest[0]),
        (none.clone(), &"Fjellpost".to_owned())
    );
    assert_eq!(find("company", "Lnd").await, (none.clone(), one("Lind")));
    assert_eq!(
        find("company", "fjellpost ltd").await,
        (one("Fjellpost"), none.clone())
    );
    assert_eq!(find("company", "Zebra").await, (none.clone(), none.clone()));
    assert_eq!(
        find("contact", "Nora Lnd").await,
        (none.clone(), one("Nora Lind"))
    );
    assert_eq!(
        find("contact", "NORA@x.example").await,
        (one("Nora Lind"), none)
    );
}
