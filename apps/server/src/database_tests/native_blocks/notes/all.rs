//! What the page with all notes asks for: how many there are, who wrote them, whom they are about,
//! and where one says what somebody looks for.
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::super::super::actions::joins;
use super::super::super::records::Office;
use super::super::super::undo::{agent, at_a_terminal};
use crate::database_tests::{Business, Person};

fn note(title: &str, text: &str, about: &Value) -> Value {
    json!({"kind":"note","add":{"title":title,"text":text,"about":about}})
}

fn ids(saved: &Value) -> Vec<String> {
    let records = saved["records"].as_array().unwrap().iter();
    records
        .map(|one| one["id"].as_str().unwrap().to_owned())
        .collect()
}

fn titles(found: &Value) -> Vec<&str> {
    let records = found["records"].as_array().unwrap().iter();
    let mut titles: Vec<_> = records.map(|one| one["name"].as_str().unwrap()).collect();
    titles.sort_unstable();
    titles
}

async fn list(office: &Office, who: &Person, mut more: Value) -> Value {
    more["kind"] = "note".into();
    office.ok(who, "records/list", more).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_answer_counts_the_found_and_all_of_them_and_names_every_writer() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    at_a_terminal(&office, owner).await;
    let none = json!([]);
    let own = json!([note("Kickoff", "", &none), note("Budget", "", &none)]);
    let own = ids(&office.save(owner, own).await);
    office
        .save(admin, json!([note("Roadmap", "", &none)]))
        .await;
    agent(&office, owner, json!([note("Summary", "", &none)])).await;
    let trash = json!([{"kind":"note","id":own[1],"trash":true}]);
    office.save(owner, trash).await;

    let found = list(&office, owner, json!({"search":"kick","overall":true})).await;
    assert_eq!([&found["count"], &found["overall"]["count"]], [1, 3]);
    let mut writers = found["overall"]["writers"].as_array().unwrap().clone();
    writers.sort_by_key(ToString::to_string);
    let mut expected = vec![
        json!({"person":owner.account}),
        json!({"person":admin.account}),
        json!({"person":owner.account,"agent":"Helper"}),
    ];
    expected.sort_by_key(ToString::to_string);
    assert_eq!(writers, expected);
    // The note of the other one is not in this list, and still the answer says who they are.
    let people = found["people"].as_array().unwrap();
    assert_eq!(people.len(), 2, "{people:?}");
    let plain = list(&office, owner, json!({})).await;
    assert!(plain.get("overall").is_none());

    for (by, expected) in [
        (json!({"person":owner.account}), vec!["Kickoff"]),
        (
            json!({"person":owner.account,"agent":"Helper"}),
            vec!["Summary"],
        ),
        (json!({"person":owner.account,"agent":"Help"}), vec![]),
        (json!({"person":admin.account}), vec!["Roadmap"]),
    ] {
        let found = list(&office, owner, json!({ "by": by })).await;
        assert_eq!(titles(&found), expected, "{by}");
    }
    // An agent is found by its name as well, beside that of the person.
    for search in ["helper", "HELPER summ"] {
        let found = list(&office, owner, json!({ "search": search })).await;
        assert_eq!(titles(&found), ["Summary"], "{search}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_line_about_a_note_is_its_gist_or_the_words_around_the_find() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let person = office.add(owner, json!({"first_name":"Jiřina","last_name":"Malá"}));
    let person = person.await;
    let start = "We spoke for an hour about the plans for spring and summer.";
    let long = format!("{start}\n\n- Prices\n- @[contact:{person}] has the Bootsführer key");
    let saved = json!([
        note("Long", &long, &json!([])),
        note("Short", "Prices first.", &json!([])),
        note("Prices", "Nothing else.", &json!([])),
    ]);
    let id = &ids(&office.save(owner, saved).await)[0];
    let found = list(&office, owner, json!({"search":"PRICES","lines":true})).await;
    assert_eq!(found["count"], 3);
    let own = "…for spring and summer. Prices. Jiřina Malá has the Bootsführer key";
    assert_eq!(found["lines"], json!({ id: own }));
    // The one who is mentioned is found by today's name, and the words around them stay whole.
    let edit = json!([{"kind":"contact","id":person,"edit":[
        {"field":"last_name","saw":"Malá","want":"Dvořáková"}]}]);
    office.save(owner, edit).await;
    let asked = json!({"ids":[id],"short":true,"lines":"dvorakova bootsfuhrer"});
    let line = office.ok(owner, "records/read", asked).await;
    let own = "…summer. Prices. Jiřina Dvořáková has the Bootsführer key";
    assert_eq!(line["lines"], json!({ id: own }));
    // Without a search a line begins behind the greeting.
    let mail = note("Mail", "Hi Bo,\n\nsee you in May.\n\nMira", &json!([]));
    let mail = &ids(&office.save(owner, json!([mail])).await)[0];
    let all = list(&office, owner, json!({"lines":true})).await;
    assert_eq!(all["lines"], json!({ mail: "See you in May." }));
    let plain = list(&office, owner, json!({"search":"prices"})).await;
    assert!(plain.get("lines").is_none());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_has_notes_comes_first_and_then_everybody_else() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = |name: &str| json!({"kind":"company","add":{"name":name}});
    let companies = json!([company("Zephyr"), company("Alder"), company("Quill")]);
    let companies = ids(&office.save(owner, companies).await);
    let contact = |name: &str, company: &str| json!({"kind":"contact","add":{"first_name":name,"companies":[{"id":company}]}});
    let contacts = json!([contact("Mira", &companies[0]), contact("Bo", &companies[2])]);
    let contacts = ids(&office.save(owner, contacts).await);
    let about = |id: &str| json!([{"kind":"contact","id":id}]);
    let notes = json!([
        note("One", "", &about(&contacts[0])),
        note("Two", "", &about(&contacts[1]))
    ]);
    let notes = ids(&office.save(owner, notes).await);
    let trash = json!([{"kind":"note","id":notes[1],"trash":true}]);
    office.save(owner, trash).await;

    let ask = async |who: &Person, search: &str| {
        let asked = json!({"kind":"note","search":search});
        office.ok(who, "records/subjects", asked).await
    };
    let names = |found: &Value| {
        let records = found["records"].as_array().unwrap().iter();
        let names = records.map(|one| one["name"].as_str().unwrap().to_owned());
        names.collect::<Vec<_>>()
    };
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let all = ask(&viewer, "").await;
    // Zephyr has the note of its contact. The note about Bo is in the trash.
    assert_eq!(names(&all), ["Mira", "Zephyr", "Alder", "Bo", "Quill"]);
    assert_eq!(all["having"], 2);
    let some = ask(owner, "zeph").await;
    // The one who works there is found by the name of the company as well, as in every list.
    assert_eq!(names(&some), ["Mira", "Zephyr"]);
    assert_eq!(names(&ask(owner, "nobody").await), [""; 0]);

    let around = json!({"where":[{"field":"around","is":"is","value":companies[0]}]});
    assert_eq!(titles(&list(&office, owner, around).await), ["One"]);
    let trash = json!([{"kind":"contact","id":contacts[0],"trash":true}]);
    office.save(owner, trash).await;
    let without = ask(owner, "").await;
    assert_eq!(names(&without), ["Alder", "Bo", "Quill", "Zephyr"]);
    assert_eq!(without["having"], 0);

    let other = Business::start(&office.db).await;
    let theirs = ask(&other.owner, "").await;
    assert_eq!(theirs["records"], json!([]));
    let asked = json!({"kind":"contact"});
    let (status, _) = office.post(owner, "records/subjects", asked).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
