//! How somebody asks for a list in words and finds one record, in a terminal and through an agent.
use serde_json::{Value, json};

use super::door::{Access, Door};
use super::records::in_a_terminal;
use super::work::{agent, call};
use crate::database_tests::actions::Server;
use crate::database_tests::{Business, Person};

struct Asking<'a> {
    door: &'a Door,
    server: Server,
    owner: &'a Person,
    theirs: Access,
}

impl<'a> Asking<'a> {
    async fn start(door: &'a Door, business: &'a Business) -> Self {
        // Only a browser connects an agent.
        let theirs = agent(door, &business.owner).await;
        in_a_terminal(&door.db, &business.owner).await;
        Self {
            door,
            server: Server::start(&door.db).await,
            owner: &business.owner,
            theirs,
        }
    }

    async fn typed(&self, line: &[&str]) -> Value {
        self.server.typed(&self.owner.token, line).await
    }

    async fn call(&self, tool: &str, given: Value) -> (Value, bool) {
        call(self.door, &self.theirs, tool, given).await
    }

    async fn add(&self, kind: &str, records: Value) -> Vec<Value> {
        let given = json!({ "kind": kind, "records": records });
        let (mut added, failed) = self.call("record_add", given).await;
        assert!(!failed, "{added}");
        added["records"].as_array_mut().map(std::mem::take).unwrap()
    }
}

fn names(list: &Value) -> Vec<&str> {
    let Some(records) = list["records"].as_array() else {
        panic!("This is no list: {list}");
    };
    records
        .iter()
        .map(|one| one["name"].as_str().unwrap())
        .collect()
}

/// The ID of the option that people call this.
fn id_of(all: &Value, name: &str) -> Value {
    let mut all = all.as_array().unwrap().iter();
    all.find(|one| one["name"] == name).unwrap()["id"].clone()
}

/// Two companies and three contacts, and what they are called by the owner of the workspace.
async fn small_office(asking: &Asking<'_>) -> (Vec<Value>, Vec<Value>) {
    let companies = json!([
        { "name": "Berg Studio", "status": "Customer", "employees": 60, "domains": ["berg.example"] },
        { "name": "Lind", "status": "Partner", "employees": 8, "location": "Oslo" },
    ]);
    let companies = asking.add("company", companies).await;
    let contacts = json!([
        { "name": "Nora Berg", "companies": ["Berg Studio"], "emails": ["nora@berg.example"],
          "phones": ["+46 70 174 06 33"], "location": "Göteborg" },
        { "name": "Omar Haddad", "companies": [], "owner": null },
        { "name": "Zoë Čapek", "companies": [{ "company": "Lind", "job_title": "Buyer" }],
          "location": "Praha 7", "source": "Event" },
    ]);
    let contacts = asking.add("contact", contacts).await;
    (companies, contacts)
}

/// Whichever way it is asked, the same list comes back.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_condition_in_words_finds_what_the_filter_of_a_program_finds() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let asking = Asking::start(&door, &business).await;
    let (companies, contacts) = small_office(&asking).await;
    let mine = contacts[0]["owner"]["username"].as_str().unwrap();
    let said = asking
        .typed(&["api", "describeFields", "--kind", "contact"])
        .await;
    let fields = said["fields"].as_array().unwrap();
    let of = |field: &str, option: &str| {
        let field = fields.iter().find(|one| one["field"] == field);
        id_of(&field.unwrap()["options"], option)
    };
    let (customer, event) = (of("status", "Customer"), of("source", "Event"));
    let me = json!(business.owner.account);
    let filter =
        |field: &str, is: &str, value: Value| json!({ "field": field, "is": is, "value": value });

    let (nora, omar, zoe) = ("Nora Berg", "Omar Haddad", "Zoë Čapek");
    let not_me = format!("owner is not {mine}");
    for (words, same, fits) in [
        (
            "status is Customer",
            filter("status", "is", customer.clone()),
            &[nora][..],
        ),
        // Whoever says nothing is no customer either.
        (
            "Status is not customer",
            filter("status", "is_not", customer),
            &[omar, zoe],
        ),
        ("source is event", filter("source", "is", event), &[zoe]),
        (&not_me, filter("owner", "is_not", me), &[omar]),
        (
            "location contains PRAHA",
            filter("location", "contains", json!("PRAHA")),
            &[zoe],
        ),
        (
            "name contains capek",
            filter("name", "contains", json!("capek")),
            &[zoe],
        ),
        (
            "phones is empty",
            filter("phones", "empty", Value::Null),
            &[omar, zoe],
        ),
        (
            "phones is filled in",
            filter("phones", "filled", Value::Null),
            &[nora],
        ),
        (
            "main_company is \"Berg Studio\"",
            filter("main_company", "is", companies[0]["id"].clone()),
            &[nora],
        ),
        (
            "companies is not Lind",
            filter("companies", "is_not", companies[1]["id"].clone()),
            &[nora, omar],
        ),
        (
            "companies.job_title contains buy",
            filter("companies.job_title", "contains", json!("buy")),
            &[zoe],
        ),
        (
            "created_at in the last 30 days",
            filter("created_at", "in_last", json!(30)),
            &[nora, omar, zoe],
        ),
        (
            "created_at more than 30 days ago",
            filter("created_at", "more_than_ago", json!(30)),
            &[],
        ),
        (
            "created_at before 2026-01-01",
            filter("created_at", "before", json!("2026-01-01")),
            &[],
        ),
        (
            "created_at after 2026-01-01",
            filter("created_at", "after", json!("2026-01-01")),
            &[nora, omar, zoe],
        ),
    ] {
        let typed = asking
            .typed(&["record", "list", "contact", "--where", words])
            .await;
        assert_eq!(names(&typed), fits, "{words}");
        let given = json!({ "kind": "contact", "where": [words] });
        let (called, failed) = asking.call("record_list", given).await;
        assert!(!failed, "{called}");
        assert_eq!(names(&called), fits, "{words}");
        let same = json!([same]).to_string();
        let program = ["api", "listRecords", "--kind", "contact", "--where", &same];
        assert_eq!(names(&asking.typed(&program).await), fits, "{words}");
    }
}

