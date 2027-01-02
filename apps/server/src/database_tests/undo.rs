//! What it means to take back a change or a run, as a program sends it to the routes. `race` is
//! about many at once.
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::actions::joins;
use super::records::{Office, saving};
use super::{Business, Person};

pub(super) fn contact(fields: impl Into<Value>) -> Value {
    json!({ "kind": "contact", "add": fields.into() })
}

pub(super) fn edit(id: &Value, edits: impl Into<Value>) -> Value {
    json!({ "kind": "contact", "id": id, "edit": edits.into() })
}

fn undoing(id: &Value) -> Value {
    json!({ "operation_id": Uuid::new_v4(), "id": id })
}

/// Undo all of it, and give the last answer.
pub(super) async fn undo(office: &Office, who: &Person, id: &Value) -> Value {
    let asked = undoing(id);
    loop {
        let undone = office.ok(who, "records/undo", asked.clone()).await;
        if undone["left"] == 0 || undone["job"].is_object() {
            return undone;
        }
    }
}

/// What stayed, as its field, why, what the undo wanted and what is there.
fn stayed(undone: &Value) -> Vec<[Value; 4]> {
    let all = undone["stayed"].as_array().unwrap().iter();
    all.map(|one| ["field", "because", "want", "now"].map(|key| one[key].clone()))
        .collect()
}

