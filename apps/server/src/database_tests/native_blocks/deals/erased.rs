//! Somebody who is in deals is erased. The deals stay, and nothing in the database says any more who
//! that was.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};

use axum::http::StatusCode;
use serde_json::{Value, json};
use sqlx::PgConnection;
use tokio::time::{Duration, sleep};
use uuid::Uuid;

use super::super::super::accounts::until_waiting;
use super::super::super::actions::joins;
use super::super::super::records::{Office, saving};
use super::super::super::trash::places_with;
use super::super::super::undo::{agent, at_a_terminal};
use super::endings::Sales;
use super::{add, company, deal, edit, erase, found, trash, undo};

/// A contact whom no other test has, who was called something else before.
struct Zoe {
    id: String,
    name: String,
    before: String,
    email: String,
    /// The digits behind `+420`.
    digits: String,
}

impl Zoe {
    async fn new(office: &Office) -> Self {
        let owner = &office.business.owner;
        let word = || format!("Q{}", Uuid::new_v4().simple());
        let (last, before) = (word(), word());
        let email = format!("{}@home.example", word().to_lowercase());
        let number = 100_000_000 + Uuid::new_v4().as_u128() % 900_000_000;
        let digits = number.to_string();
        let phone = format!("+420 {} {} {}", &digits[..3], &digits[3..6], &digits[6..]);
        let id = office
            .add(
                owner,
                json!({ "first_name": "Zoë", "last_name": before, "emails": [email],
                    "phones": [phone], "companies": [] }),
            )
            .await;
        // The history of the contact is the only place that still knows what was there before.
        let edits = json!([
            { "field": "last_name", "saw": before, "want": last },
            { "field": "emails", "saw": email },
            { "field": "phones", "saw": phone },
        ]);
        office.save(owner, edit("contact", &id, edits)).await;
        Self {
            id,
            name: format!("Zoë {last}"),
            before: format!("Zoë {before}"),
            email,
            digits,
        }
    }