/// Our own fields of a contact have no day that is still to come, so a team has one here.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_can_be_asked_for_days_that_lie_ahead() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let pool = door.db.pool().unwrap();
    sqlx::query!(
        "INSERT INTO record_fields (workspace_id, kind, key, name, type, place)
        VALUES ($1, 'contact', 'own.renewal', 'Renewal', 'date', 1)",
        business.workspace,
    )
    .execute(pool)
    .await
    .unwrap();
    let days = sqlx::query_scalar!(
        r#"SELECT (current_date + ahead)::text AS "day!"
        FROM unnest(ARRAY[-1, 0, 1, 30, 31]) WITH ORDINALITY days (ahead, at) ORDER BY at"#
    );
    let days = days.fetch_all(pool).await.unwrap();
    let asking = Asking::start(&door, &business).await;
    let called = [
        "Ada Past",
        "Bea Today",
        "Cid Soon",
        "Dan Month",
        "Eva Later",
    ];
    let contacts = called.iter().zip(&days);
    let contacts = contacts.map(|(name, day)| json!({ "name": name, "own.renewal": day }));
    asking.add("contact", contacts.collect()).await;
    for (words, fits) in [
        ("renewal in the next 30 days", &called[1..4]),
        ("own.renewal in_next 1", &called[1..3]),
        ("renewal more than 30 days away", &called[4..]),
        ("own.renewal more_than_away 1", &called[3..]),
        ("renewal is tomorrow", &called[2..3]),
        ("renewal in the last 1 day", &called[..2]),
        ("renewal before today", &called[..1]),
        ("renewal after Today", &called[2..]),
    ] {
        let typed = asking
            .typed(&["record", "list", "contact", "--where", words])
            .await;
        assert_eq!(names(&typed), fits, "{words}");
        let given = json!({ "kind": "contact", "where": [words] });
        let (called, failed) = asking.call("record_list", given).await;
        assert!(!failed, "{called}");
        assert_eq!(names(&called), fits, "{words}");
    }
}

