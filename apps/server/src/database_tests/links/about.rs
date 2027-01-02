//! One visit can be about several records of different kinds.
use serde_json::{Value, json};

use super::Diary;

impl Diary {
    async fn subjects(&self) -> [Value; 3] {
        let deal = json!({ "kind": "deal", "add": { "name": "Workshop", "company": self.berg } });
        let saved = self.save(json!([deal])).await;
        [
            json!({ "kind": "company", "id": self.lind }),
            json!({ "kind": "contact", "id": self.guests[0] }),
            json!({ "kind": "deal", "id": saved["records"][0]["id"] }),
        ]
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_to_one_kind_still_names_it_only_in_the_field() {
    let diary = Diary::open().await;
    let [_, contact, deal] = diary.subjects().await;
    for kind in ["contact", "company", "deal"] {
        let told = diary.ok("records/fields", json!({ "kind": kind })).await;
        let fields = told["fields"].as_array().unwrap().iter();
        for field in fields.filter(|field| field["type"] == "link") {
            assert!(field["kind"].is_string());
            assert!(field.get("kinds").is_none());
        }
    }
    let edit = json!([{ "kind": "deal", "id": deal["id"], "edit": [
        { "field": "contacts", "want": contact["id"] }
    ] }]);
    diary.save(edit).await;
    let record = diary.read(&deal["id"]).await;
    assert_eq!(record["company"], json!({ "id": diary.berg }));
    assert_eq!(
        record["contacts"],
        json!([{ "id": contact["id"], "place": 1 }])
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_field_links_to_records_of_several_kinds() {
    let diary = Diary::open().await;
    let told = diary.ok("records/fields", json!({ "kind": "visit" })).await;
    let mut fields = told["fields"].as_array().unwrap().iter();
    let about = fields.find(|one| one["field"] == "about").unwrap();
    assert_eq!(about["type"], "link");
    assert_eq!(about["kinds"], json!(["company", "contact", "deal"]));
    let mut subjects = diary.subjects().await;
    let visit = json!({ "kind": "visit", "add": { "name": "Review", "about": subjects } });
    let saved = diary.save(json!([visit])).await;
    let id = &saved["records"][0]["id"];
    let answer = diary.ok("records/read", json!({ "ids": [id] })).await;
    subjects.sort_by_key(|one| one["id"].to_string());
    assert_eq!(answer["records"][0]["about"], json!(subjects));
    let linked = answer["linked"].as_array().unwrap();
    assert_eq!(linked.len(), 3);
    for one in subjects {
        assert!(
            linked
                .iter()
                .any(|other| other["id"] == one["id"] && other["kind"] == one["kind"])
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_needs_the_right_kind_here_outside_the_trash() {
    use super::{edit, trash};
    use crate::database_tests::records::Office;

    let diary = Diary::open().await;
    let (office, visit) = (&diary.office, &diary.alone);
    let owner = &office.business.owner;
    let elsewhere = Office::at(office.db.clone()).await;
    let other = elsewhere
        .add(
            &elsewhere.business.owner,
            json!({ "first_name": "Elsewhere" }),
        )
        .await;
    let [company, contact, deal] = diary.subjects().await;
    diary.save(trash("deal", &deal["id"])).await;
    for (wrong, reason) in [
        (company["id"].clone(), "invalid"),
        (json!({ "id": company["id"] }), "invalid"),
        (json!({ "kind": "visit", "id": diary.call }), "invalid"),
        (json!({ "kind": "contact", "id": other }), "missing"),
        (json!({ "kind": "deal", "id": contact["id"] }), "missing"),
        (deal, "missing"),
    ] {
        let changes = edit(visit, "about", &Value::Null, &wrong);
        let problem = &office.refused(owner, changes).await[0];
        assert_eq!(
            [&problem["field"], &problem["reason"]],
            ["about", reason],
            "{wrong}"
        );
    }

    // One valid link in the same save cannot vouch for a different kind with this ID.
    let wrong = json!({ "kind": "contact", "id": company["id"] });
    let changes = json!([
        edit(visit, "about", &Value::Null, &company)[0],
        edit(&diary.fair, "about", &Value::Null, &wrong)[0],
    ]);
    let problem = &office.refused(owner, changes).await[0];
    assert_eq!(problem["at"], 1);
    assert_eq!(problem["reason"], "missing");
    assert_eq!(diary.read(visit).await["about"], Value::Null);

    // Deduplicating additions by ID must not hide a different kind either.
    let both =
        json!([{ "kind": "visit", "add": { "name": "Duplicate", "about": [company, wrong] } }]);
    let problem = &office.refused(owner, both).await[0];
    assert_eq!(problem["field"], "about");
    assert_eq!(problem["reason"], "invalid");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn lists_follow_every_kind_in_the_field() {
    use super::{edit, only, trash};

    let diary = Diary::open().await;
    let [company, contact, deal] = diary.subjects().await;
    let who = diary.read(&contact["id"]).await;
    let name = who["name"].as_str().unwrap();
    let mut both = json!([company, deal]);
    let review = json!({ "kind": "visit", "add": { "name": "Review", "about": both } });
    diary.save(json!([review])).await;
    for (visit, subject) in [
        (&diary.fair, &deal),
        (&diary.call, &company),
        (&diary.alone, &contact),
    ] {
        diary
            .save(edit(visit, "about", &Value::Null, subject))
            .await;
    }
    let kinds = json!(["company", "contact", "deal", "visit"]);
    for (subject, word, expected) in [
        (&company, "Lind", &["Call", "Review"][..]),
        (&contact, name, &["Alone"]),
        (&deal, "Workshop", &["Fair", "Review"]),
    ] {
        for asked in [
            only("about", "is", &subject["id"]),
            json!({ "search": word }),
            json!({ "search": word, "shown": ["about"] }),
        ] {
            let (names, list) = diary.list(asked.clone()).await;
            assert_eq!(names, expected, "{asked}");
            assert_eq!(list["depends_on"], kinds, "{asked}");
        }
    }
    let id = &company["id"];
    let excluded = only("about", "is_not", id);
    assert_eq!(diary.list(excluded).await.0, ["Alone", "Fair"]);
    let either = only("about", "is", &json!([id, deal["id"]]));
    assert_eq!(diary.list(either).await.0, ["Call", "Fair", "Review"]);

    // Without the company, the visit that says only that is last. Review goes by its deal.
    diary.save(trash("company", id)).await;
    assert_eq!(
        diary.list(only("about", "empty", &Value::Null)).await.0,
        ["Call"]
    );
    let (found, _) = diary.list(json!({ "search": "Lind" })).await;
    assert_eq!(found, Vec::<String>::new());
    let by_name = json!({ "sort": [{ "field": "about" }, { "field": "name" }] });
    let (names, list) = diary.list(by_name).await;
    assert_eq!(names, ["Alone", "Fair", "Review", "Call"]);
    assert_eq!(list["depends_on"], kinds);
    both.as_array_mut()
        .unwrap()
        .sort_by_key(|one| one["id"].to_string());
    assert_eq!(list["records"][2]["about"], both);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_trash_keeps_the_links_and_erasing_releases_each_one() {
    use super::{edit, trash};
    let diary = Diary::open().await;
    let subjects = diary.subjects().await;
    let visit = &diary.alone;
    let mut left = Vec::new();
    for one in &subjects {
        diary.save(edit(visit, "about", &Value::Null, one)).await;
        left.push(one.clone());
    }
    left.sort_by_key(|one| one["id"].to_string());
    let deleted = diary.save(trash("visit", visit)).await;
    assert!(diary.read(visit).await["trashed_at"].is_string());
    diary.undo(&deleted).await;
    let restored = diary.read(visit).await;
    assert!(restored["trashed_at"].is_null());
    assert_eq!(restored["about"], json!(left));

    for one in &subjects {
        let id = &one["id"];
        let deleted = diary.save(trash(one["kind"].as_str().unwrap(), id)).await;
        let linked = diary.ok("records/read", json!({ "ids": [visit] })).await;
        let mut others = linked["linked"].as_array().unwrap().iter();
        assert!(others.any(|record| record["id"] == *id && record["trashed_at"].is_string()));
        let stays = diary
            .ok("records/read", json!({ "ids": [id], "stays": true }))
            .await;
        // The fair also has this company and this guest.
        let count = if one["kind"] == "deal" { 1 } else { 2 };
        assert_eq!(stays["stays"][id.as_str().unwrap()]["visit"], count);
        diary.undo(&deleted).await;
        assert_eq!(diary.read(visit).await["about"], json!(left));
        diary.save(trash(one["kind"].as_str().unwrap(), id)).await;
        diary.erase(&[id]).await;
        assert!(diary.read(id).await.is_null());
        left.retain(|other| other != one);
        let now = diary.read(visit).await;
        let expected = if left.is_empty() {
            Value::Null
        } else {
            json!(left)
        };
        assert_eq!(now["about"], expected);
        let history = diary.ok("records/history", json!({ "id": visit })).await;
        assert_eq!(
            history["entries"][0]["fields"],
            json!([
                { "field": "about", "before": one, "after": null }
            ])
        );
        let mut linked = history["linked"].as_array().unwrap().iter();
        assert!(!linked.any(|other| other["id"] == *id));
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_writers_and_a_run_change_each_link_separately() {
    use super::edit;
    use crate::database_tests::undo::{agent, at_a_terminal};
    use uuid::Uuid;

    let diary = Diary::open().await;
    let [company, contact, deal] = diary.subjects().await;
    let (office, visit) = (&diary.office, &diary.alone);
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let add = |value| edit(visit, "about", &Value::Null, value);
    let first = diary.save(add(&company)).await;
    let second = office.save(admin, add(&contact)).await;
    let start = json!({ "position": 0, "mark": office.business.workspace });
    let changes = diary
        .ok(
            "blocks/changes",
            json!({
                "after": 0, "seen": [start], "wait": false,
                "records": { "revision": first["revision"], "mark": first["mark"] }
            }),
        )
        .await;
    assert_eq!(
        changes["records"]["changed"],
        json!([{ "kind": "visit", "id": visit }])
    );
    let now = diary.read(visit).await;
    assert_eq!(now["version"], 3);
    let mut both = [company.clone(), contact.clone()];
    both.sort_by_key(|one| one["id"].to_string());
    assert_eq!(now["about"], json!(both));
    let before = diary
        .ok("records/read", json!({ "ids": [visit], "version": 2 }))
        .await;
    assert_eq!(before["records"][0]["about"], json!([company]));
    let history = diary.ok("records/history", json!({ "id": visit })).await;
    for (at, value) in [&contact, &company].into_iter().enumerate() {
        assert_eq!(history["entries"][at]["fields"][0]["after"], *value);
        assert!(
            history["linked"]
                .as_array()
                .unwrap()
                .iter()
                .any(|other| other["kind"] == value["kind"] && other["id"] == value["id"])
        );
    }
    diary.undo(&first).await;
    assert_eq!(diary.read(visit).await["about"], json!([contact]));
    diary.undo(&second).await;
    assert!(diary.read(visit).await["about"].is_null());

    // The agent adds two links and changes the name. The other person removes one and adds a third.
    at_a_terminal(office, owner).await;
    let changes = json!([{ "kind": "visit", "id": visit, "edit": [
        { "field": "name", "saw": "Alone", "want": "Tour" },
        { "field": "about", "want": company },
        { "field": "about", "want": deal }
    ] }]);
    let saved = agent(office, owner, changes).await;
    let told = diary
        .ok("records/history", json!({ "id": saved["mark"] }))
        .await;
    let run = &told["entries"][0]["run"];
    let left = edit(visit, "about", &company, &Value::Null);
    office.save(admin, left).await;
    office.save(admin, add(&contact)).await;
    let part =
        json!({ "id": run, "operation_id": Uuid::new_v4(), "record": visit, "field": "about" });
    let taken = office.ok(admin, "records/undo", part).await;
    assert!(taken["change"].is_string(), "{taken}");
    let now = diary.read(visit).await;
    assert_eq!(now["name"], "Tour");
    assert_eq!(now["about"], json!([contact]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_condition_in_words_finds_each_kind_and_never_guesses_between_them() {
    use snowblocks_actions::{Work, record::LIST};

    let diary = Diary::open().await;
    let subjects = diary.subjects().await;
    let visit = json!({ "kind": "visit", "add": { "name": "Review", "about": subjects } });
    diary.save(json!([visit])).await;
    let office = &diary.office;
    crate::database_tests::undo::at_a_terminal(office, &office.business.owner).await;
    sqlx::query!("UPDATE installation SET claimed = true")
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    let client = office.acting(&office.business.owner);
    let list = async |word: &str| {
        let given = json!({ "kind": "visit", "workspace": office.business.workspace,
            "where": [format!("about is {word}")] });
        let mut work = Work::new(&client, given.as_object().unwrap());
        // Visits are not among the choices of a real terminal, so start at the action.
        LIST.with(&mut work)
            .await
            .unwrap_or_else(|problem| problem.output(None))
    };
    let who = diary.read(&subjects[1]["id"]).await;
    for name in ["Lind", who["name"].as_str().unwrap(), "Workshop"] {
        let found = list(name).await;
        assert_eq!(found["count"], 1, "{name}: {found}");
        assert_eq!(found["records"][0]["name"], "Review");
    }
    // A company also goes by its name without its legal form. The exact deal name must
    // not hide it.
    let legal = diary.save(json!([super::company("Workshop Ltd")])).await;
    let refused = list("Workshop").await;
    assert_eq!(refused["error"], "ambiguous_name", "{refused}");
    diary
        .save(super::trash("company", &legal["records"][0]["id"]))
        .await;
    let same = diary.save(json!([super::company("Workshop")])).await;
    let other = &same["records"][0]["id"];
    let refused = list("Workshop").await;
    assert_eq!(refused["error"], "ambiguous_name", "{refused}");
    let choices = refused["choices"].as_array().unwrap();
    assert_eq!(choices.len(), 2);
    for (kind, id) in [("company", other), ("deal", &subjects[2]["id"])] {
        assert!(
            choices
                .iter()
                .any(|one| one["id"] == *id && one["about"] == kind),
            "{refused}"
        );
    }
    assert_eq!(list(other.as_str().unwrap()).await["count"], 0);
    diary.save(super::trash("company", other)).await;
    assert_eq!(list("Workshop").await["count"], 1);

    // Names, IDs and the tagged values in an answer also work when editing a link.
    let change = async |part: &str, values: Value| {
        let given = json!({ "workspace": office.business.workspace, "records": [
            { "id": diary.alone, (part): { "about": values } }
        ] });
        let mut work = Work::new(&client, given.as_object().unwrap());
        snowblocks_actions::record::EDIT
            .with(&mut work)
            .await
            .unwrap_or_else(|problem| problem.output(None))
    };
    let saved = change("add", json!(["Lind", subjects[1]["id"], subjects[2]])).await;
    assert!(saved["change"].is_string(), "{saved}");
    let wrong = json!({ "kind": "contact", "id": subjects[2]["id"] });
    assert_eq!(change("remove", wrong).await["error"], "no_value");
    assert_eq!(list("Workshop").await["count"], 2);
    let saved = change("remove", subjects[2].clone()).await;
    assert_eq!(
        saved["records"][0]["replaced"][0]["before"]["kind"], "deal",
        "{saved}"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_can_be_made_with_its_target_and_can_keep_it_from_undo() {
    use uuid::Uuid;
    let diary = Diary::open().await;
    let id = Uuid::new_v4();
    let company = json!({ "kind": "company", "id": id, "add": { "name": "Harbour" } });
    let about = json!({ "kind": "company", "id": id });
    let review = json!({ "kind": "visit", "add": { "name": "Review", "about": [about] } });
    let made = diary.save(json!([review, company])).await;
    let visit = &made["records"][0]["id"];
    assert_eq!(diary.read(visit).await["about"], json!([about]));

    // A different visit needs it now.
    let later = super::edit(&diary.alone, "about", &Value::Null, &about);
    diary.save(later).await;
    let undo = diary.undo(&made).await;
    assert_eq!(undo["stayed"][0]["because"], "linked");
    assert_eq!(undo["stayed"][0]["id"], about["id"]);
    assert!(diary.read(&about["id"]).await["trashed_at"].is_null());
    assert!(diary.read(visit).await["trashed_at"].is_string());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_writer_of_a_private_visit_sees_it_on_the_company() {
    let diary = Diary::open().await;
    let office = &diary.office;
    let asked = json!({"id":diary.lind,"limit":1});
    let admin = &office.business.admin;
    let before = office.ok(admin, "records/history", asked.clone()).await;
    sqlx::query!(
        "INSERT INTO timeline (workspace_id,kind,entry_id,company_id,about,mentioned,happened_at)
        VALUES ($1,'visit',$2,$3,true,false,clock_timestamp())",
        office.business.workspace,
        serde_json::from_value::<uuid::Uuid>(diary.alone.clone()).unwrap(),
        serde_json::from_value::<uuid::Uuid>(diary.lind.clone()).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let after = office.ok(admin, "records/history", asked.clone()).await;
    assert_eq!(before, after);
    let allowed = office
        .ok(&office.business.owner, "records/history", asked)
        .await;
    assert_eq!(allowed["entries"][0]["id"], diary.alone);
    assert_eq!(
        allowed["older"].as_i64().unwrap(),
        before["older"].as_i64().unwrap() + 1
    );
    assert_eq!(allowed["available"], json!(["change", "visit"]));
    let only = office
        .ok(
            admin,
            "records/history",
            json!({"id":diary.lind,"show":"visit"}),
        )
        .await;
    assert_eq!(only["entries"], json!([]));
    assert_eq!(only["available"], json!(["change"]));
    assert_eq!(only["older"], 0);
    assert!(only["next"].is_null());
}