    /// The tables that say something of them. Of a name the last one is enough, which nobody else
    /// has.
    async fn places(&self, office: &Office) -> Vec<String> {
        let last = |name: &str| name.split_once(' ').unwrap().1.to_owned();
        let [one, two, three] = [0, 3, 6].map(|at| &self.digits[at..at + 3]);
        let mut all = Vec::new();
        for word in [
            last(&self.name),
            last(&self.before),
            self.email.clone(),
            self.digits.clone(),
            format!("{one} {two} {three}"),
            format!("{one}-{two}-{three}"),
        ] {
            all.extend(places_with(office, &word).await);
        }
        all.sort();
        all.dedup();
        all
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_in_their_deals_says_who_was_erased() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let zoe = Zoe::new(office).await;
    let berg = company(office, "Berg").await;
    let with = json!([{ "id": zoe.id }]);
    let one_two_three = [0, 3, 6].map(|at| &zoe.digits[at..at + 3]).join("-");

    // Lost twice with a note about them, and open again after the first time.
    let twice = json!({ "name": format!("Pilot for {}", zoe.name), "contacts": with });
    let twice = add(office, twice).await;
    let note = format!(
        "{} said no, {}, {one_two_three}. Zoë is on leave.",
        zoe.before.to_uppercase(),
        zoe.email
    );
    sales.loses(&twice, "Price").await;
    let noted = sales
        .sets("deal", &twice, json!({ "lost_note": note }))
        .await;
    sales.moves(&twice, "Proposal").await;
    sales.loses(&twice, "Timing").await;
    let again = format!("Call 00420{} or {}", zoe.digits, zoe.email.to_uppercase());
    let noted_again = sales
        .sets("deal", &twice, json!({ "lost_note": again }))
        .await;
    // They were in this one once, and an undo remembers a name that it could not put back.
    let once = json!({ "name": format!("{} renewal", zoe.name), "company": { "id": berg },
        "contacts": with });
    let once = add(office, once).await;
    let left = json!([{ "field": "contacts", "saw": { "id": zoe.id } }]);
    office.save(owner, edit("deal", &once, left)).await;
    let renames = async |name: String| sales.sets("deal", &once, json!({ "name": name })).await;
    let first = renames(format!("Offer to {}", zoe.name)).await;
    let second = renames(format!("Renewal, {}", zoe.name)).await;
    let stayed = undo(office, &first["mark"]).await;
    assert_eq!(stayed["stayed_count"], 1, "{stayed}");
    // Nobody named this one, so it is called after them, and it is in the trash.
    let called = add(office, json!({ "contacts": with })).await;
    assert_eq!(sales.read(&called).await["name"], *zoe.name);
    trash(office, "deal", &called, true).await;
    // This one was added with everything, so only the digest of that save says something of them.
    let adding = saving(json!([deal(
        json!({ "name": format!("{} again", zoe.name),
        "company": { "id": berg }, "contacts": with })
    )]));
    office.ok(owner, "records/save", adding.clone()).await;

    trash(office, "contact", &zoe.id, true).await;
    let there = zoe.places(office).await;
    for table in [
        "changed_records",
        "deal_endings",
        "deals",
        "record_undo_kept",
    ] {
        assert!(there.iter().any(|one| one == table), "{table}: {there:?}");
    }
    erase(office, &zoe.id).await;
    assert_eq!(zoe.places(office).await, [""; 0]);

    let now = sales.read(&twice).await;
    assert_eq!(now["name"], "Pilot for Removed contact");
    assert_eq!(now["lost_note"], "Call Removed contact or Removed contact");
    // Nobody can correct the note of an earlier loss, so their first name went out of it as well.
    assert_eq!(
        now["lost_before_note"],
        "Removed contact said no, Removed contact, Removed contact. Removed contact is on leave."
    );
    assert_eq!(sales.read(&once).await["name"], "Renewal, Removed contact");
    let trashed = sales.read(&called).await;
    assert_eq!(trashed["name"], "Removed contact");
    assert!(trashed["trashed_at"].is_string());
    assert_eq!(found(office, &zoe.name).await, [Value::Null; 0]);
    assert_eq!(found(office, "removed contact").await.len(), 3);

    // What took it away says what is there now, and the older changes nothing of a text.
    let history = office.history(owner, &twice).await;
    let said = history[0]["fields"].as_array().unwrap();
    let name = said.iter().find(|one| one["field"] == "name").unwrap();
    assert_eq!(name["before"], Value::Null);
    assert_eq!(name["after"], "Pilot for Removed contact");
    let older = history[1..]
        .iter()
        .flat_map(|one| one["fields"].as_array().unwrap());
    let older: Vec<_> = older.map(|one| one["field"].as_str().unwrap()).collect();
    assert!(
        !older.contains(&"name") && !older.contains(&"lost_note"),
        "{older:?}"
    );
    assert!(older.contains(&"lost_because"), "{older:?}");

    // No undo knows it any more, and the save cannot be sent again.
    for change in [&noted["mark"], &noted_again["mark"], &second["mark"]] {
        let undo = json!({ "operation_id": Uuid::new_v4(), "id": change });
        let (_, answer) = office.post(owner, "records/undo", undo).await;
        assert_eq!(answer["error"], "change_unknown");
    }
    // The undo that put nothing back only counts again.
    undo(office, &stayed["undo"]).await;
    let (status, answer) = office.post(owner, "records/save", adding).await;
    assert_eq!(
        (status, &answer["error"]),
        (StatusCode::CONFLICT, &"operation_reused".into())
    );
    assert_eq!(zoe.places(office).await, [""; 0]);
}

/// Those of others and of deals that they were never in are not looked at.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_text_that_is_not_about_them_stays() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let owner = &office.business.owner;
    let named = |first: &str, last: &str| json!({ "first_name": first, "last_name": last });
    let ann = office.add(owner, named("Ann", "Lee")).await;
    let leeds = office.add(owner, named("Ann", "Leeds")).await;
    let both = json!({ "name": "Ann Leeds, not Ann Lee, and Ann",
        "contacts": [{ "id": ann }, { "id": leeds }] });
    let both = add(office, both).await;
    let other = json!({ "name": "Ann Lee Ltd", "contacts": [{ "id": leeds }] });
    let other = add(office, other).await;
    trash(office, "contact", &ann, true).await;
    erase(office, &ann).await;
    let name = sales.read(&both).await["name"].take();
    assert_eq!(name, "Ann Leeds, not Removed contact, and Ann");
    let now = sales.read(&other).await;
    assert_eq!(
        (&now["name"], &now["version"]),
        (&"Ann Lee Ltd".into(), &1.into())
    );
}

