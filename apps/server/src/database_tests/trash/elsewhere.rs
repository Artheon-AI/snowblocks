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
            {"id":id(0),"kind":"task","name":"Call Petra Holm","trashed":false,"field":"title","text":"Call Petra Holm","words":["Petra Holm"]},
            {"id":id(1),"kind":"note","name":"Visit","trashed":false,"field":"text","text":"HOLM, Pétra","words":["HOLM, Pétra"]},
            {"id":id(2),"kind":"file","name":"Petra.Holm.pdf","trashed":true,"field":"name","text":"Petra.Holm.pdf","words":["Petra.Holm"]}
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
async fn elsewhere_agrees_with_searching_every_text_for_each_name() {
    use crate::records::whole_names_in;
    let office = Office::open().await;
    let owner = &office.business.owner;
    let texts = [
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
    ];
    let rows: Vec<_> = texts
        .iter()
        .map(|text| json!({"kind":"note","add":{"title":text}}))
        .collect();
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
        let mut want: Vec<_> = texts
            .iter()
            .filter_map(|text| {
                let words = whole_names_in(first, last, text);
                (!words.is_empty()).then_some((*text, json!(words)))
            })
            .collect();
        want.sort_by_key(|(text, _)| *text);
        let got: Vec<_> = answer["elsewhere"]["mentions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|one| (one["text"].as_str().unwrap(), one["words"].clone()))
            .collect();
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
    assert_eq!(group["mentions"][0]["words"], json!(["Bea Hill"]));
    assert_eq!(group["mentions"][1]["id"], *id(4));
    assert_eq!(
        group["mentions"][1]["words"],
        json!(["Ada Lee", "Bea Vale"])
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
        assert_eq!(one["words"], json!(["Juno"]));
        assert!(one["text"].as_str().unwrap().chars().count() <= 180);
    }
}
