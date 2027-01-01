//! What an erase takes out of a text, and that the list before it finds the same places.
use super::*;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_list_before_an_erase_finds_what_the_erase_finds() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = json!({"first_name":"Nora","last_name":"Lind"});
    let id = office.add(owner, nora).await;
    let other = office.add(owner, json!({"first_name":"Emil"})).await;
    let both = json!([{"kind":"contact","id":id},{"kind":"contact","id":other}]);
    let theirs = json!([{"kind":"contact","id":other}]);
    let made = office
        .save(
            owner,
            json!([
                // A mention between two words parts them, and so does a new paragraph.
                {"kind":"note","add":{"title":"Apart","about":both,
                    "text":format!("Nora @[contact:{other}] Lind\n\n- Nora\n- Lind")}},
                {"kind":"note","add":{"title":"Address","about":both,
                    "text":"[the site](https://nora.example/about)"}},
                {"kind":"note","add":{"title":"Broken","about":theirs,"text":"Call Nora\nLind"}},
                {"kind":"note","add":{"title":"Linked","about":theirs,
                    "text":"[this page](https://example.com/Nora-Lind)"}},
                {"kind":"note","add":{"title":"Two people","about":theirs,
                    "text":"- Nora\n- Lind"}},
                {"kind":"note","add":{"title":"Written out","about":theirs,
                    "text":"https://example.com/nora-lind"}},
            ]),
        )
        .await;
    office
        .save(owner, json!([trash("contact", &json!(id))]))
        .await;
    let list = office
        .ok(owner, "records/mentions", json!({"ids":[id]}))
        .await;
    let says = |list: &Value| -> Vec<(String, String)> {
        let all = list["mentions"].as_array().unwrap().iter();
        all.map(|one| {
            let text: Vec<_> = one["text"].as_str().unwrap().chars().collect();
            let marked = one["marks"].as_array().unwrap().iter().map(|mark| {
                let at = |of: &str| usize::try_from(mark[of].as_u64().unwrap()).unwrap();
                text[at("from")..at("to")].iter().collect::<String>()
            });
            (
                one["name"].as_str().unwrap().to_owned(),
                marked.collect::<Vec<_>>().join("|"),
            )
        })
        .collect()
    };
    let expect = |these: &[(&str, &str)]| -> Vec<(String, String)> {
        let all = these.iter();
        all.map(|(a, b)| ((*a).to_owned(), (*b).to_owned()))
            .collect()
    };
    assert_eq!(
        says(&list),
        expect(&[("Address", "nora"), ("Apart", "Nora|Lind|Nora|Lind")])
    );
    assert_eq!(
        says(&list["elsewhere"]),
        expect(&[
            ("Broken", "Nora\nLind"),
            ("Linked", "Nora-Lind"),
            ("Written out", "nora-lind")
        ])
    );
    office
        .ok(owner, "records/erase", erasing(json!([id])))
        .await;
    let first = made["records"][0]["id"].as_str().unwrap();
    let text = office.read(owner, first).await["text"].clone();
    assert_eq!(
        text,
        format!("Nora @[contact:{other}] Lind\n\n- Nora\n- Lind")
    );
}