/// Whoever is about to erase somebody reads the texts that only a person can judge.
/// No list says it, because nobody is found by a company or a contact in the trash.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_deletes_somebody_hears_what_stays() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let mut people = Vec::new();
    for name in ["Nora", "Omar", "Ina"] {
        let one = json!({ "first_name": name, "companies": [{ "id": berg }] });
        people.push(office.add(owner, one).await);
    }
    let nora = &people[0];
    let mut deals = Vec::new();
    for name in ["Pilot", "Audit", "Training"] {
        let one = json!({ "name": name, "company": { "id": berg }, "contacts": [{ "id": nora }] });
        deals.push(add(office, one).await);
    }
    add(
        office,
        json!({ "name": "Theirs", "contacts": [{ "id": nora }] }),
    )
    .await;
    sales.loses(&deals[1], "Price").await;
    trash(office, "deal", &deals[2], true).await;
    trash(office, "contact", &people[2], true).await;
    let stays = async |id: &str| {
        let asked = json!({ "ids": [id], "stays": true });
        office.ok(owner, "records/read", asked).await["stays"].clone()
    };
    assert_eq!(stays(&berg).await, json!({}));
    trash(office, "company", &berg, true).await;
    trash(office, "contact", nora, true).await;
    let left = json!({ "company": 0, "contact": 1, "deal": 1, "task": 0, "note": 0, "file": 0 });
    assert_eq!(stays(&berg).await[&berg], left);
    let left = json!({ "company": 0, "contact": 0, "deal": 2, "task": 0, "note": 0, "file": 0 });
    assert_eq!(stays(nora).await[nora], left);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_first_name_alone_is_left_to_a_person() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let zoe = Zoe::new(office).await;
    let with = json!([{ "id": zoe.id }]);
    let named = |name: &str| add(office, json!({ "name": name, "contacts": with }));
    let pilot = named("Pilot for ZOE").await;
    named(&format!("Offer to {}", zoe.name)).await;
    named("Zoetrope").await;
    let gone = named("Zoe's renewal").await;
    trash(office, "deal", &gone, true).await;
    sales.loses(&pilot, "Price").await;
    let note = format!(
        "{} and Zoë said no, says {}",
        zoe.name,
        zoe.before.split_once(' ').unwrap().1
    );
    sales
        .sets("deal", &pilot, json!({ "lost_note": note }))
        .await;
    // Nobody links this one to them.
    add(
        office,
        json!({ "name": "Zoë", "company": { "new": "Zoë" } }),
    )
    .await;
    let find = async || {
        let found = office
            .ok(owner, "records/mentions", json!({ "ids": [zoe.id] }))
            .await;
        let all = found["mentions"].as_array().unwrap().iter();
        let all = all.map(|one| {
            assert_eq!(one["kind"], "deal");
            [
                &one["id"],
                &one["field"],
                &crate::database_tests::marked(one),
                &one["trashed"],
            ]
            .map(Clone::clone)
        });
        let all: Vec<_> = all.collect();
        assert_eq!(found["count"], all.len());
        all
    };
    // Nobody asked to erase them yet.
    assert_eq!(find().await, [] as [[Value; 4]; 0]);
    trash(office, "contact", &zoe.id, true).await;
    let last = zoe.before.split_once(' ').unwrap().1;
    let of = |id: &str, field: &str, words: Value, trashed: bool| {
        [json!(id), json!(field), words, json!(trashed)]
    };
    let in_trash = || of(&gone, "name", json!(["Zoe"]), true);
    let mut all = find().await;
    all.sort_by_key(|one| one[1] == "lost_note" || one[3] == true);
    assert_eq!(
        all,
        [
            of(&pilot, "name", json!(["ZOE"]), false),
            of(&pilot, "lost_note", json!(["Zoë", last]), false),
            in_trash(),
        ]
    );
    // They correct these, and what nobody corrects stays as it is.
    let right = json!({ "name": "Pilot", "lost_note": "They said no" });
    sales.sets("deal", &pilot, right).await;
    assert_eq!(find().await, [in_trash()]);
    let editor = joins(&office.db, &office.business, "editor").await;
    let asked = json!({ "ids": [zoe.id] });
    let (status, _) = office.post(&editor, "records/mentions", asked).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    erase(office, &zoe.id).await;
    assert_eq!(sales.read(&gone).await["name"], "Zoe's renewal");
    assert_eq!(zoe.places(office).await, [""; 0]);
}

