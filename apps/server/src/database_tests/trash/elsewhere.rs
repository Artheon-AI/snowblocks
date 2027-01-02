use super::super::native_blocks::files::{opened, upload};
use super::*;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whole_names_elsewhere_are_shown_separately_and_stay() {
    let (_dir, office) = opened().await;
    let Business { owner, admin, .. } = &office.business;
    let person = json!({"first_name":"Petra","last_name":"Holm"});
    let a = office.add(owner, person.clone()).await;
    let b = office.add(owner, person).await;
    let about = json!([{"kind":"contact","id":b}]);
    let both = json!([{"kind":"contact","id":a},{"kind":"contact","id":b}]);
    let file = upload(&office, "offer").await;
    let made = office
        .save(
            owner,
            json!([
                {"kind":"task","add":{"title":"Call Petra Holm","about":about}},
                {"kind":"note","add":{"title":"Visit","text":"**HOLM**, Pétra","about":about}},
                {"kind":"file","upload":file,"add":{"name":"Petra.Holm.pdf","about":about}},
                {"kind":"note","add":{"title":"Petra","text":"Petra Holm","about":both}},
                {"kind":"task","add":{"title":"Petra Holm","about":[{"kind":"contact","id":a}]}},
                {"kind":"note","add":{"text":"Petra Holmes and Petra"}},
            ]),
        )
        .await;
    let id = |at: usize| made["records"][at]["id"].as_str().unwrap();
    office
        .save(
            owner,
            json!([trash("contact", &json!(a)), trash("file", &json!(id(2)))]),
        )
        .await;
    let other = Office::at(office.db.clone()).await;
    other
        .save(
            &other.business.owner,
            json!([{"kind":"note","add":{"title":"Petra Holm elsewhere"}}]),
        )
        .await;
    let request = json!({"ids":[a]});
    let editor = joins(&office.db, &office.business, "editor").await;
    assert_eq!(
        office
            .post(&editor, "records/mentions", request.clone())
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let list = office.ok(admin, "records/mentions", request).await;
    assert_eq!(list["along"]["task"], 1);
    assert_eq!(list["count"], 1);
    assert_eq!(list["mentions"][0]["id"], id(3));
    assert_eq!(
        list["elsewhere"],
        json!({"count":3,"mentions":[
            {"id":id(0),"kind":"task","name":"Call Petra Holm","trashed":false,"field":"title","text":"Call Petra Holm","marks":[{"from":5,"to":15}]},
            {"id":id(1),"kind":"note","name":"Visit","trashed":false,"field":"text","text":"HOLM, Pétra","marks":[{"from":0,"to":11}]},
            {"id":id(2),"kind":"file","name":"Petra.Holm.pdf","trashed":true,"field":"name","text":"Petra.Holm.pdf","marks":[{"from":0,"to":10}]}
        ]})
    );
    office
        .save(
            owner,
            json!([{"kind":"note","add":{"text":"New Petra Holm"}}]),
        )
        .await;
    let mut erase = erasing(json!([a]));
    erase["saw"] = list["goes"].clone();
    office.ok(owner, "records/erase", erase).await;
    assert_eq!(office.read(owner, id(0)).await["title"], "Call Petra Holm");
    assert_eq!(office.read(owner, id(1)).await["text"], "**HOLM**, Pétra");
    assert_eq!(office.read(owner, id(2)).await["name"], "Petra.Holm.pdf");
    assert_eq!(office.read(owner, id(3)).await["text"], "Removed contact");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn elsewhere_agrees_with_searching_every_text_for_each_person() {
    use crate::records::identifiers_in;
    let office = Office::open().await;
    let owner = &office.business.owner;
    let texts = samples();
    let firm = Uuid::new_v4();
    office
        .save(
            owner,
            json!([{"kind":"company","id":firm,"add":{"name":"Office"}}]),
        )
        .await;
    let rows: Vec<_> = texts.iter().flat_map(|text| [
        json!({"kind":"note","add":{"title":text}}),
        json!({"kind":"company","add":{"name":text,"description":text}}),
        json!({"kind":"deal","add":{"name":text,"company":{"id":firm}}}),
        json!({"kind":"contact","add":{"first_name":"Helper","companies":[{"id":firm,"job_title":text}]}}),
    ]).collect();
    office.save(owner, json!(rows)).await;
    for (first, last) in [
        ("Petra", "Holm"),
        ("Anne-Marie", "O'Brien"),
        ("Łøđðħı", "ßæœþ"),
        ("loddhi", "ssaeoeth"),
        ("Λεων", "Αλφα"),
        ("Li", "Wu"),
        ("", "Juno"),
        ("A%B_C\\D", ""),
        ("", ""),
    ] {
        let mut fields = json!({"phones":["+44 12345678"]});
        if !first.is_empty() {
            fields["first_name"] = first.into();
        }
        if !last.is_empty() {
            fields["last_name"] = last.into();
        }
        if first.is_empty() && last.is_empty() {
            fields["emails"] = json!(["s@example.org"]);
        }
        let id = office.add(owner, fields).await;
        office
            .save(owner, json!([trash("contact", &json!(id))]))
            .await;
        let answer = office
            .ok(owner, "records/mentions", json!({"ids":[id]}))
            .await;
        let mut want = Vec::new();
        for text in texts {
            let email = if first.is_empty() && last.is_empty() {
                "s@example.org"
            } else {
                ""
            };
            let words = identifiers_in(first, last, email, "+44 12345678", text);
            if !words.is_empty() {
                for (kind, field) in [
                    ("note", "title"),
                    ("company", "name"),
                    ("company", "description"),
                    ("deal", "name"),
                    ("contact", "companies.job_title"),
                ] {
                    want.push(((kind, field, *text), json!(words)));
                }
            }
        }
        let mut got: Vec<_> = answer["elsewhere"]["mentions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|one| {
                let key = ["kind", "field", "text"].map(|field| one[field].as_str().unwrap());
                ((key[0], key[1], key[2]), crate::database_tests::marked(one))
            })
            .collect();
        want.sort_by_key(|(key, _)| *key);
        got.sort_by_key(|(key, _)| *key);
        assert_eq!(got, want, "{first} {last}");
        assert_eq!(answer["elsewhere"]["count"], want.len());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn elsewhere_excludes_current_and_former_links_for_each_person_in_the_request() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let a = office
        .add(owner, json!({"first_name":"Ada","last_name":"Lee"}))
        .await;
    let b = office
        .add(owner, json!({"first_name":"Bea","last_name":"Hill"}))
        .await;
    let c = office.add(owner, json!({"first_name":"Cy"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    let named = format!("Ada Lee @[contact:{a}]");
    let made = office
        .save(
            owner,
            json!([
                {"kind":"note","add":{"title":"Ada Lee and Bea Hill","about":[link(&a),link(&c)]}},
                {"kind":"task","add":{"title":"Ada Lee","about":[link(&a)]}},
                {"kind":"note","add":{"text":named}},
                {"kind":"note","add":{"text":"Ada Lee and Bea Hill","about":[link(&a)]}},
                {"kind":"note","add":{"text":"Ada Lee and Bea Vale"}},
                {"kind":"note","add":{"text":named}},
            ]),
        )
        .await;
    let id = |at: usize| &made["records"][at]["id"];
    office
        .save(
            owner,
            json!([
                {"kind":"task","id":id(1),"edit":[{"field":"about","saw":link(&a)}]},
                {"kind":"note","id":id(2),"edit":[{"field":"text","saw":named,"want":"Ada Lee"}]},
                {"kind":"contact","id":b,"edit":[{"field":"last_name","saw":"Hill","want":"Vale"}]},
            ]),
        )
        .await;
    office
        .save(
            owner,
            json!([trash("contact", &json!(a)), trash("contact", &json!(b))]),
        )
        .await;
    let list = office
        .ok(owner, "records/mentions", json!({"ids":[a,b]}))
        .await;
    let group = &list["elsewhere"];
    assert_eq!(group["count"], 2, "{group}");
    assert_eq!(group["mentions"][0]["id"], *id(0));
    assert_eq!(group["mentions"][0]["marks"], json!([{"from":12,"to":20}]));
    assert_eq!(group["mentions"][1]["id"], *id(4));
    assert_eq!(
        group["mentions"][1]["marks"],
        json!([{"from":0,"to":7},{"from":12,"to":20}])
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn elsewhere_counts_past_fifty_and_keeps_the_first_passages() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let person = office.add(owner, json!({"first_name":"Juno"})).await;
    let mut records: Vec<_> = (0..60)
        .rev()
        .map(|i| json!({"kind":"task","add":{"title":format!("{i:02} Juno")}}))
        .collect();
    let body = format!("{}Juno {}", "x ".repeat(120), "y ".repeat(120));
    records.push(json!({"kind":"note","add":{"title":"00 Call","text":body.repeat(100)}}));
    records.push(trash("contact", &json!(person)));
    office.save(owner, json!(records)).await;
    let list = office
        .ok(owner, "records/mentions", json!({"ids":[person]}))
        .await;
    let group = &list["elsewhere"];
    assert_eq!(group["count"], 160);
    let shown = group["mentions"].as_array().unwrap();
    assert_eq!(shown.len(), 50);
    for one in shown {
        assert_eq!(one["name"], "00 Call");
        assert_eq!(one["marks"], json!([{"from":49,"to":53}]));
        assert!(one["text"].as_str().unwrap().chars().count() <= 180);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn marks_point_only_to_what_stays_even_when_the_cut_divides_a_whole_name() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let a = office
        .add(owner, json!({"first_name":"Tamsin","last_name":"Okoro"}))
        .await;
    let b = office.add(owner, json!({"first_name":"Other"})).await;
    let about = json!([{"kind":"contact","id":a},{"kind":"contact","id":b}]);
    let notes = [
        (
            "A",
            "Tamsin Okoro and Other spoke. Tamsin will write.".to_owned(),
        ),
        (
            "B",
            "🎤 Támšin Okoro and Othe\u{301}r spoke. Támsin will write.".to_owned(),
        ),
        (
            "C",
            format!("Tamsin Okoro {}Tamsin will write.", "x ".repeat(21)),
        ),
    ];
    let rows: Vec<_> = notes
        .iter()
        .map(|(title, text)| json!({"kind":"note","add":{"title":title,"text":text,"about":about}}))
        .collect();
    office.save(owner, json!(rows)).await;
    office
        .save(owner, json!([trash("contact", &json!(a))]))
        .await;
    let list = office
        .ok(owner, "records/mentions", json!({"ids":[a]}))
        .await;
    let entries = list["mentions"].as_array().unwrap();
    assert_eq!(entries.len(), 3);
    for (entry, (title, text)) in entries.iter().zip(notes) {
        assert_eq!(entry["name"], title);
        let word = if title == "B" { "Támsin" } else { "Tamsin" };
        let start = if title == "C" {
            assert!(entry["text"].as_str().unwrap().starts_with("…Okoro "));
            49
        } else {
            text.rsplit_once(word).unwrap().0.chars().count()
        };
        assert_eq!(entry["marks"], json!([{"from":start,"to":start+6}]));
        assert_eq!(crate::database_tests::marked(entry), json!([word]));
        assert!(entry.get("words").is_none());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_place_cleaned_for_one_person_cannot_stay_for_another() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ann = office
        .add(owner, json!({"first_name":"Ann","last_name":"Lee"}))
        .await;
    let namesake = office
        .add(owner, json!({"first_name":"Ann","last_name":"Lee"}))
        .await;
    let lee = office
        .add(owner, json!({"first_name":"Lee","last_name":"Young"}))
        .await;
    let other = office.add(owner, json!({"first_name":"Other"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    office.save(owner, json!([
        {"kind":"note","add":{"text":"Ann Lee called. Lee will write.","about":[link(&ann),link(&lee),link(&other)]}}])).await;
    office
        .save(
            owner,
            json!([
                trash("contact", &json!(ann)),
                trash("contact", &json!(namesake)),
                trash("contact", &json!(lee))
            ]),
        )
        .await;
    let list = office
        .ok(
            owner,
            "records/mentions",
            json!({"ids":[ann, namesake, lee]}),
        )
        .await;
    assert_eq!(list["elsewhere"]["count"], 0);
    assert_eq!(list["count"], 1);
    assert_eq!(list["mentions"][0]["marks"], json!([{"from":16,"to":19}]));
}

fn samples() -> &'static [&'static str] {
    &[
        "Petra Holm and HOLM, PETRA",
        "Petra  Holm",
        "petra.holm@example.org",
        "Holm    Petra",
        "Pétřa Hołm",
        "Petr\u{301}a Hol\u{301}m",
        "Petra Holms",
        "Impetra Holm",
        "Petra",
        "Holm",
        "AnneMarie OBrien",
        "Anne-Marie O’Brien",
        "O’Brien, AnneMarie",
        "Anne Marie O Brien",
        "Łøđðħı ßæœþ",
        "loddhi ssaeoeth",
        "ßæœþ, łøđðħı",
        "Λέων Ἄλφα",
        "Li Wu",
        "WU-li",
        "Li Wus",
        "ÁLi Wu",
        "Juno",
        "First Juno",
        "Junos",
        "A B C D",
        "ABCD",
        "A_B-C.D",
        "A D",
        "A B C",
        "s@example.org",
        "+44 12345678",
        "0044 1234-5678",
        "s%40example.org",
        "tel:01234.5678",
    ]
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn addresses_and_numbers_elsewhere_belong_only_to_the_right_workspace_and_its_managers() {
    let (_dir, office) = opened().await;
    let Business { owner, admin, .. } = &office.business;
    let old = "old@post.example";
    let email = "here@post.example";
    let mail = office
        .add(owner, json!({"emails":[old,email],"companies":[]}))
        .await;
    let phone = office
        .add(
            owner,
            json!({"emails":["start@post.example"],"phones":["+420777123456"],"companies":[]}),
        )
        .await;
    let other = office.add(owner, json!({"first_name":"Sam"})).await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    let file = upload(&office, "kept").await;
    let text =
        "[mail](mailto:old@post.example) [site](https://site.example/?to=HERE%40post.example)";
    let with = format!("Write to here%40post.example @[contact:{mail}]");
    let made = office.save(owner,json!([
        {"kind":"contact","id":mail,"edit":[{"field":"emails","saw":old}]},
        {"kind":"contact","id":phone,"edit":[{"field":"emails","saw":"start@post.example"}]},
        {"kind":"note","add":{"title":"Links","text":text}},
        {"kind":"file","upload":file,"add":{"name":"old@post.example.pdf","about":[link(&other)]}},
        {"kind":"task","add":{"title":"📞 Call (777) 123-456 and +420 777 123 456"}},
        {"kind":"note","add":{"text":with}},
        {"kind":"task","add":{"title":"here@post.example","about":[link(&mail)]}},
        {"kind":"task","add":{"title":"notold@post.example or old@post.example.org or +421 777 123 456"}},
    ])).await;
    let at = |i: usize| made["records"][i]["id"].as_str().unwrap();
    office
        .save(
            owner,
            json!([
                trash("contact", &json!(mail)),
                trash("contact", &json!(phone))
            ]),
        )
        .await;
    office
        .add(
            owner,
            json!({"emails":[email],"phones":["777123456"],"companies":[]}),
        )
        .await;
    let another = Office::at(office.db.clone()).await;
    another
        .save(
            &another.business.owner,
            json!([{"kind":"task","add":{"title":"Secret here@post.example and 777123456"}}]),
        )
        .await;
    let request = json!({"ids":[mail,phone]});
    let editor = joins(&office.db, &office.business, "editor").await;
    assert_eq!(
        office
            .post(&editor, "records/mentions", request.clone())
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let list = office.ok(admin, "records/mentions", request).await;
    let group = &list["elsewhere"];
    assert_eq!(group["count"], 4, "{group}");
    let marks = |id: &str| {
        group["mentions"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["id"] == id)
            .map(crate::database_tests::marked)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        marks(at(2)),
        [json!(["old@post.example"]), json!(["HERE%40post.example"])]
    );
    assert_eq!(marks(at(3)), [json!([old])]);
    assert_eq!(marks(at(4)), [json!(["(777) 123-456", "+420 777 123 456"])]);
    for (id, count) in [(&mail, 3), (&phone, 1)] {
        let single = office
            .ok(owner, "records/mentions", json!({"ids":[id]}))
            .await;
        assert_eq!(single["elsewhere"]["count"], count, "{single}");
    }
    office
        .save(owner, json!([{"kind":"task","add":{"title":email}}]))
        .await;
    let mut erase = erasing(json!([mail, phone]));
    erase["saw"] = list["goes"].clone();
    office.ok(owner, "records/erase", erase).await;
    assert_eq!(office.read(owner, at(2)).await["text"], text);
    assert_eq!(
        office.read(owner, at(5)).await["text"],
        format!("Write to Removed contact @[contact:{mail}]")
    );
}
