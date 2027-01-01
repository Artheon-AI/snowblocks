//! What an erase takes out of a text, and that the list before it finds the same places.
use super::super::native_blocks::files::{opened, upload};
use super::*;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_word_of_a_full_text_goes_because_a_name_was_shorter_than_what_stands_for_it() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let person = json!({"first_name":"Li","last_name":"Wu"});
    let id = office.add(owner, person).await;
    let about = json!([{"kind":"contact","id":id}]);
    let end = "\n\nThe **last** words.";
    let text = format!(
        "Li Wu called{}{end}",
        "x".repeat(50_000 - 12 - end.chars().count())
    );
    let title = format!("Li Wu {}", "y".repeat(394));
    let add = json!({"title":title,"text":text,"about":about});
    let task = json!({"title":format!("Ask Li Wu {}", "z".repeat(390)),"about":about});
    let made = office
        .save(
            owner,
            json!([{"kind":"note","add":add},{"kind":"task","add":task}]),
        )
        .await;
    // They stay because each is about somebody else too.
    let other = office.add(owner, json!({"first_name":"Ada"})).await;
    let link = json!([{"field":"about","want":{"kind":"contact","id":other}}]);
    let of = |at: usize| made["records"][at]["id"].as_str().unwrap();
    office
        .save(
            owner,
            json!([{"kind":"note","id":of(0),"edit":link},{"kind":"task","id":of(1),"edit":link},
                trash("contact", &json!(id))]),
        )
        .await;
    office
        .ok(owner, "records/erase", erasing(json!([id])))
        .await;
    let note = office.read(owner, of(0)).await;
    assert_eq!(note["text"], text.replacen("Li Wu", "…", 1));
    assert_eq!(note["title"], title.replacen("Li Wu", "…", 1));
    let task = office.read(owner, of(1)).await;
    assert_eq!(task["title"], format!("Ask … {}", "z".repeat(390)));
}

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

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_list_and_the_erase_agree_about_addresses_before_file_endings() {
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let person = json!({"first_name":"Quinn","last_name":"Lind","emails":["q@acme.test","lind@home.example"]});
    let id = office.add(owner, person).await;
    let other = office.add(owner, json!({"first_name":"Ada"})).await;
    let about = json!([{"kind":"contact","id":id},{"kind":"contact","id":other}]);
    let mut files = Vec::new();
    for (name, left) in [
        ("lind@home.example.pdf", "Removed contact.pdf"),
        ("lind@home.example.TAR.gz", "Removed contact.TAR.gz"),
        ("q@acme.test.signed.pdf", "q@acme.test.signed.pdf"),
        ("q@acme.test.v2.pdf", "q@acme.test.v2.pdf"),
        ("q@acme.test.tar.gz", "Removed contact.tar.gz"),
        ("Offer q@acme.test.pdf", "Offer Removed contact.pdf"),
        ("q@acme.test.csv.zip", "Removed contact.csv.zip"),
        // The address of somebody else, which only begins like this one.
        ("q@acme.test.uk.pdf", "q@acme.test.uk.pdf"),
        ("q@acme.test", "Removed contact"),
    ] {
        let file = upload(&office, name).await;
        let add = json!([{"kind":"file","upload":file,"add":{"name":name,"about":about}}]);
        let made = office.save(owner, add).await;
        let file = made["records"][0]["id"].as_str().unwrap().to_owned();
        files.push((file, left));
    }
    office
        .save(owner, json!([trash("contact", &json!(id))]))
        .await;
    let list = office
        .ok(owner, "records/mentions", json!({"ids":[id]}))
        .await;
    let mentions = list["mentions"].as_array().unwrap();
    let names: Vec<_> = mentions
        .iter()
        .map(|one| one["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "q@acme.test.signed.pdf",
            "q@acme.test.uk.pdf",
            "q@acme.test.v2.pdf"
        ]
    );
    for one in mentions {
        assert_eq!(one["marks"], json!([{"from":0,"to":11}]));
    }
    office
        .ok(owner, "records/erase", erasing(json!([id])))
        .await;
    for (file, left) in files {
        assert_eq!(office.read(owner, &file).await["name"], left);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_answer_to_a_merged_save_keeps_no_words_for_longer_than_the_trash() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let add = json!([{"kind":"note","add":{"text":"First\n\nSecond"}}]);
    let made = office.save(owner, add).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let edit = |want: &str| {
        let edit = json!([{"field":"text","saw":"First\n\nSecond","want":want}]);
        json!([{"kind":"note","id":id,"edit":edit}])
    };
    office.save(owner, edit("Mine\n\nSecond")).await;
    let request = saving(edit("First\n\nTheirs"));
    let merged = office.ok(admin, "records/save", request.clone()).await;
    let again = async || office.post(admin, "records/save", request.clone()).await;
    let old = async |days: i32| {
        sqlx::query!(
            "UPDATE save_replies SET at = now() - make_interval(days => $2) WHERE workspace_id = $1",
            office.business.workspace,
            days
        )
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
        office.db.live.stop();
        tidy(office.db.clone(), KINDS).await;
    };
    old(29).await;
    assert_eq!(again().await.1["records"], merged["records"]);
    old(31).await;
    let kept = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM save_replies
        WHERE workspace_id = $1 AND (request <> '' OR replaced IS NOT NULL OR conflicts <> '[]')"#,
        office.business.workspace
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(kept, 0);
    // It is refused then, and never saved a second time.
    assert_eq!(again().await.0, StatusCode::CONFLICT);
    assert_eq!(office.read(owner, id).await["text"], "Mine\n\nTheirs");
}