/// Hold a change of this record, for which whoever erases it waits at the very end.
async fn holds(held: &mut PgConnection, id: &str) {
    sqlx::query!(
        "SELECT revision FROM record_changes WHERE (workspace_id, revision) IN
            (SELECT workspace_id, revision FROM changed_records WHERE record_id = $1) FOR UPDATE",
        id.parse::<Uuid>().unwrap(),
    )
    .fetch_all(held)
    .await
    .unwrap();
}

/// Each was sent before the name was gone, and gets the deal after that. Of one workspace only two write at
/// once, so each has somebody else.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "the test decides when the record is free"
)]
async fn whoever_waits_for_the_one_who_erases_brings_no_name_back() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    at_a_terminal(office, owner).await;
    let says = |id: &str, field: &str, saw: Value, want: Value| {
        edit(
            "deal",
            id,
            json!([{ "field": field, "saw": saw, "want": want }]),
        )
    };
    for what in ["lost_note", "name", "undo", "undo a part"] {
        let zoe = Zoe::new(office).await;
        let named = || json!(format!("For {}", zoe.name));
        let new = json!({ "name": "Pilot", "contacts": [{ "id": zoe.id }] });
        let id = &add(office, new).await;
        if what == "lost_note" {
            sales.loses(id, "Price").await;
        }
        let (path, body) = match what {
            "lost_note" => ("records/save", saving(says(id, what, Value::Null, named()))),
            "name" => (
                "records/save",
                saving(says(id, what, json!("Pilot"), named())),
            ),
            _ => {
                office
                    .save(owner, says(id, "name", json!("Pilot"), named()))
                    .await;
                let change = says(id, "name", named(), json!("Later"));
                let change = agent(office, owner, change).await;
                let mut undo = json!({ "operation_id": Uuid::new_v4(), "id": change["mark"] });
                if what == "undo a part" {
                    undo["id"] = office.history(owner, id).await[0]["run"].take();
                    undo["record"] = json!(id);
                }
                ("records/undo", undo)
            }
        };
        trash(office, "contact", &zoe.id, true).await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        holds(&mut held, &zoe.id).await;
        let ((), (status, answer)) = tokio::join!(erase(office, &zoe.id), async {
            until_waiting(&mut held, 1).await;
            let (answer, ()) = tokio::join!(office.post(owner, path, body), async {
                until_waiting(&mut held, 2).await;
                held.commit().await.unwrap();
            });
            answer
        });
        if path == "records/save" {
            assert_eq!(status, StatusCode::CONFLICT, "{what}: {answer}");
            let problem = &answer["problems"][0];
            assert_eq!(
                (&problem["reason"], &problem["field"]),
                (&"erased".into(), &what.into())
            );
        } else {
            assert_eq!(status, StatusCode::OK, "{what}: {answer}");
            assert_eq!(sales.read(id).await["name"], "Later", "{what}");
        }
        assert_eq!(zoe.places(office).await, [""; 0], "{what}");
    }
}

