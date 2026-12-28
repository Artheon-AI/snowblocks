//! What it means to take back a change or a run, as a program sends it to the routes. `race` is
//! about many at once.
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::Person;
use super::actions::joins;
use super::records::{Office, saving};

fn contact(fields: impl Into<Value>) -> Value {
    json!({ "kind": "contact", "add": fields.into() })
}

fn edit(id: &Value, edits: impl Into<Value>) -> Value {
    json!({ "kind": "contact", "id": id, "edit": edits.into() })
}

fn undoing(id: &Value) -> Value {
    json!({ "operation_id": Uuid::new_v4(), "id": id })
}

/// Undo all of it, and give the last answer.
async fn undo(office: &Office, who: &Person, id: &Value) -> Value {
    let asked = undoing(id);
    loop {
        let undone = office.ok(who, "records/undo", asked.clone()).await;
        if undone["left"] == 0 {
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
async fn at_a_terminal(office: &Office, who: &Person) {
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1",
        who.account,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

/// What an agent does for this person.
async fn agent(office: &Office, who: &Person, records: Value) -> Value {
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
    office.ok(owner, "records/erase", erase).await;
    let undone = undo(&office, owner, &undone["undo"]).await;
    assert_eq!(because(&undone), "erased");
    assert_eq!(undone["linked"], json!([]));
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
    assert_eq!(history["entries"].as_array().unwrap().len(), 50);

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
