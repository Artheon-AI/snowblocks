//! What contacts and companies make of each other, as a program sends it to the routes.
#![expect(
    clippy::needless_pass_by_value,
    reason = "what a test writes down goes straight into a request"
)]
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::super::records::{Office, saving};
use super::super::{Business, Person};

fn contact(fields: Value) -> Value {
    json!({ "kind": "contact", "add": fields })
}

fn company(fields: Value) -> Value {
    json!({ "kind": "company", "add": fields })
}

fn edits(kind: &str, id: &Value, edits: Value) -> Value {
    json!([{ "kind": kind, "id": id, "edit": edits }])
}

/// What it takes to put back everything that a save replaced.
fn undo(kind: &str, saved: &Value) -> Value {
    let replaced = saved["records"][0]["replaced"].as_array().unwrap().iter();
    let back = replaced
        .map(|one| json!({ "field": one["field"], "saw": one["after"], "want": one["before"] }));
    edits(kind, &saved["records"][0]["id"], back.collect())
}

/// The ID of an option of this workspace.
async fn option(office: &Office, list: &str, name: &str) -> String {
    sqlx::query_scalar!(
        r#"SELECT id::text AS "id!" FROM record_options
        WHERE workspace_id = $1 AND list = $2 AND name = $3"#,
        office.business.workspace,
        list,
        name,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap()
}

async fn all(office: &Office, kind: &str) -> Vec<Value> {
    let owner = &office.business.owner;
    let list = office.ok(owner, "records/list", json!({ "kind": kind }));
    list.await["records"].as_array().unwrap().clone()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_contact_brings_their_company_along() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let add = saving(json!([contact(
        json!({ "first_name": "Nora", "emails": ["nora@home@x", "Nora@Northwind.co.uk"] })
    ),]));
    let (status, _) = office.post(owner, "records/save", add).await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Two of one company in one save, and one whose main address says nothing about them.
    let add = saving(json!([
        contact(json!({ "first_name": "Nora", "emails": ["Nora@Northwind.co.uk"] })),
        contact(json!({ "first_name": "Omar", "emails": ["omar@gmail.com", "o@northwind.co.uk"] })),
    ]));
    let saved = office.ok(owner, "records/save", add.clone()).await;
    let [brought] = &saved["also"].as_array().unwrap()[..] else {
        panic!("They share one company: {saved}");
    };
    assert_eq!(brought["kind"], "company");
    let northwind = brought["id"].as_str().unwrap();
    let now = office.read(owner, northwind).await;
    let expected = json!({
        "kind": "company", "id": northwind, "version": 1, "name": "Northwind",
        "website": "northwind.co.uk", "domains": ["northwind.co.uk"],
        "owner": owner.account, "added_by": owner.account,
        "status": now["status"], "created_at": now["created_at"],
    });
    assert_eq!(now, expected);
    for one in saved["records"].as_array().unwrap() {
        let asked = json!({ "ids": [one["id"]] });
        let read = office.ok(owner, "records/read", asked).await;
        let link = json!([{ "id": northwind }]);
        assert_eq!(read["records"][0]["companies"], link);
        assert_eq!(read["records"][0]["main_company"], northwind);
        assert_eq!(read["linked"], json!([expected]));
    }
    let told = &office.history(owner, northwind).await[0];
    assert_eq!(
        (&told["what"], &told["revision"]),
        (&"added".into(), &saved["revision"])
    );
    assert_eq!(office.ok(owner, "records/save", add).await, saved);

    // From then on it is there.
    let pia = contact(json!({ "first_name": "Pia", "emails": ["pia@northwind.co.uk"] }));
    let saved = office.save(owner, json!([pia])).await;
    assert_eq!(saved["also"], json!([]));
    let id = saved["records"][0]["id"].as_str().unwrap();
    assert_eq!(office.read(owner, id).await["main_company"], northwind);
}

/// What `similar` says of the company of a new contact, once it was compared with what a save of the
/// same contact does then.
async fn company_of(office: &Office, fields: Value) -> Value {
    let owner = &office.business.owner;
    let draft = json!({ "draft": { "kind": "contact", "add": fields } });
    let mut said = office.ok(owner, "records/similar", draft).await;
    let said = said["links_to"].take();
    let saved = office.save(owner, json!([contact(fields.clone())])).await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    let company = office.read(owner, id).await["main_company"].take();
    let also = saved["also"].as_array().unwrap();
    assert_eq!(said.is_null(), company.is_null(), "{fields}: {said}");
    if let Some(company) = company.as_str() {
        assert_eq!(office.read(owner, company).await["name"], said["name"]);
        let is_new = also.iter().any(|one| one["id"] == company);
        assert_eq!(said["id"].is_null(), is_new, "{fields}: {said}");
        assert!(is_new || said["id"] == company, "{fields}: {said}");
    }
    said
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_contact_has_a_name_or_an_address() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    for nobody in [json!({}), json!({ "first_name": " ", "location": "Oslo" })] {
        let problems = office.refused(owner, json!([contact(nobody)])).await;
        assert_eq!(
            (&problems[0]["reason"], &problems[0]["field"]),
            (&"invalid".into(), &"name".into())
        );
    }
    let two = json!([
        contact(json!({ "last_name": "Lind" })),
        contact(json!({ "emails": ["a@x.example"] }))
    ]);
    office.save(owner, two).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_adds_a_contact_hears_before_which_company_it_gets() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let of = async |email: &str| company_of(&office, json!({ "emails": [email] })).await;
    let named = |id: &Value, name: &str, domain: &str| json!({ "kind": "company", "id": id, "name": name, "domain": domain });

    assert_eq!(of("nora@gmail.com").await, Value::Null, "free mail");
    let new = of("a@NorthWind.co.uk").await;
    assert_eq!(new, named(&Value::Null, "Northwind", "northwind.co.uk"));
    let known = of("b@northwind.co.uk").await;
    assert!(known["id"].is_string(), "{known}");
    // By the name that the company has now.
    let berg = json!([company(
        json!({ "name": "Berg Studio", "domains": ["berg.example"] })
    )]);
    let berg = office.save(owner, berg).await["records"][0]["id"].clone();
    assert_eq!(
        of("a@berg.example").await,
        named(&berg, "Berg Studio", "berg.example")
    );
    let nobody = json!({ "emails": ["c@berg.example"], "companies": [] });
    assert_eq!(company_of(&office, nobody).await, Value::Null);
    // In the trash it has no domain, so the next one of there gets a new company.
    let trash = json!([{ "kind": "company", "id": berg, "trash": true }]);
    office.save(owner, trash).await;
    assert_eq!(
        of("d@berg.example").await,
        named(&Value::Null, "Berg", "berg.example")
    );

    sqlx::query!(
        "INSERT INTO crm_settings (workspace_id, creates_companies) VALUES ($1, false)",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(of("a@lind.example").await, Value::Null);
    assert_eq!(of("e@northwind.co.uk").await, known);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nobody_brings_a_company_who_should_not() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let own = company(json!({ "name": "Berg" }));
    let berg = office.save(owner, json!([own])).await["records"][0]["id"].clone();
    for (fields, companies) in [
        // Free mail and a host that many share.
        (
            json!({ "emails": ["nora@gmail.com", "nora@facebook.com"] }),
            Value::Null,
        ),
        // Somebody says that they have none, or another one.
        (
            json!({ "emails": ["a@lind.example"], "companies": [] }),
            Value::Null,
        ),
        (
            json!({ "emails": ["b@lind.example"], "companies": [{ "id": berg }] }),
            json!([{ "id": berg }]),
        ),
        (json!({ "first_name": "Nora" }), Value::Null),
    ] {
        let saved = office.save(owner, json!([contact(fields.clone())])).await;
        assert_eq!(saved["also"], json!([]), "{fields}");
        let id = saved["records"][0]["id"].as_str().unwrap();
        assert_eq!(
            office.read(owner, id).await["companies"],
            companies,
            "{fields}"
        );
    }
    // An address that a contact gets later links nothing.
    let id = office.add(owner, json!({ "first_name": "Omar" })).await;
    let edit = json!([{ "field": "emails", "want": "omar@lind.example" }]);
    let saved = office.save(owner, edits("contact", &json!(id), edit)).await;
    assert_eq!(saved["also"], json!([]));
    assert_eq!(office.read(owner, &id).await["companies"], Value::Null);

    // The switch turns off only the creating.
    sqlx::query!(
        "INSERT INTO crm_settings (workspace_id, creates_companies) VALUES ($1, false)",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let domain = json!([{ "field": "domains", "want": "berg.example" }]);
    office.save(owner, edits("company", &berg, domain)).await;
    let two = json!([
        contact(json!({ "emails": ["c@lind.example"] })),
        contact(json!({ "emails": ["d@berg.example"] })),
    ]);
    let saved = office.save(owner, two).await;
    assert_eq!(saved["also"], json!([]));
    let main = [Value::Null, berg];
    for (one, main) in saved["records"].as_array().unwrap().iter().zip(main) {
        let id = one["id"].as_str().unwrap();
        assert_eq!(office.read(owner, id).await["main_company"], main);
    }
    assert_eq!(all(&office, "company").await.len(), 1);
    // Nobody holds the domain, so a company can have it.
    office
        .save(
            owner,
            json!([company(json!({ "website": "lind.example" }))]),
        )
        .await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_is_found_by_the_domain_of_its_website() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let add = json!([company(
        json!({ "website": "https://www.Northwind.example/en" })
    )]);
    let id = office.save(owner, add).await["records"][0]["id"].clone();
    let northwind = id.as_str().unwrap();
    let now = office.read(owner, northwind).await;
    assert_eq!(now["name"], "Northwind");
    assert_eq!(now["website"], "https://www.Northwind.example/en");
    assert_eq!(now["domains"], json!(["northwind.example"]));

    // The new one is part of the same change, and the old one stays.
    let page = json!([{ "field": "website", "saw": now["website"], "want": "north.example" }]);
    let moved = office.save(owner, edits("company", &id, page)).await;
    let both = json!(["north.example", "northwind.example"]);
    assert_eq!(office.read(owner, northwind).await["domains"], both);
    let entry = &office.history(owner, northwind).await[0];
    assert_eq!(
        entry["fields"],
        json!([
            { "field": "domains", "before": null, "after": "north.example" },
            { "field": "website", "before": now["website"], "after": "north.example" },
        ])
    );
    office.save(owner, undo("company", &moved)).await;
    let back = office.read(owner, northwind).await;
    assert_eq!(
        [&back["website"], &back["domains"]],
        [&now["website"], &now["domains"]]
    );

    // Whoever has a domain is named. A page at a shared host is kept and identifies nobody.
    let taken = office
        .refused(
            owner,
            json!([company(
                json!({ "name": "N", "website": "NORTHWIND.example" })
            )]),
        )
        .await;
    assert_eq!(
        (&taken[0]["reason"], &taken[0]["field"]),
        (&"taken".into(), &"domains".into())
    );
    let has = json!({ "kind": "company", "id": northwind, "name": "Northwind" });
    assert_eq!(taken[0]["has"], has);
    let page = company(json!({ "name": "Bakery", "website": "facebook.com/bakery" }));
    let saved = office.save(owner, json!([page.clone(), page])).await;
    let bakery = saved["records"][0]["id"].as_str().unwrap();
    assert_eq!(office.read(owner, bakery).await["domains"], Value::Null);
    for wrong in [
        json!({ "domains": ["facebook.com"], "name": "B" }),
        json!({}),
        json!({ "website": "facebook.com/bakery" }),
    ] {
        let problems = office.refused(owner, json!([company(wrong.clone())])).await;
        assert_eq!(problems[0]["reason"], "invalid", "{wrong}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_contact_works_at_several_companies() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let two = json!([
        company(json!({ "name": "Berg" })),
        company(json!({ "name": "Lind" }))
    ]);
    let saved = office.save(owner, two).await;
    let [berg, lind] = [0, 1].map(|at| saved["records"][at]["id"].clone());
    let nora = json!({ "first_name": "Nora", "companies": [
        { "id": lind, "job_title": "Founder" }, { "id": berg, "job_title": "Adviser" },
    ] });
    let id = &office.add(owner, nora).await;
    assert_eq!(
        office.read(owner, id).await["main_company"],
        lind,
        "The first one is it"
    );

    // The job title changes, and the main company goes. Both are one change.
    let founder = json!({ "id": lind, "job_title": "Founder" });
    let adviser = json!({ "id": berg, "job_title": "Adviser" });
    let partner = json!({ "id": berg, "job_title": "Partner" });
    let edit = json!([
        { "field": "companies", "saw": adviser, "want": partner },
        { "field": "companies", "saw": founder },
    ]);
    office.save(owner, edits("contact", &json!(id), edit)).await;
    let now = office.read(owner, id).await;
    assert_eq!(
        (&now["companies"], &now["main_company"]),
        (&json!([partner]), &berg)
    );
    let asked = json!({ "id": id });
    let told = office.ok(owner, "records/history", asked).await;
    let fields = told["entries"][0]["fields"].as_array().unwrap();
    let main = json!({ "field": "main_company", "before": lind, "after": berg });
    assert!(fields.contains(&main), "{told}");
    assert!(
        !told["entries"].to_string().contains("Lind"),
        "Only their IDs: {told}"
    );
    let named = told["linked"].as_array().unwrap().iter();
    let mut named: Vec<_> = named.map(|one| one["name"].as_str().unwrap()).collect();
    named.sort_unstable();
    assert_eq!(named, ["Berg", "Lind", "Nora"]);
    let version = json!({ "ids": [id], "version": 1 });
    let then = office.ok(owner, "records/read", version).await;
    assert_eq!(then["records"][0]["main_company"], lind);
    assert_eq!(then["records"][0]["companies"].as_array().unwrap().len(), 2);

    // Somebody else changed what they do there.
    let late = json!([{ "field": "companies", "saw": adviser, "want": founder }]);
    let problems = office
        .refused(owner, edits("contact", &json!(id), late))
        .await;
    assert_eq!(problems[0]["reason"], "invalid", "They are two companies");
    let late = json!([{ "field": "companies", "saw": adviser, "want": null }]);
    let problems = office
        .refused(owner, edits("contact", &json!(id), late))
        .await;
    assert_eq!(
        (&problems[0]["reason"], &problems[0]["saved"]),
        (&"changed".into(), &partner)
    );

    // A company of others is like one that never was.
    let other = Business::start(&office.db).await.owner;
    let theirs = office
        .save(&other, json!([company(json!({ "name": "Theirs" }))]))
        .await;
    for id in [
        &theirs["records"][0]["id"],
        &"00000000-0000-4000-8000-000000000001".into(),
    ] {
        let linked = contact(json!({ "companies": [{ "id": id }] }));
        let problems = office.refused(owner, json!([linked])).await;
        assert_eq!(
            (&problems[0]["reason"], &problems[0]["field"]),
            (&"missing".into(), &"companies".into())
        );
    }
    // One of the same save is there.
    let id = "00000000-0000-4000-8000-000000000002";
    let both = json!([
        contact(json!({ "first_name": "Omar", "companies": [{ "id": id }] })),
        { "kind": "company", "id": id, "add": { "name": "New" } },
    ]);
    office.save(owner, both).await;
    // The list brings each company once.
    let list = office
        .ok(owner, "records/list", json!({ "kind": "contact" }))
        .await;
    assert_eq!(list["linked"].as_array().unwrap().len(), 2, "{list}");
}

/// Two contacts and a company can have one number, and only one of them a profile.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_number_can_be_shared_and_a_profile_cannot() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let id = &office
        .add(
            owner,
            json!({
                "first_name": "Nora", "emails": ["c@x.example", "a@x.example", "b@x.example"],
                "phones": ["+420 777 123 456", "00420 222 111 000"],
                "linkedin": "https://www.linkedin.com/in/Nora-Lind",
            }),
        )
        .await;
    let now = office.read(owner, id).await;
    assert_eq!(now["main_email"], "c@x.example", "The first one is it");
    assert_eq!(now["main_phone"], "+420 777 123 456");
    assert_eq!(
        now["phones"],
        json!(["00420 222 111 000", "+420 777 123 456"])
    );

    // Two people add one each at the same moment, from the same version.
    let more = |field: &str, want: &str| {
        edits(
            "contact",
            &json!(id),
            json!([{ "field": field, "want": want }]),
        )
    };
    tokio::join!(
        office.save(owner, more("emails", "d@x.example")),
        office.save(admin, more("emails", "e@x.example")),
    );
    let emails = office.read(owner, id).await["emails"].clone();
    assert_eq!(emails.as_array().unwrap().len(), 5, "{emails}");

    // Another way to write it is the same number, and takes the place of the old one.
    let other = json!([{ "field": "phones", "saw": "+420 777 123 456", "want": "+420777123456" }]);
    let saved = office
        .save(owner, edits("contact", &json!(id), other))
        .await;
    let main = json!({ "field": "main_phone", "before": "+420 777 123 456",
        "after": "+420777123456" });
    assert!(
        saved["records"][0]["replaced"]
            .as_array()
            .unwrap()
            .contains(&main),
        "{saved}"
    );
    let gone = json!([{ "field": "phones", "saw": "+420777123456" }]);
    office.save(owner, edits("contact", &json!(id), gone)).await;
    let now = office.read(owner, id).await;
    assert_eq!(now["phones"], json!(["00420 222 111 000"]));
    assert_eq!(now["main_phone"], "00420 222 111 000");

    let same = json!({ "name": "Lind", "phones": ["+420222111000"], "emails": ["info@x.example"],
        "linkedin": "linkedin.com/company/lind" });
    office.save(owner, json!([company(same)])).await;
    let twice = json!([
        contact(json!({ "first_name": "Ida", "phones": ["+420222111000"],
                "linkedin": "cz.linkedin.com/in/nora-lind/" })),
        contact(json!({ "emails": ["INFO@x.example"] })),
        contact(json!({ "first_name": "Ola", "linkedin": "linkedin.com/company/other" })),
    ]);
    let problems = office.refused(owner, twice).await;
    let told: Vec<_> = problems
        .iter()
        .map(|one| [&one["reason"], &one["field"], &one["has"]["name"]].map(|one| one.as_str()))
        .collect();
    assert_eq!(
        told,
        [
            [Some("taken"), Some("linkedin"), Some("Nora")],
            [Some("taken"), Some("emails"), Some("Lind")],
            [Some("invalid"), Some("linkedin"), None],
        ]
    );
    // Whoever gives it up lets somebody else have it.
    let gone = json!([{ "field": "linkedin", "saw": now["linkedin"] }]);
    office.save(owner, edits("contact", &json!(id), gone)).await;
    let free = json!({ "first_name": "Ida", "linkedin": "linkedin.com/in/nora-lind" });
    office.save(owner, json!([contact(free)])).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_starts_with_its_owner_and_a_status() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let [prospect, customer] = [
        option(&office, "status", "Prospect").await,
        option(&office, "status", "Customer").await,
    ];
    let finance = option(&office, "industry", "Finance").await;

    // The company that a contact brings along has their owner and their status.
    let nora = json!({ "emails": ["nora@lind.example"], "status": customer,
        "owner": admin.account });
    let saved = office.save(owner, json!([contact(nora)])).await;
    let lind = office
        .read(owner, saved["also"][0]["id"].as_str().unwrap())
        .await;
    assert_eq!(lind["status"], *customer);
    assert_eq!(
        [&lind["owner"], &lind["added_by"]],
        [&json!(admin.account), &json!(owner.account)]
    );
    let nobody = office
        .add(owner, json!({ "first_name": "Omar", "owner": null }))
        .await;
    let asked = json!({ "ids": [nobody, lind["id"]] });
    let read = office.ok(owner, "records/read", asked).await;
    let omar = &read["records"][0];
    assert_eq!(
        (&omar["owner"], &omar["status"]),
        (&Value::Null, &json!(prospect))
    );
    // Whoever is named is there once, with the name that they have now.
    let people = read["people"].as_array().unwrap();
    assert_eq!(people.len(), 2, "{people:?}");
    assert!(
        people
            .iter()
            .all(|one| one["left"] == false && one["username"].is_string())
    );

    let change = json!([
        { "field": "industry", "want": finance },
        { "field": "employees", "want": 12 },
        { "field": "description", "want": "Two lines,\r\nboth kept." },
        { "field": "location", "want": "Brno" },
    ]);
    let saved = office
        .save(owner, edits("company", &lind["id"], change))
        .await;
    let now = office.read(owner, lind["id"].as_str().unwrap()).await;
    assert_eq!(now["description"], "Two lines,\nboth kept.");
    assert_eq!(
        [&now["employees"], &now["location"]],
        [&json!(12), &json!("Brno")]
    );
    office.save(owner, undo("company", &saved)).await;
    assert_eq!(
        office.read(owner, lind["id"].as_str().unwrap()).await["employees"],
        Value::Null
    );

    let stranger = Business::start(&office.db).await.owner;
    let hers = json!(option(&office, "source", "Event").await);
    for (field, saw, want, reason) in [
        // The status is needed, and it is one of its own list.
        ("status", json!(customer), Value::Null, "invalid"),
        ("status", json!(customer), json!(finance), "invalid"),
        ("status", json!(customer), hers, "invalid"),
        (
            "owner",
            json!(admin.account),
            json!(stranger.account),
            "missing",
        ),
        ("employees", Value::Null, json!(-3), "invalid"),
        // Nobody changes who added it.
        (
            "added_by",
            json!(owner.account),
            json!(admin.account),
            "invalid",
        ),
        (
            "created_at",
            now["created_at"].clone(),
            Value::Null,
            "invalid",
        ),
    ] {
        let edit = json!([{ "field": field, "saw": saw, "want": want }]);
        let problems = office
            .refused(owner, edits("company", &lind["id"], edit))
            .await;
        assert_eq!(
            (&problems[0]["reason"], &problems[0]["field"]),
            (&reason.into(), &field.into())
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_left_is_still_named() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let lind = office
        .save(admin, json!([company(json!({ "name": "Lind" }))]))
        .await["records"][0]
        .clone();
    // What they own can be changed.
    sqlx::query!("DELETE FROM memberships WHERE id = $1", admin.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    let edit = json!([{ "field": "location", "want": "Praha" }]);
    office
        .save(owner, edits("company", &lind["id"], edit))
        .await;
    let read = office
        .ok(owner, "records/read", json!({ "ids": [lind["id"]] }))
        .await;
    let left = read["people"]
        .as_array()
        .unwrap()
        .iter()
        .find(|one| one["left"] == true);
    assert_eq!(left.unwrap()["account_id"], json!(admin.account));
}

/// Nobody can add a field yet, so the test does. From then on it is like one of ours.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_field_of_a_team_is_like_ours() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let there = Business::start(&office.db).await.owner;
    let gold = sqlx::query_scalar!(
        r#"WITH fields AS (INSERT INTO record_fields (workspace_id, kind, key, name, type, place)
            SELECT $1, 'contact', 'own.' || type, name, type, place FROM (VALUES
                ('choice', 'Plan', 1), ('number', 'Seats', 2), ('date', 'Renews', 3),
                ('person', 'Trainer', 4), ('text', 'Shoe size', 5)) own (type, name, place))
        INSERT INTO record_options (workspace_id, list, name, colour, place)
        VALUES ($1, 'contact.own.choice', 'Gold', 'amber', 1) RETURNING id::text AS "id!""#,
        office.business.workspace,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    let nora = json!({ "first_name": "Nora", "own.choice": gold, "own.number": 2.0,
        "own.date": "2027-01-31", "own.person": admin.account, "own.text": " 38 " });
    let id = &office.add(owner, nora).await;
    let read = office
        .ok(owner, "records/read", json!({ "ids": [id] }))
        .await;
    let now = &read["records"][0];
    let says = ["choice", "number", "date", "person", "text"].map(|of| &now[format!("own.{of}")]);
    let expected = json!([gold, 2, "2027-01-31", admin.account, "38"]);
    assert_eq!(json!(says), expected);
    assert_eq!(
        read["people"].as_array().unwrap().len(),
        2,
        "The trainer is one of them"
    );

    // Two people change different ones, one of them wants what is no longer so, and undo works.
    let change = |field: &str, saw: Value, want: Value| {
        edits(
            "contact",
            &json!(id),
            json!([{ "field": field, "saw": saw, "want": want }]),
        )
    };
    let (seats, _) = tokio::join!(
        office.save(owner, change("own.number", json!(2), json!(3.5))),
        office.save(admin, change("own.text", json!("38"), json!("39"))),
    );
    let late = change("own.number", json!(2), json!(4));
    let problems = office.refused(admin, late).await;
    assert_eq!(
        (&problems[0]["reason"], &problems[0]["saved"]),
        (&"changed".into(), &json!(3.5))
    );
    office.save(owner, undo("contact", &seats)).await;
    let now = office.read(owner, id).await;
    assert_eq!(
        [&now["own.number"], &now["own.text"]],
        [&json!(2), &json!("39")]
    );
    let told = &office.history(owner, id).await[0]["fields"];
    assert_eq!(
        told,
        &json!([{ "field": "own.number", "before": 3.5, "after": 2 }])
    );
    let then = office
        .ok(owner, "records/read", json!({ "ids": [id], "version": 1 }))
        .await;
    assert_eq!(then["records"][0]["own.text"], "38");

    for (field, saw, want, reason) in [
        ("own.choice", json!(gold), json!("Gold"), "invalid"),
        ("own.number", json!(2), json!("three"), "invalid"),
        (
            "own.date",
            json!("2027-01-31"),
            json!("2027-02-30"),
            "invalid",
        ),
        (
            "own.person",
            json!(admin.account),
            json!(there.account),
            "missing",
        ),
        ("own.unknown", Value::Null, json!("x"), "invalid"),
    ] {
        let problems = office.refused(owner, change(field, saw, want)).await;
        assert_eq!(problems[0]["reason"], reason, "{field}");
        assert_eq!(problems[0]["field"], field);
    }
    // Other businesses have none of them.
    let theirs = json!([contact(json!({ "own.text": "38" }))]);
    assert_eq!(office.refused(&there, theirs).await[0]["reason"], "invalid");

    describes_the_fields_of_a_team(&office, &there).await;
}

async fn describes_the_fields_of_a_team(office: &Office, there: &Person) {
    let owner = &office.business.owner;
    let asked = json!({ "kind": "contact" });
    let fields = office.ok(owner, "records/fields", asked.clone()).await;
    let fields = fields["fields"].as_array().unwrap();
    let plan = fields
        .iter()
        .find(|one| one["field"] == "own.choice")
        .unwrap();
    assert_eq!(
        (&plan["name"], &plan["type"]),
        (&"Plan".into(), &"choice".into())
    );
    assert_eq!(plan["options"][0]["name"], "Gold");
    let status = fields.iter().find(|one| one["field"] == "status").unwrap();
    assert_eq!(status["options"].as_array().unwrap().len(), 4);
    assert_eq!(status["needed"], true);
    let ours = office.ok(there, "records/fields", asked).await;
    assert_eq!(fields.len(), ours["fields"].as_array().unwrap().len() + 5);
}

/// Whoever only looks alike is added. The question is asked with a draft and about saved ones.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_looks_alike_is_found_with_the_reason() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let there = Business::start(&office.db).await.owner;
    let two = json!([
        company(
            json!({ "name": "Příklad s.r.o.", "website": "priklad.example",
            "phones": ["777 123 456"] })
        ),
        company(json!({ "name": "Lind & Co." })),
    ]);
    let saved = office.save(owner, two.clone()).await;
    office.save(&there, two).await;
    let [priklad, lind] = [0, 1].map(|at| saved["records"][at]["id"].clone());
    let nora = |companies: Value| {
        contact(json!({ "first_name": "Nóra", "last_name": "LIND", "companies": companies }))
    };
    let mut omar = nora(json!([]));
    omar["add"] = json!({ "first_name": "Omar", "emails": ["omar@x.example"], "companies": [],
        "phones": ["+420 777 123 456"], "linkedin": "linkedin.com/in/omar" });
    let four = json!([
        nora(json!([{ "id": priklad }])),
        nora(json!([{ "id": lind }])),
        nora(json!([])),
        omar,
    ]);
    let saved = office.save(owner, four).await;
    let [at_priklad, at_lind, nowhere, omar] =
        [0, 1, 2, 3].map(|at| saved["records"][at]["id"].clone());

    let like = async |draft: Value| {
        let (kind, add) = (&draft["kind"], &draft["add"]);
        let asked = json!({ "draft": { "kind": kind, "add": add } });
        let found = office.ok(owner, "records/similar", asked).await;
        let similar = found["similar"].as_array().unwrap();
        let records = similar
            .first()
            .map(|one| one["records"].as_array().unwrap().clone());
        let records = records.unwrap_or_default().into_iter();
        let mut told: Vec<_> = records
            .map(|one| (one["id"].clone(), one["because"].clone()))
            .collect();
        told.sort_by_key(|(id, _)| id.to_string());
        told
    };
    let sorted = |mut all: Vec<(Value, Value)>| {
        all.sort_by_key(|(id, _)| id.to_string());
        all
    };
    let name = || json!(["name"]);
    for (draft, expected) in [
        // Two people with one name at different companies are two.
        (
            nora(json!([{ "id": lind }])),
            vec![(at_lind.clone(), name()), (nowhere.clone(), name())],
        ),
        (
            nora(json!([])),
            vec![
                (at_priklad, name()),
                (at_lind, name()),
                (nowhere.clone(), name()),
            ],
        ),
        (
            contact(
                json!({ "first_name": "Omar", "emails": ["OMAR@x.example", "half@"],
                "phones": ["00421 777 123 456"], "linkedin": "https://linkedin.com/in/Omar/" }),
            ),
            vec![(omar.clone(), json!(["email", "profile", "name", "phone"]))],
        ),
        // A contact with the number of a company is not that company.
        (
            contact(json!({ "phones": ["777123456"] })),
            vec![(omar.clone(), json!(["phone"]))],
        ),
        (
            company(json!({ "name": "PRIKLAD, a.s." })),
            vec![(priklad.clone(), name())],
        ),
        (
            company(json!({ "website": "https://www.priklad.example/en" })),
            vec![(priklad.clone(), json!(["domain", "name"]))],
        ),
        (company(json!({ "name": "Lind Ltd" })), vec![(lind, name())]),
        // Nothing but a legal form is no name.
        (company(json!({ "name": "Ltd." })), vec![]),
        (contact(json!({ "first_name": "Pia" })), vec![]),
    ] {
        assert_eq!(like(draft.clone()).await, sorted(expected), "{draft}");
    }

    let asked = json!({ "ids": [nowhere, omar, priklad, "00000000-0000-4000-8000-000000000001"] });
    let found = office.ok(owner, "records/similar", asked).await;
    let [one] = &found["similar"].as_array().unwrap()[..] else {
        panic!("Nobody is like the others: {found}");
    };
    assert_eq!(
        (&one["id"], one["records"].as_array().unwrap().len()),
        (&nowhere, 2)
    );
    assert_eq!(one["records"][0]["name"], "Nóra LIND");
    let many = json!({ "ids": vec!["x"; 101] });
    let (status, _) = office.post(owner, "records/similar", many).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// A name says who somebody is, and never more of it than there is.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_has_the_very_same_name_comes_first() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = |at: u8| format!("00000000-0000-4000-8000-0000000000{at:02x}");
    let named = |at: u8, first: &str, phone: &str| {
        json!({ "kind": "contact", "id": id(at), "add": {
            "first_name": first, "last_name": "Lind", "phones": [phone], "companies": [] } })
    };
    let mut all: Vec<_> = (1..=6)
        .map(|at| named(at, "Nóra", "+421 777 123 456"))
        .collect();
    all.push(named(9, "Nora", "+420 777 000 001"));
    all.push(named(10, "Omar", "+420 777 123 456"));
    // Two letters at the end of a person are their name, and of a company its legal form.
    all.push(contact(
        json!({ "first_name": "Maria", "last_name": "Sá", "companies": [] }),
    ));
    office.save(owner, json!(all)).await;
    let like = async |fields: Value| {
        let asked = json!({ "draft": { "kind": "contact", "add": fields } });
        let found = office.ok(owner, "records/similar", asked).await;
        let first = found["similar"][0]["records"].as_array().cloned();
        let ids = first.unwrap_or_default().into_iter();
        ids.map(|one| one["id"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let same = like(json!({ "first_name": "Nora", "last_name": "Lind" })).await;
    assert_eq!((same.len(), same.contains(&id(9))), (5, true), "{same:?}");
    let same = like(json!({ "phones": ["+420 777 123 456"] })).await;
    assert_eq!((same.len(), same.contains(&id(10))), (5, true), "{same:?}");
    // The same number also comes before a similar one where names leave little room.
    let half = json!({ "first_name": "Omar", "last_name": "Lind", "phones": ["+420 777 123 456"] });
    let namesakes: Vec<_> = (11..=13)
        .map(|at| named(at, "Omar", "+420 777 000 002"))
        .collect();
    office.save(owner, json!(namesakes)).await;
    office
        .save(owner, json!([named(20, "Pia", "+420 777 123 456")]))
        .await;
    let same = like(half).await;
    assert_eq!((same.len(), same.contains(&id(20))), (5, true), "{same:?}");
    assert_eq!(like(json!({ "first_name": "Maria" })).await, [""; 0]);
    assert_eq!(
        like(json!({ "first_name": "Maria", "last_name": "Sa" }))
            .await
            .len(),
        1
    );
}

/// Nobody says at which company, because the address does.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_namesake_at_another_company_is_somebody_else() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = |email: &str| json!({ "first_name": "Nora", "emails": [email] });
    let there = office.add(owner, nora("nora@lind.example")).await;
    let like = async |fields: Value| {
        let asked = json!({ "draft": { "kind": "contact", "add": fields } });
        let found = office.ok(owner, "records/similar", asked).await;
        found["similar"][0]["records"][0]["id"].clone()
    };
    assert_eq!(like(nora("n.berg@lind.example")).await, *there);
    office
        .add(owner, json!({ "emails": ["a@berg.example"] }))
        .await;
    assert_eq!(like(nora("nora@berg.example")).await, Value::Null);
    // Nobody is at a company that is not there yet.
    assert_eq!(like(nora("nora@new.example")).await, Value::Null);
}

/// The timeline of a company has what happened to whoever is linked to it now, and to nobody else.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_tells_what_happened_to_its_contacts() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let there = Business::start(&office.db).await.owner;
    let berg = json!([company(json!({ "name": "Berg" }))]);
    let berg = office.save(owner, berg).await["records"][0]["id"].clone();
    let at_berg = |name: String| {
        let companies = json!([{ "id": berg }]);
        contact(json!({ "first_name": name, "companies": companies }))
    };
    // More of one save than one answer has, so the place to go on is in the middle of it.
    let many: Vec<_> = (0..30).map(|at| at_berg(format!("N{at}"))).collect();
    let saved = office.save(owner, json!(many)).await;
    let ids = saved["records"].as_array().unwrap().iter();
    let ids: Vec<_> = ids.map(|one| one["id"].clone()).collect();
    let moved = json!([{ "field": "location", "want": "Oslo" }]);
    office.save(owner, edits("contact", &ids[0], moved)).await;
    let left = json!([{ "field": "companies", "saw": { "id": berg } }]);
    office.save(owner, edits("contact", &ids[1], left)).await;
    let site = json!([{ "field": "website", "want": "berg.example" }]);
    office.save(owner, edits("company", &berg, site)).await;
    // Another workspace can have the same IDs.
    let mut same = at_berg("Secret".to_owned());
    same["id"] = ids[0].clone();
    let mut theirs = company(json!({ "name": "Berg" }));
    theirs["id"] = berg.clone();
    office.save(&there, json!([theirs, same])).await;

    let (mut told, mut cursor) = (Vec::new(), Value::Null);
    loop {
        let asked = json!({ "id": berg, "cursor": cursor });
        let mut page = office.ok(owner, "records/history", asked).await;
        assert_eq!(page["kind"], "company");
        let entries = page["entries"].as_array().unwrap();
        assert!(entries.len() <= 25);
        let linked = page["linked"].as_array().unwrap();
        for one in entries {
            assert!(linked.iter().any(|record| record["id"] == one["record_id"]));
            told.push((one["what"].clone(), one["record_id"].clone()));
        }
        cursor = page["next"].take();
        if cursor.is_null() {
            break;
        }
    }
    let mut expected = vec![
        (json!("edited"), berg.clone()),
        (json!("edited"), ids[0].clone()),
    ];
    let added = ids.iter().filter(|id| **id != ids[1]);
    expected.extend(added.map(|id| (json!("added"), id.clone())));
    expected.push((json!("added"), berg.clone()));
    assert_eq!(told, expected);

    // One field of the company itself.
    let asked = json!({ "id": berg, "fields": ["website", "location"] });
    let told = office.ok(owner, "records/history", asked).await;
    let entries = told["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 1, "{told}");
    assert_eq!(entries[0]["what"], "edited");
}