/// Somebody was faster and changed the text. That one counts, and not the one from before.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "the test decides when the record is free"
)]
async fn whoever_erases_waits_for_a_change_of_a_deal() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let zoe = Zoe::new(office).await;
    let new = json!({ "name": format!("Pilot for {}", zoe.name), "company": { "new": "Berg" },
        "contacts": [{ "id": zoe.id }] });
    let id = add(office, new).await;
    // Whoever is still in a deal is taken out of it, which also waits.
    let left = json!([{ "field": "contacts", "saw": { "id": zoe.id } }]);
    office
        .save(&office.business.owner, edit("deal", &id, left))
        .await;
    trash(office, "contact", &zoe.id, true).await;
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "UPDATE deals SET name = $2 WHERE id = $1",
        id.parse::<Uuid>().unwrap(),
        format!("Renewal for {}", zoe.name),
    )
    .execute(&mut *held)
    .await
    .unwrap();
    tokio::join!(erase(office, &zoe.id), async {
        until_waiting(&mut held, 1).await;
        held.commit().await.unwrap();
    });
    assert_eq!(sales.read(&id).await["name"], "Renewal for Removed contact");
}

/// Two people of one deal go at once, and the names of both go out of it.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_are_erased_from_one_deal_at_once() {
    let sales = Sales::open().await;
    let office = &sales.office;
    for _ in 0..5 {
        let (one, two) = (Zoe::new(office).await, Zoe::new(office).await);
        let new = json!({ "name": format!("{} and {}", one.name, two.name),
            "contacts": [{ "id": one.id }, { "id": two.id }] });
        let id = add(office, new).await;
        for who in [&one, &two] {
            trash(office, "contact", &who.id, true).await;
        }
        tokio::join!(erase(office, &one.id), erase(office, &two.id));
        let name = sales.read(&id).await["name"].take();
        assert_eq!(name, "Removed contact and Removed contact");
        for who in [&one, &two] {
            assert_eq!(who.places(office).await, [""; 0]);
        }
    }
}

/// How many people are erased while others change their deals.
const ERASED: usize = 6;
/// So much happens before each of them goes.
const STEPS: usize = 15;

/// Change this deal in one of many ways, from what it says now. Whoever finds the name there writes
/// it again.
async fn sells(sales: &Sales, zoe: &Zoe, id: &str, at: usize) -> (&'static str, bool) {
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let now = sales.read(id).await;
    let is_there = now["name"].as_str().unwrap().contains(&zoe.name);
    let who = if is_there { &zoe.name } else { "nobody" };
    let mut edits = vec![json!({ "field": "name", "saw": now["name"],
        "want": format!("Offer {at} for {who}") })];
    let mut sets = |field: &str, want: Value| {
        if now[field] != want {
            edits.push(json!({ "field": field, "saw": now[field], "want": want }));
        }
    };
    let what = ["loses", "undoes", "moves", "undoes", "wins"][at % 5];
    match what {
        "loses" => {
            sets("stage", json!(sales.stages.id("Lost")));
            sets("lost_because", json!(sales.reasons.id("Price")));
            sets(
                "lost_note",
                json!(format!(
                    "{at}: {who} said no, {}",
                    if is_there { &zoe.email } else { "" }
                )),
            );
        }
        "moves" => sets("stage", json!(sales.stages.id("Proposal"))),
        "wins" => sets("stage", json!(sales.stages.id("Won"))),
        _ => {
            let history = office.history(owner, id).await;
            let change = &history[at % history.len().min(3)]["id"];
            let undo = json!({ "operation_id": Uuid::new_v4(), "id": change });
            let (status, answer) = office.post(owner, "records/undo", undo).await;
            let fine = status == StatusCode::OK || answer["error"] == "change_unknown";
            assert!(fine, "{status} {answer}");
            return (what, answer["records"].as_i64() > Some(0));
        }
    }
    let (status, answer) = office
        .post(owner, "records/save", saving(edit("deal", id, edits)))
        .await;
    // Two that wait for each other show here, because PostgreSQL ends one of them.
    assert!(
        [StatusCode::OK, StatusCode::CONFLICT].contains(&status),
        "{what}: {status} {answer}"
    );
    (what, status == StatusCode::OK)
}

