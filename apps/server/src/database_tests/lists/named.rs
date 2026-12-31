//! Records by how the words of their name begin, as somebody types a name after an "@".
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::{ids, new, trash};
use crate::database_tests::records::Office;
use crate::database_tests::{Business, Person};

async fn named(office: &Office, who: &Person, kind: &str, text: &str) -> Vec<String> {
    let asked = json!({ "kind": kind, "named": text });
    let list = office.ok(who, "records/list", asked.clone()).await;
    let only = office.ok(who, "records/ids", asked).await;
    let rows = list["records"].as_array().unwrap();
    let there: Vec<_> = rows.iter().map(|one| one["id"].clone()).collect();
    assert_eq!(only["ids"], json!(there));
    assert_eq!(list["count"], rows.len());
    let called = rows.iter().map(|one| match one["name"].as_str() {
        Some(name) if !name.is_empty() => name.to_owned(),
        _ => one["main_email"].as_str().unwrap_or_default().to_owned(),
    });
    called.collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_word_begins_a_word_of_the_name_and_the_first_one_begins_it() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = |first: &str, last: &str| {
        new(
            "contact",
            &json!({ "first_name": first, "last_name": last }),
        )
    };
    let bare = json!({ "emails": ["castor@elsewhere.example"] });
    let saved = json!([
        contact("Ada", "Castell"),
        contact("Ines", "Castell"),
        contact("Casper", "Holm"),
        contact("Inés", "Casal"),
        contact("Lucas", "Ek"),
        contact("Case", "50%"),
        new("contact", &bare),
        new("company", &json!({ "name": "Castell Ines" })),
    ]);
    let saved = ids(&office.save(owner, saved).await);

    let all = [
        "Case 50%",
        "Casper Holm",
        "castor@elsewhere.example",
        "Ada Castell",
        "Inés Casal",
        "Ines Castell",
    ];
    // "Lucas" has it only in the middle, and an address counts for whoever has no name.
    assert_eq!(named(&office, owner, "contact", "cas").await, all);
    let both = ["Inés Casal", "Ines Castell"];
    for text in ["ines cas", "INÉS  Cas ", "in ca"] {
        assert_eq!(named(&office, owner, "contact", text).await, both, "{text}");
    }
    // In any order, but the first one says which names stand first.
    assert_eq!(named(&office, owner, "contact", "cas ine").await, both);
    assert_eq!(
        named(&office, owner, "company", "ines c").await,
        ["Castell Ines"]
    );
    assert_eq!(named(&office, owner, "contact", "50%").await, ["Case 50%"]);
    for nobody in ["%", "stell", "ines holm", "elsewhere"] {
        assert_eq!(
            named(&office, owner, "contact", nobody).await,
            [""; 0],
            "{nobody}"
        );
    }
    // Without a word they are all there, as in every list.
    assert_eq!(named(&office, owner, "contact", " ").await.len(), 7);

    // It goes on behind the first ones too.
    let mut asked = json!({ "kind": "contact", "named": "cas", "limit": 2 });
    let mut found: Vec<Value> = Vec::new();
    loop {
        let page = office.ok(owner, "records/list", asked.clone()).await;
        found.extend(page["records"].as_array().unwrap().iter().cloned());
        assert_eq!(page["count"], 6);
        if page["next"].is_null() {
            break;
        }
        asked["cursor"] = page["next"].clone();
    }
    assert_eq!(found.len(), 6);
    assert_eq!(found[5]["name"], "Ines Castell");

    office
        .save(owner, json!([trash("contact", &saved[1])]))
        .await;
    assert_eq!(
        named(&office, owner, "contact", "ines").await,
        ["Inés Casal"]
    );
    let other = Business::start(&office.db).await;
    assert_eq!(
        named(&office, &other.owner, "contact", "ines").await,
        [""; 0]
    );
    let asked = json!({ "kind": "contact", "named": "x".repeat(201) });
    let (status, _) = office.post(owner, "records/list", asked).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