/// Companies have what contacts have not, and conditions, a search and an order go together.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_takes_conditions_a_search_and_an_order_at_once() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let asking = Asking::start(&door, &business).await;
    small_office(&asking).await;
    let (nora, omar, zoe) = ("Nora Berg", "Omar Haddad", "Zoë Čapek");
    let more = "employees more than 50";
    let large = asking
        .typed(&[
            "record",
            "list",
            "--where",
            more,
            "--where",
            "name contains berg",
            "company",
        ])
        .await;
    assert_eq!(names(&large), ["Berg Studio"]);
    let given = json!({
        "kind": "contact", "search": "example 701740633", "sort": "main_company desc",
        "where": ["owner is filled in"],
    });
    let (both, _) = asking.call("record_list", given).await;
    assert_eq!(names(&both), [nora]);
    let sorted = json!({ "kind": "contact", "sort": "Main company desc" });
    let (sorted, _) = asking.call("record_list", sorted).await;
    assert_eq!(names(&sorted), [zoe, nora, omar]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_condition_that_fits_nothing_says_what_would() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let asking = Asking::start(&door, &business).await;
    small_office(&asking).await;
    for (words, error, choice) in [
        ("shoes is 42", "no_field", "name"),
        ("status contains cust", "usage", "status is Prospect"),
        ("status is Custmer", "unknown_name", "Customer"),
        ("owner is mallory", "unknown_name", ""),
        ("main_company is Nowhere", "unknown_name", ""),
        ("created_at after yesterday", "usage", ""),
        ("created_at in the next 30 days", "usage", ""),
        ("created_at is next week", "usage", ""),
    ] {
        let typed = asking
            .typed(&["record", "list", "contact", "--where", words])
            .await;
        let given = json!({ "kind": "contact", "where": [words] });
        let (called, failed) = asking.call("record_list", given).await;
        assert!(failed, "{called}");
        for refused in [typed, called] {
            assert_eq!(refused["error"], error, "{words}: {refused}");
            assert_eq!(refused["condition"], words, "{refused}");
            if !choice.is_empty() {
                assert_eq!(refused["choices"][0]["name"], choice, "{refused}");
            }
        }
    }
    let (refused, _) = asking
        .call("record_list", json!({ "kind": "contact", "sort": "shoes" }))
        .await;
    assert_eq!(refused["error"], "no_field", "{refused}");
}

/// Nobody has to look for an ID first, and nobody gets another record than the one they mean.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_is_found_by_what_people_know_of_it() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let asking = Asking::start(&door, &business).await;
    let (companies, contacts) = small_office(&asking).await;
    let (berg, nora) = (&companies[0]["id"], &contacts[0]["id"]);
    for (given, id) in [
        ("nora berg", nora),
        ("NORA@berg.example", nora),
        ("070 174 06 33", nora),
        ("+46701740633", nora),
        ("Berg Studio", berg),
        ("https://www.berg.example/team", berg),
        // Nobody has to know the accents.
        ("Zoe Capek", &contacts[2]["id"]),
    ] {
        let shown = asking.typed(&["record", "show", given]).await;
        assert_eq!(shown["record"]["id"], *id, "{given}: {shown}");
        let (told, _) = asking
            .call("record_history", json!({ "record": given }))
            .await;
        assert_eq!(told["record"]["id"], *id, "{given}: {told}");
    }

    for nobody in [
        // The same number in another country.
        "+47 701740633",
        "someone@berg.example",
        "Nora",
        "Nora Bergman",
        // An address of the app on the domain of a company is not that company.
        "https://berg.example/instances/x",
    ] {
        let refused = asking.typed(&["record", "show", nobody]).await;
        assert_eq!(refused["error"], "no_record", "{nobody}: {refused}");
    }
    let close = asking.typed(&["record", "show", "Nora"]).await;
    assert_eq!(close["choices"][0]["name"], "Nora Berg", "{close}");

    let other = asking
        .add("contact", json!([{ "name": "Nora Berg", "companies": [] }]))
        .await;
    let change = |name: &str| json!({ "records": [{ "id": name, "set": { "location": "Oslo" } }] });
    let (refused, failed) = asking.call("record_edit", change("Nora Berg")).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["error"], "ambiguous_name");
    let both = refused["choices"].as_array().unwrap();
    assert_eq!(both.len(), 2, "{refused}");
    let told = |one: &&Value| one["about"] == "contact, nora@berg.example";
    assert_eq!(both.iter().filter(told).count(), 1, "{refused}");

    // An answer about one leads to its page, whichever way it was named.
    let (changed, failed) = asking
        .call("record_edit", change("nora@berg.example"))
        .await;
    assert!(!failed, "{changed}");
    let page = format!("?page=record-contact-{}", nora.as_str().unwrap());
    let link = changed["link"].as_str().unwrap();
    assert!(link.ends_with(&page), "{link}");
    let twice = json!({ "id": nora, "set": { "location": "Bergen" } });
    let mut twice = json!({ "records": [twice, twice] });
    twice["records"][1]["id"] = "nora@berg.example".into();
    let (refused, _) = asking.call("record_edit", twice).await;
    assert_eq!(refused["error"], "usage", "{refused}");

    // Once one of the two is in the trash, the name means the other one.
    let gone = other[0]["id"].as_str().unwrap();
    asking.typed(&["record", "remove", gone]).await;
    let shown = asking.typed(&["record", "show", "Nora Berg"]).await;
    assert_eq!(shown["record"]["id"], *nora, "{shown}");
}