/// Everybody names them for as long as they find the name there.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nobody_comes_back_while_others_go_on_with_their_deals() {
    // Of one workspace only two write at once on a server, so there is another one.
    let (sales, other) = tokio::join!(Sales::open(), Office::open());
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let mut all = Vec::new();
    for _ in 0..ERASED {
        let zoe = Zoe::new(office).await;
        let new =
            json!({ "name": format!("Pilot for {}", zoe.name), "contacts": [{ "id": zoe.id }] });
        let deals = [add(office, new.clone()).await, add(office, new).await];
        trash(office, "contact", &zoe.id, true).await;
        all.push((zoe, deals));
    }
    let (stop, steps, all) = (AtomicBool::new(false), AtomicUsize::new(0), &all);
    let sell = async |seller: usize| {
        let mut did = std::collections::HashMap::new();
        for at in seller.. {
            if stop.load(Relaxed) {
                break;
            }
            // Those who go next, so that somebody always changes the deal of whoever is erased.
            let (zoe, deals) = &all[at / 2 % ERASED];
            steps.fetch_add(1, Relaxed);
            let (what, worked) = sells(&sales, zoe, &deals[at % 2], at + seller).await;
            *did.entry(what).or_insert(0) += usize::from(worked);
        }
        did
    };
    let erases = async {
        for (zoe, _) in all {
            // Enough of each kind happens in between, however slow the machine is.
            let until = steps.load(Relaxed) + STEPS;
            while steps.load(Relaxed) < until {
                sleep(Duration::from_millis(5)).await;
            }
            let gone = json!({ "operation_id": Uuid::new_v4(), "ids": [zoe.id] });
            other.ok(owner, "records/erase", gone).await;
        }
        stop.store(true, Relaxed);
    };
    let (one, two, three, ()) = tokio::join!(sell(0), sell(1), sell(2), erases);
    let did = [one, two, three];
    for (zoe, deals) in all {
        assert_eq!(zoe.places(office).await, [""; 0]);
        for id in deals {
            let name = sales.read(id).await["name"].take();
            assert!(!name.as_str().unwrap().contains("Zo"), "{name}");
        }
    }
    println!("{did:?}");
    for what in ["loses", "undoes", "moves", "wins"] {
        let worked: usize = did.iter().filter_map(|one| one.get(what)).sum();
        assert!(worked > ERASED, "{what}: {did:?}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_shared_reminder_keeps_the_deal_words_but_forgets_the_person() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let zoe = Zoe::new(office).await;
    let berg = company(office, "Berg").await;
    let deal = add(
        office,
        json!({"name":format!("Berg with {}",zoe.name),"contacts":[{"id":zoe.id}]}),
    )
    .await;
    let lost=sales.sets("deal",&deal,json!({
        "stage":sales.stages.id("Lost"),"lost_because":sales.reasons.id("Price"),"try_again_on":"2030-03-03"
    })).await;
    let task = lost["also"][0]["id"].as_str().unwrap();
    office
        .save(
            owner,
            edit(
                "task",
                task,
                json!([{"field":"about","want":{"id":berg,"kind":"company"}}]),
            ),
        )
        .await;
    assert_eq!(sales.read(task).await["about"].as_array().unwrap().len(), 2);
    assert!(
        zoe.places(office)
            .await
            .iter()
            .any(|name| name == "made_task_values")
    );
    trash(office, "deal", &deal, true).await;
    trash(office, "contact", &zoe.id, true).await;
    erase(office, &zoe.id).await;
    assert_eq!(zoe.places(office).await, Vec::<String>::new());
    assert_eq!(
        sales.read(task).await["title"],
        "Try Berg with Removed contact again"
    );
    erase(office, &deal).await;
    let kept = sales.read(task).await;
    assert_eq!(kept["title"], "Try Berg with Removed contact again");
    assert_eq!(kept["about"][0]["id"], berg);
    office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn earlier_losses_companies_and_job_titles_also_keep_a_name_elsewhere() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let ida = office
        .add(owner, json!({"first_name":"Ida","last_name":"Falk"}))
        .await;
    let firm = company(office, "Ida Falk & Co").await;
    sales
        .sets("company", &firm, json!({"description":"Run by Fálk, Ida"}))
        .await;
    let other = company(office, "Ida").await;
    sales
        .sets("company", &other, json!({"description":"Falk"}))
        .await;
    let jobs = json!([
        {"id":firm,"job_title":"Assistant of Ida Falk"},
        {"id":other,"job_title":"Assistant of Ida"}
    ]);
    let namesake = office
        .add(
            owner,
            json!({"first_name":"Ida","last_name":"Falk","companies":jobs}),
        )
        .await;
    let free = add(
        office,
        json!({"name":"Ask Ida Falk","company":{"id":other}}),
    )
    .await;
    let linked = add(
        office,
        json!({"name":"Ask Ida Falk too","company":{"id":other},"contacts":[{"id":ida}]}),
    )
    .await;
    let part = add(office, json!({"name":"Ask Ida","company":{"id":other}})).await;
    lose_three_times(&sales, &free, "Ida Falk").await;
    lose_three_times(&sales, &linked, "Ida Falk").await;
    lose_three_times(&sales, &part, "Ida").await;
    let unlink = json!([{"field":"contacts","saw":{"id":ida}}]);
    office.save(owner, edit("deal", &linked, unlink)).await;
    trash(office, "deal", &free, true).await;
    trash(office, "company", &firm, true).await;
    trash(office, "contact", &ida, true).await;
    other_office_with_the_same_name(office).await;
    let find = async |ids: Value| {
        let answer = office
            .ok(owner, "records/mentions", json!({"ids":ids}))
            .await;
        answer["elsewhere"].clone()
    };
    let found = find(json!([ida])).await;
    assert_eq!(found["count"], 7, "{found}");
    let mut notes = Vec::new();
    for one in found["mentions"].as_array().unwrap() {
        let key = one["field"].as_str().unwrap();
        let id = match key {
            "companies.job_title" => &namesake,
            "name" if one["kind"] == "company" => &firm,
            "description" => &firm,
            _ => &free,
        };
        assert_eq!(&one["id"], id);
        assert_eq!(one["trashed"], id != &namesake);
        let text = one["text"].as_str().unwrap();
        let want = crate::records::identifiers_in("Ida", "Falk", "", "", text);
        assert_eq!(crate::database_tests::marked(one), json!(want));
        notes.push((key, text));
    }
    notes.sort_unstable();
    assert_eq!(
        notes,
        [
            ("companies.job_title", "Assistant of Ida Falk"),
            ("description", "Run by Fálk, Ida"),
            ("lost_before_note", "First Ida Falk"),
            ("lost_before_note", "Second Ida Falk"),
            ("lost_note", "Current Ida Falk"),
            ("name", "Ask Ida Falk"),
            ("name", "Ida Falk & Co")
        ]
    );
    assert_eq!(find(json!([ida, firm, free])).await["count"], 0);
    erase(office, &ida).await;
    assert_eq!(sales.read(&free).await["lost_note"], "Current Ida Falk");
    assert_eq!(
        sales.read(&free).await["lost_before_note"],
        "Second Ida Falk"
    );
    assert_eq!(sales.read(&firm).await["description"], "Run by Fálk, Ida");
    assert_eq!(
        sales.read(&linked).await["lost_note"],
        "Current Removed contact"
    );
}

async fn other_office_with_the_same_name(office: &Office) {
    let sales = Sales::at(Office::at(office.db.clone()).await).await;
    let other = &sales.office;
    let firm = company(other, "Ida Falk").await;
    other
        .add(
            &other.business.owner,
            json!({"first_name":"Helper","companies":[{"id":firm,"job_title":"Ask Ida Falk"}]}),
        )
        .await;
    let deal = add(other, json!({"name":"Ask Ida Falk","company":{"id":firm}})).await;
    sales.loses(&deal, "Price").await;
    sales
        .sets("deal", &deal, json!({"lost_note":"Ida Falk"}))
        .await;
    sales.moves(&deal, "Meeting").await;
}

async fn lose_three_times(sales: &Sales, deal: &str, name: &str) {
    for when in ["First", "Second", "Current"] {
        if when != "First" {
            sales.moves(deal, "Meeting").await;
        }
        sales.loses(deal, "Price").await;
        sales
            .sets("deal", deal, json!({"lost_note":format!("{when} {name}")}))
            .await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_automatic_title_still_follows_its_deal_after_erasing_a_first_name() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let id = office
        .add(owner, json!({"first_name":"May","last_name":"Hill"}))
        .await;
    let firm = company(office, "Pine").await;
    let deal = add(
        office,
        json!({"name":"Visit May","company":{"id":firm},"contacts":[{"id":id}]}),
    )
    .await;
    let lost = sales.sets("deal",&deal,json!({
        "stage":sales.stages.id("Lost"),"lost_because":sales.reasons.id("Price"),"try_again_on":"2030-03-03"
    })).await;
    let task = lost["also"][0]["id"].as_str().unwrap();
    trash(office, "contact", &id, true).await;
    erase(office, &id).await;
    assert_eq!(sales.read(task).await["title"], "Try Visit May again");
    sales
        .sets("deal", &deal, json!({"name":"Visit Pine"}))
        .await;
    assert_eq!(sales.read(task).await["title"], "Try Visit Pine again");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn erasing_a_first_name_never_makes_a_manual_title_follow_the_deal() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let id = office
        .add(owner, json!({"first_name":"May","last_name":"Hill"}))
        .await;
    let firm = company(office, "Pine").await;
    let deal = add(
        office,
        json!({"name":"Visit Removed contact","company":{"id":firm},"contacts":[{"id":id}]}),
    )
    .await;
    let lost = sales.sets("deal",&deal,json!({
        "stage":sales.stages.id("Lost"),"lost_because":sales.reasons.id("Price"),"try_again_on":"2030-03-03"
    })).await;
    let task = lost["also"][0]["id"].as_str().unwrap();
    // After erasing, the latest automatic title would read just like an older
    // one. The writer deliberately returned to the older wording by hand.
    sales.sets("deal", &deal, json!({"name":"Visit May"})).await;
    assert_eq!(sales.read(task).await["title"], "Try Visit May again");
    let manual = "Try Visit Removed contact again";
    sales.sets("task", task, json!({"title":manual})).await;
    trash(office, "contact", &id, true).await;
    erase(office, &id).await;
    sales
        .sets("deal", &deal, json!({"name":"Visit Pine"}))
        .await;
    assert_eq!(sales.read(task).await["title"], manual);
}