/// Let this person work in a terminal, where an agent says who it is.
pub(super) async fn at_a_terminal(office: &Office, who: &Person) {
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1",
        who.account,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

/// What an agent does for this person.
pub(super) async fn agent(office: &Office, who: &Person, records: Value) -> Value {
    let mut asked = saving(records);
    asked["agent"] = "Helper".into();
    office.ok(who, "records/save", asked).await
}

async fn run_of(office: &Office, who: &Person, id: &Value) -> Value {
    office.history(who, id.as_str().unwrap()).await[0]["run"].clone()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_what_still_has_its_value_goes_back() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let nora = contact(
        json!({ "first_name": "Nora", "last_name": "Lind", "location": "Oslo",
        "emails": ["nora@lind.example"], "companies": [] }),
    );
    let id = &office.save(owner, json!([nora])).await["records"][0]["id"];
    let changed = json!([edit(
        id,
        json!([
            { "field": "first_name", "saw": "Nora", "want": "Ina" },
            { "field": "last_name", "saw": "Lind", "want": "Berg" },
            { "field": "emails", "saw": "nora@lind.example" },
            { "field": "emails", "want": "ina@berg.example" },
        ])
    )]);
    let mark = &office.save(owner, changed).await["mark"];
    let later = json!([edit(
        id,
        json!([{ "field": "last_name", "saw": "Berg", "want": "Holm" }])
    )]);
    office.save(admin, later).await;
    let omar = contact(json!({ "first_name": "Omar", "emails": ["NORA@lind.example"] }));
    let omar = &office.save(admin, json!([omar])).await["records"][0]["id"];

    let asked = undoing(mark);
    let undone = office.ok(admin, "records/undo", asked.clone()).await;
    assert_eq!(
        (&undone["changes"], &undone["left"]),
        (&1.into(), &0.into())
    );
    let expected = [
        ["emails", "taken", "nora@lind.example", ""],
        ["last_name", "changed", "Lind", "Holm"],
    ];
    let mut told = stayed(&undone);
    for one in &mut told {
        one[3] = one[3].as_str().unwrap_or_default().into();
    }
    assert_eq!(told, expected.map(|one| one.map(Value::from)), "{undone}");
    assert_eq!(undone["stayed"][0]["has"]["id"], *omar);
    let now = office.read(owner, id.as_str().unwrap()).await;
    assert_eq!(now["name"], "Nora Holm");
    assert_eq!(now["emails"], Value::Null);
    // The answer is about the whole undo, so asking again changes nothing.
    assert_eq!(
        office.ok(admin, "records/undo", asked.clone()).await,
        undone
    );
    let history = office.history(owner, id.as_str().unwrap()).await;
    assert_eq!(history[0]["undoes"], *mark);
    let counts: Vec<_> = history.iter().map(|one| &one["in_force"]).collect();
    assert_eq!(counts, [true, true, false, true]);

    // What an undo did is undone like anything else, and then the first change counts again.
    undo(&office, owner, &undone["undo"]).await;
    let now = office.read(owner, id.as_str().unwrap()).await;
    assert_eq!(
        (&now["name"], &now["main_email"]),
        (&"Ina Holm".into(), &"ina@berg.example".into())
    );
    let history = office.history(owner, id.as_str().unwrap()).await;
    let counts: Vec<_> = history.iter().map(|one| &one["in_force"]).collect();
    assert_eq!(counts, [true, false, true, true, true]);

    // A request that comes late does not do it again.
    let late = office.ok(admin, "records/undo", asked.clone()).await;
    assert_eq!((&late["changes"], &late["left"]), (&1.into(), &0.into()));
    let same = office.read(owner, id.as_str().unwrap()).await;
    assert_eq!(same["version"], now["version"]);

    // One ID stands for one undo, and an unknown one for nothing.
    for (mut wrong, status) in [
        (asked, StatusCode::CONFLICT),
        (undoing(&json!(Uuid::new_v4())), StatusCode::NOT_FOUND),
        (undoing(&"3".into()), StatusCode::BAD_REQUEST),
    ] {
        if status == StatusCode::CONFLICT {
            wrong["id"] = undone["undo"].clone();
        }
        assert_eq!(office.post(admin, "records/undo", wrong).await.0, status);
    }
    let viewer = &joins(&office.db, &office.business, "viewer").await;
    let (status, _) = office.post(viewer, "records/undo", undoing(mark)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_was_added_goes_unless_somebody_needs_them() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let named = |name: &str, email: &str| contact(json!({ "first_name": name, "emails": [email] }));
    let batch = json!([
        named("Mia", "mia@north.example"),
        named("Nora", "nora@lind.example"),
        named("Ina", "ina@berg.example"),
    ]);
    let added = office.save(owner, batch).await;
    let [mia, nora, ina] = [0, 1, 2].map(|at| &added["records"][at]["id"]);
    let [north, lind, berg] = [0, 1, 2].map(|at| &added["also"][at]["id"]);
    office
        .save(owner, json!([named("Omar", "omar@north.example")]))
        .await;
    let rename = json!([{ "field": "first_name", "saw": "Nora", "want": "Eleonora" }]);
    office.save(owner, json!([edit(nora, rename)])).await;

    let undone = undo(&office, owner, &added["mark"]).await;
    let mut told: Vec<_> = undone["stayed"].as_array().unwrap().iter().collect();
    let place = |one: &Value| [nora, north, lind].iter().position(|id| **id == one["id"]);
    told.sort_by_key(|one| place(one));
    let told: Vec<_> = told
        .iter()
        .map(|one| (&one["id"], &one["because"], &one["field"]))
        .collect();
    let (changed, linked, none) = ("changed".into(), "linked".into(), Value::Null);
    assert_eq!(
        told,
        [
            (nora, &changed, &none),
            (north, &linked, &none),
            (lind, &linked, &none)
        ][..],
        "{undone}"
    );
    let read = office.ok(
        owner,
        "records/read",
        json!({ "ids": [mia, nora, ina, north, lind, berg] }),
    );
    let read = read.await;
    let trashed = read["records"].as_array().unwrap().iter();
    let trashed: Vec<_> = trashed.map(|one| one["trashed_at"].is_string()).collect();
    assert_eq!(trashed, [true, false, true, false, false, true]);

    // Back again, with their companies.
    let undone = undo(&office, owner, &undone["undo"]).await;
    assert_eq!(
        (&undone["stayed_count"], &undone["records"]),
        (&0.into(), &3.into())
    );
    let ina = office.read(owner, ina.as_str().unwrap()).await;
    assert_eq!((&ina["trashed_at"], &ina["main_company"]), (&none, berg));
    assert_eq!(ina["main_email"], "ina@berg.example");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_leaves_what_the_trash_and_erasing_took() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = contact(json!({ "first_name": "Nora", "companies": [] }));
    let id = &office.save(owner, json!([nora])).await["records"][0]["id"];
    let more = json!([{ "field": "emails", "want": "nora@lind.example" }]);
    let mark = &office.save(owner, json!([edit(id, more)])).await["mark"];
    let moved = |trash: bool| json!([{ "kind": "contact", "id": id, "trash": trash }]);
    let deleted = &office.save(owner, moved(true)).await["mark"];
    let undone = undo(&office, owner, mark).await;
    let nothing = Value::Null;
    let because = |undone: &Value| stayed(undone)[0][1].clone();
    assert_eq!(
        (&stayed(&undone)[0][0], because(&undone)),
        (&nothing, "trashed".into())
    );

    // Undoing the deletion brings it back with its address, which another undo then takes away.
    let undone = undo(&office, owner, deleted).await;
    assert_eq!(undone["stayed_count"], 0, "{undone}");
    assert_eq!(
        office.read(owner, id.as_str().unwrap()).await["emails"],
        json!(["nora@lind.example"])
    );
    // The first undo is over, although it put nothing back. Undoing that is no change to the
    // address, and the change can then be undone again.
    let history = office.ok(owner, "records/history", json!({})).await;
    let first = history["entries"].as_array().unwrap().iter();
    let first = first
        .filter(|one| one["undoes"] == *mark)
        .collect::<Vec<_>>()[0];
    assert_eq!(first["count"], 0);
    undo(&office, owner, &first["id"]).await;
    let undone = undo(&office, owner, mark).await;
    assert_eq!(
        (&undone["stayed_count"], &undone["records"]),
        (&0.into(), &1.into())
    );
    assert_eq!(
        office.read(owner, id.as_str().unwrap()).await["emails"],
        nothing
    );

    office.save(owner, moved(true)).await;
    let erase = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
    let erased = office.ok(owner, "records/erase", erase).await;
    // Of that undo nothing is left, so there is nothing to take back.
    let asked = undoing(&undone["undo"]);
    let (_, answer) = office.post(owner, "records/undo", asked).await;
    assert_eq!(answer["error"], "change_unknown");
    // Erasing itself is nothing that can be taken back, and nobody is told that it was.
    let entries = office.ok(owner, "records/history", json!({})).await["entries"].clone();
    let of = entries.as_array().unwrap().iter();
    let erasing: Vec<_> = of.filter(|one| one["what"] == "erased").collect();
    assert_eq!(erasing.len(), 1, "{erased}");
    let asked = undoing(&erasing[0]["id"]);
    let (_, answer) = office.post(owner, "records/undo", asked).await;
    assert_eq!(answer["error"], "change_unknown");
}

/// Of a run and of each change it says how much was erased, so that nobody offers to take that back.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_was_erased_since_is_no_part_of_an_undo() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    at_a_terminal(&office, owner).await;
    let new = |name: &str| contact(json!({ "first_name": name, "companies": [] }));
    let both = json!([new("Nora"), new("Omar")]);
    let added = agent(&office, owner, both).await;
    let [nora, omar] = [0, 1].map(|at| added["records"][at]["id"].clone());
    for (id, name) in [(&nora, "Nora"), (&omar, "Omar")] {
        let next = json!([{ "field": "first_name", "saw": name, "want": "Another" }]);
        agent(&office, owner, json!([edit(id, next)])).await;
    }
    let run = run_of(&office, owner, &omar).await;
    let erases = async |id: &Value| {
        let gone = json!([{ "kind": "contact", "id": id, "trash": true }]);
        office.save(owner, gone).await;
        let gone = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
        office.ok(owner, "records/erase", gone).await;
    };
    // Of the run, and of the change that added both.
    let left = async || {
        let told = office
            .ok(owner, "records/history", json!({ "id": run }))
            .await;
        let entries = told["entries"].as_array().unwrap();
        let first = entries
            .iter()
            .find(|one| one["id"] == added["mark"])
            .unwrap();
        let of = &entries[0]["of_run"];
        (
            ["changes", "in_force", "erased", "partly_erased"].map(|key| of[key].as_i64()),
            ["count", "erased"].map(|key| first[key].as_i64()),
        )
    };
    let nothing = None;
    assert_eq!(
        left().await,
        ([Some(3), Some(3), nothing, nothing], [Some(2), nothing])
    );
    erases(&nora).await;
    assert_eq!(
        left().await,
        ([Some(3), Some(3), Some(1), Some(1)], [Some(2), Some(1)])
    );
    let undone = undo(&office, owner, &run).await;
    let counts = ["changes", "records", "erased", "stayed_count"].map(|key| undone[key].as_i64());
    // The first one was to go away again, so nothing of that stayed.
    assert_eq!(counts, [Some(2), Some(2), Some(1), Some(0)], "{undone}");
    // Undoing that is one more run, of which nothing is left either once the other one is gone.
    let again = undo(&office, owner, &undone["undo"]).await;
    assert_eq!(again["changes"], 2, "{again}");
    erases(&omar).await;
    assert_eq!(
        left().await,
        ([Some(3), Some(3), Some(3), nothing], [Some(2), Some(2)])
    );
    for id in [&run, &added["mark"], &again["undo"]] {
        let (status, answer) = office.post(owner, "records/undo", undoing(id)).await;
        let expected = (StatusCode::NOT_FOUND, &"change_unknown".into());
        assert_eq!((status, &answer["error"]), expected);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_long_run_is_undone_in_parts_and_a_new_one_begins() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    at_a_terminal(&office, owner).await;
    let nora = contact(json!({ "first_name": "0", "companies": [] }));
    let id = &agent(&office, owner, json!([nora])).await["records"][0]["id"];
    for at in 0..1199 {
        let [saw, want] = [at, at + 1].map(|at| at.to_string());
        let next = json!([{ "field": "first_name", "saw": saw, "want": want }]);
        agent(&office, owner, json!([edit(id, next)])).await;
    }
    let run = run_of(&office, owner, id).await;
    let asked = undoing(&run);
    let mut answers = vec![office.ok(owner, "records/undo", asked.clone()).await];
    // It goes on meanwhile, with something that nobody asked to take back.
    let place = json!([{ "field": "location", "want": "Oslo" }]);
    agent(&office, owner, json!([edit(id, place)])).await;
    while answers.last().unwrap()["left"] != 0 {
        answers.push(office.ok(owner, "records/undo", asked.clone()).await);
    }
    assert!(answers.len() >= 3, "{}", answers.len());
    let last = answers.last().unwrap();
    assert_eq!(last["changes"], 1200);
    assert!(last.to_string().len() < 2000, "{last}");
    let now = office.read(owner, id.as_str().unwrap()).await;
    // Somebody needs it by now.
    assert_eq!(
        (&now["name"], &now["location"]),
        (&"0".into(), &"Oslo".into())
    );
    assert_eq!(stayed(last)[0][1], "changed");
    let history = office
        .ok(
            owner,
            "records/history",
            json!({ "id": run_of(&office, owner, id).await }),
        )
        .await;
    assert_eq!(history["entries"].as_array().unwrap().len(), 25);

    // What the agent did belongs to another run, in which it goes on.
    let place = json!([{ "field": "location", "saw": "Oslo", "want": "Bergen" }]);
    agent(&office, owner, json!([edit(id, place)])).await;
    let new = run_of(&office, owner, id).await;
    assert!(![&run, &last["undo"]].contains(&&new));
    let history = office
        .ok(owner, "records/history", json!({ "id": new }))
        .await;
    assert_eq!(history["entries"].as_array().unwrap().len(), 2, "{history}");
    assert_eq!(history["linked"][0]["id"], *id);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_address_that_was_lost_in_the_trash_is_nothing_to_take_back() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let nora = contact(json!({ "first_name": "Nora", "companies": [] }));
    let id = &office.save(owner, json!([nora])).await["records"][0]["id"];
    let more = json!([{ "field": "emails", "want": "nora@lind.example" }]);
    let added = &office.save(owner, json!([edit(id, more)])).await["mark"];
    let moved = |trash: bool| json!([{ "kind": "contact", "id": id, "trash": trash }]);
    office.save(owner, moved(true)).await;
    let omar =
        contact(json!({ "first_name": "Omar", "emails": ["nora@lind.example"], "companies": [] }));
    let omar = &office.save(owner, json!([omar])).await["records"][0]["id"];
    let back = &office.save(owner, moved(false)).await;
    assert_eq!(back["records"][0]["taken"][0]["has"]["id"], *omar);

    // It wanted to add the address, which nobody has to take away any more.
    let undone = undo(&office, owner, added).await;
    assert_eq!(
        [&undone["records"], &undone["stayed_count"]],
        [0, 0],
        "{undone}"
    );
    let omar = office.read(owner, omar.as_str().unwrap()).await;
    assert_eq!(omar["emails"], json!(["nora@lind.example"]));

    // Undoing the return is another deletion, and undoing that another return.
    let undone = undo(&office, owner, &back["mark"]).await;
    undo(&office, owner, &undone["undo"]).await;
    let told = office.history(owner, id.as_str().unwrap()).await;
    let what: Vec<_> = told.iter().rev().map(|one| &one["what"]).collect();
    assert_eq!(
        what,
        [
            "added", "edited", "deleted", "restored", "deleted", "restored"
        ]
    );
    // Each version is what it was then. In the trash it remembers the address again.
    for (version, addresses, trashed) in [
        (1, 0, false),
        (2, 1, false),
        (3, 1, true),
        (4, 0, false),
        (5, 1, true),
        (6, 0, false),
    ] {
        let asked = json!({ "ids": [id], "version": version });
        let then = office.ok(owner, "records/read", asked).await["records"][0].clone();
        let emails = then["emails"].as_array().map_or(0, Vec::len);
        assert_eq!(
            (emails, then["trashed_at"].is_string()),
            (addresses, trashed),
            "{version}"
        );
        assert_eq!(then["version"], version);
    }
}

/// Everything that a history tells, page by page.
async fn told(office: &Office, who: &Person, id: &Value) -> Vec<Value> {
    let (mut all, mut cursor) = (Vec::new(), Value::Null);
    loop {
        let asked = json!({ "id": id, "cursor": cursor });
        let mut page = office.ok(who, "records/history", asked).await;
        let entries = page["entries"].as_array().unwrap();
        assert!(entries.len() <= 25);
        all.extend(entries.iter().cloned());
        cursor = page["next"].take();
        if cursor.is_null() {
            return all;
        }
    }
}

fn rename(id: &Value, saw: &str, want: &str) -> Value {
    let one = json!({ "field": "first_name", "saw": saw, "want": want });
    edit(id, json!([one]))
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_run_stands_once_and_says_what_each_change_did() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let there = Business::start(&office.db).await.owner;
    at_a_terminal(&office, owner).await;
    let person = |at: i32| contact(json!({ "first_name": format!("{at}"), "companies": [] }));
    // Theirs have the same numbers as some of the run.
    for at in 0..10 {
        office.save(&there, json!([person(at)])).await;
    }
    let many: Vec<_> = (0..30).map(person).collect();
    let saved = office.save(admin, json!(many)).await;
    let ids: Vec<_> = (0..30).map(|at| &saved["records"][at]["id"]).collect();

    // The ID of a change lists each of its records, over as many pages as it takes.
    let each = told(&office, admin, &saved["mark"]).await;
    let named: Vec<_> = each.iter().map(|one| &one["record_id"]).collect();
    assert_eq!(named, ids);
    assert_eq!(
        [&each[0]["count"], &each[0]["what"], &each[0]["of_run"]],
        [&json!(30), &json!("added"), &Value::Null]
    );

    // One change of two records, and one for each of the other 28.
    let both = json!([rename(ids[0], "0", "A"), rename(ids[1], "1", "A")]);
    agent(&office, owner, both).await;
    for (at, id) in ids.iter().enumerate().skip(2) {
        agent(&office, owner, json!([rename(id, &at.to_string(), "A")])).await;
        // Colleagues work meanwhile.
        if at % 14 == 0 {
            office
                .save(admin, json!([person(at.try_into().unwrap())]))
                .await;
        }
    }
    let run = run_of(&office, owner, ids[2]).await;
    let all = told(&office, admin, &Value::Null).await;
    let place = |all: &[Value]| all.iter().map(|one| one["run"] == run).collect::<Vec<_>>();
    assert_eq!(place(&all), [true, false, false, false]);
    let whole = json!({ "changes": 29, "in_force": 29, "stayed": 0 });
    assert_eq!(all[0]["of_run"], whole);
    // A change of one record comes with its values, and one of several names them.
    let within = told(&office, admin, &run).await;
    assert_eq!(within.len(), 29);
    let did = json!([{ "field": "first_name", "before": "29", "after": "A" }]);
    assert_eq!(
        (&within[0]["entry"], &within[0]["fields"]),
        (&json!("change"), &did)
    );
    assert_eq!(
        (&within[28]["entry"], &within[28]["count"]),
        (&json!("save"), &json!(2))
    );
    // What is true of all of them is said once, also of those that are not named. Only then.
    assert_eq!(within[28]["what"], "edited");
    let added = all.iter().find(|one| one["count"] == 30).unwrap();
    assert!(added["records"].as_array().unwrap().len() < 30);
    assert_eq!(added["what"], "added");
    let both = json!([person(0), rename(ids[1], "A", "C")]);
    office.save(admin, both).await;
    let mixed = told(&office, admin, &Value::Null).await;
    assert_eq!(
        (&mixed[0]["count"], &mixed[0]["what"]),
        (&json!(2), &Value::Null)
    );

    // Whoever reads on finds a run that went on meanwhile, and only once.
    office
        .save(admin, json!((0..2).map(person).collect::<Vec<_>>()))
        .await;
    for at in 0..30 {
        office.save(admin, json!([person(at)])).await;
    }
    let first = office.ok(admin, "records/history", json!({})).await;
    agent(&office, owner, json!([rename(ids[0], "A", "B")])).await;
    let asked = json!({ "cursor": first["next"] });
    let rest = office.ok(admin, "records/history", asked).await;
    let rest = rest["entries"].as_array().unwrap();
    assert_eq!(place(rest).iter().filter(|is| **is).count(), 1);

    // Another workspace can have the same IDs, and hears nothing of these.
    let same = json!([{ "kind": "contact", "id": ids[0], "add": { "first_name": "Secret" } }]);
    let theirs = office.save(&there, same).await;
    let undo = json!({ "operation_id": run, "id": theirs["mark"] });
    office.ok(&there, "records/undo", undo).await;
    let own = told(&office, &there, &run).await;
    assert_eq!(own.len(), 1, "{own:?}");
    assert_eq!(own[0]["of_run"]["changes"], 1);
    assert_eq!(told(&office, admin, &run).await.len(), 30);
    assert_eq!(told(&office, &there, &Value::Null).await.len(), 12);
    assert_eq!(
        told(&office, &there, &saved["mark"]).await,
        [Value::Null; 0]
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_change_whose_values_stayed_says_so() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    at_a_terminal(&office, owner).await;
    let people = ["Ada", "Bo", "Cy"].map(|name| contact(json!({ "first_name": name })));
    let saved = office.save(admin, json!(people)).await;
    let [ada, bo, cy] = [0, 1, 2].map(|at| &saved["records"][at]["id"]);
    // An agent gives each a place and another name, and a colleague changes some of it since.
    for (id, name) in [(ada, "Ada"), (bo, "Bo"), (cy, "Cy")] {
        let edits = json!([
            { "field": "first_name", "saw": name, "want": "X" },
            { "field": "location", "want": "Oslo" },
        ]);
        agent(&office, owner, json!([edit(id, edits)])).await;
    }
    let run = run_of(&office, owner, ada).await;
    let place = json!({ "field": "location", "saw": "Oslo", "want": "Porto" });
    let name = json!({ "field": "first_name", "saw": "X", "want": "Y" });
    office.save(admin, json!([edit(bo, json!([place]))])).await;
    office
        .save(admin, json!([edit(cy, json!([place, name]))]))
        .await;
    let undone = undo(&office, admin, &run).await;
    assert_eq!(
        (&undone["records"], &undone["stayed_count"]),
        (&json!(2), &json!(3))
    );

    let each = told(&office, admin, &run).await;
    let stayed: Vec<_> = each
        .iter()
        .map(|one| (&one["record_id"], &one["in_force"], &one["stayed"]))
        .collect();
    let no = &json!(false);
    assert_eq!(
        stayed,
        [
            (cy, no, &json!("all")),
            (bo, no, &json!("some")),
            (ada, no, &Value::Null)
        ]
    );
    let whole = json!({ "changes": 3, "in_force": 0, "stayed": 2 });
    assert_eq!(each[0]["of_run"], whole);
    // Once the undo is undone, nothing of it counts.
    undo(&office, admin, &undone["undo"]).await;
    let each = told(&office, admin, &run).await;
    assert_eq!(each[0]["stayed"], Value::Null);
    let whole = json!({ "changes": 3, "in_force": 3, "stayed": 0 });
    assert_eq!(each[0]["of_run"], whole);
}

/// Only the change that something of stayed says so, and nothing that stayed is left out.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_change_says_only_what_stayed_of_itself() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    at_a_terminal(&office, owner).await;
    // An agent adds somebody and says more about them, and a colleague changes something else.
    let ada = contact(json!({ "first_name": "Ada", "companies": [] }));
    let ada = &agent(&office, owner, json!([ada])).await["records"][0]["id"];
    let place = json!([{ "field": "location", "want": "Oslo" }]);
    agent(&office, owner, json!([edit(ada, place)])).await;
    let run = run_of(&office, owner, ada).await;
    let other = json!([{ "field": "last_name", "want": "Berg" }]);
    office.save(admin, json!([edit(ada, other)])).await;
    undo(&office, admin, &run).await;
    let each = told(&office, admin, &run).await;
    let stayed: Vec<_> = each
        .iter()
        .map(|one| (&one["what"], &one["stayed"]))
        .collect();
    let all = [
        (&json!("edited"), &Value::Null),
        (&json!("added"), &json!("all")),
    ];
    assert_eq!(stayed, all);

    // Whoever comes back out of the trash without their address does not come back whole.
    let mine = json!({ "first_name": "Bo", "emails": ["bo@x.example"], "companies": [] });
    let bo = &office.save(admin, json!([contact(mine.clone())])).await["records"][0]["id"];
    let gone = json!([{ "kind": "contact", "id": bo, "trash": true }]);
    let gone = &office.save(admin, gone).await["mark"];
    office.save(admin, json!([contact(mine)])).await;
    undo(&office, admin, gone).await;
    let each = told(&office, admin, gone).await;
    assert_eq!(each[0]["stayed"], "some", "{each:?}");

    // An agent takes two addresses away, one after the other, and somebody else has the last one.
    let all = json!(["cy@x.example", "one@x.example", "two@x.example"]);
    let cy = contact(json!({ "first_name": "Cy", "emails": all, "companies": [] }));
    let cy = &office.save(admin, json!([cy])).await["records"][0]["id"];
    for address in ["one@x.example", "two@x.example"] {
        let away = json!([{ "field": "emails", "saw": address }]);
        agent(&office, owner, json!([edit(cy, away)])).await;
    }
    let run = run_of(&office, owner, cy).await;
    let other = json!({ "first_name": "Di", "emails": ["two@x.example"], "companies": [] });
    office.save(admin, json!([contact(other)])).await;
    undo(&office, admin, &run).await;
    let each = told(&office, admin, &run).await;
    let stayed: Vec<_> = each
        .iter()
        .filter(|one| one["record_id"] == *cy)
        .map(|one| &one["stayed"])
        .collect();
    assert_eq!(stayed, [&json!("all"), &Value::Null], "{each:?}");
}

/// Another page would offer to take it back once more.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_waits_hears_of_an_undo_that_put_nothing_back() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let ada = contact(json!({ "first_name": "Ada" }));
    let id = office.save(owner, json!([ada])).await["records"][0]["id"].clone();
    let mark = office.save(owner, json!([rename(&id, "Ada", "Eva")])).await["mark"].clone();
    let last = office.save(owner, json!([rename(&id, "Eva", "Ida")])).await;
    let start = json!({ "position": 0, "mark": office.business.workspace.to_string() });
    let wait = json!({ "after": 0, "seen": [start], "wait": true,
        "records": { "revision": last["revision"], "mark": last["mark"] } });
    let started = tokio::time::Instant::now();
    let (told, undone) = tokio::join!(office.ok(owner, "blocks/changes", wait), async {
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        undo(&office, owner, &mark).await
    });
    // Without news it is told only once the wait is over.
    assert!(started.elapsed().as_secs() < 4, "Nobody woke it");
    assert_eq!(undone["records"], 0);
    let news = &told["records"];
    assert_eq!(news["revision"], undone["revision"], "{news}");
    assert_eq!((&news["changed"], &news["many"]), (&json!([]), &json!([])));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_respects_what_others_wrote_even_in_the_trash() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    at_a_terminal(&office, owner).await;
    for how in ["other", "trashed", "same run", "same save", "changed"] {
        let id = Uuid::new_v4().to_string();
        let person =
            json!({"kind":"contact","id":id,"add":{"first_name":"Jana","last_name":"Nováková"}});
        let note =
            json!({"kind":"note","add":{"text":"First","about":[{"kind":"contact","id":id}]}});
        let saved = if how == "same save" {
            agent(&office, owner, json!([person, note])).await["records"][1].clone()
        } else {
            agent(&office, owner, json!([person])).await;
            if matches!(how, "other" | "trashed") {
                office.save(admin, json!([note])).await["records"][0].clone()
            } else {
                agent(&office, owner, json!([note])).await["records"][0].clone()
            }
        };
        let entry = &saved["id"];
        if how == "trashed" {
            office
                .save(admin, json!([{"kind":"note","id":entry,"trash":true}]))
                .await;
        } else if how == "changed" {
            office
                .save(admin, json!([{"kind":"note","id":entry,"append":"Second"}]))
                .await;
        }
        let run = office
            .history(owner, &id)
            .await
            .into_iter()
            .find(|row| row["what"] == "added")
            .unwrap()["run"]
            .clone();
        let result = undo(&office, owner, &run).await;
        let goes = matches!(how, "same run" | "same save");
        assert_eq!(
            office.read(owner, &id).await["trashed_at"].is_string(),
            goes,
            "{how}: {result}"
        );
        assert_eq!(
            office.read(owner, entry.as_str().unwrap()).await["trashed_at"].is_string(),
            goes || how == "trashed"
        );
        if !goes {
            let stayed = result["stayed"]
                .as_array()
                .unwrap()
                .iter()
                .find(|one| one["id"] == id)
                .unwrap();
            assert_eq!(stayed["because"], "about", "{how}: {result}");
            assert_eq!(
                stayed["why"],
                "Jana Nováková stayed. A note, a task or a file is about them since."
            );
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_names_every_departed_owner_even_beyond_the_sample() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let added = office
        .save(
            &editor,
            json!(vec![contact(json!({"first_name":"Ira"})); 21]),
        )
        .await;
    let edits: Vec<_> = added["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| {
            edit(
                &one["id"],
                json!([
                    {"field":"owner","saw":editor.account,"want":owner.account},
                    {"field":"first_name","saw":"Ira","want":"Lee"}
                ]),
            )
        })
        .collect();
    let changed = office.save(owner, json!(edits)).await;
    let (_, answer) = office
        .post(
            owner,
            "members/remove",
            json!({"membership_id":editor.membership}),
        )
        .await;
    assert!(answer.is_null());
    let back = undo(&office, owner, &changed["mark"]).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let now = office.read(owner, id).await;
    assert_eq!(now["owner"], json!(owner.account));
    assert_eq!(now["first_name"], "Ira");
    assert_eq!(back["stayed_count"], 21);
    assert_eq!(back["not_returned"][0]["count"], 21);
    assert_eq!(back["not_returned"][0]["account_id"], json!(editor.account));
    assert!(back["not_returned"][0]["username"].is_string());
    let again = undo(&office, owner, &back["undo"]).await;
    assert_eq!(again["records"], 21);
    assert_eq!(office.read(owner, id).await["first_name"], "Lee");
}
