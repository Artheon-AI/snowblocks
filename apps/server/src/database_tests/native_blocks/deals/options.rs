//! What a team changes about its stages and reasons, and what becomes of the deals that have them.
use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::sync::Notify;
use uuid::Uuid;

use super::super::super::Person;
use super::super::super::accounts::until_waiting;
use super::super::super::actions::joins;
use super::super::super::records::saving;
use super::endings::Sales;
use super::rates::adds;
use super::{Options, add, company, deal, edit, erase, stays, trash, undo};
use crate::platform::secret;

fn asks(list: &str, more: &Value) -> Value {
    let mut asked = json!({ "operation_id": secret().unwrap(), "list": list });
    let more = more.as_object().unwrap().clone();
    asked.as_object_mut().unwrap().extend(more);
    asked
}

const PATH: &str = "records/options/change";

impl Sales {
    pub(super) async fn changes(&self, list: &str, more: Value) -> Value {
        let owner = &self.office.business.owner;
        self.office.ok(owner, PATH, asks(list, &more)).await
    }

    async fn stage_is(&self, name: &str, says: Value) -> Value {
        let id = self.stages.id(name);
        self.changes("stage", json!({ "id": id, "edit": says }))
            .await
    }

    /// Remove this stage, and give its deals to the other one.
    pub(super) async fn drops(&self, name: &str, to: &str) -> Value {
        let to = json!({ "to": self.stages.id(to) });
        let id = self.stages.id(name);
        self.changes("stage", json!({ "id": id, "remove": to }))
            .await
    }

    async fn denies(&self, list: &str, more: Value) -> (u16, Value) {
        let owner = &self.office.business.owner;
        let (status, answer) = self.office.post(owner, PATH, asks(list, &more)).await;
        (status.as_u16(), answer)
    }

    /// The stages that a deal can go to, in their order.
    pub(super) async fn offered(&self, field: &str) -> Vec<Value> {
        let mut all = Options::of(&self.office, field).await;
        let mut all = std::mem::take(all.0.as_array_mut().unwrap());
        all.retain(|one| one["removed"].is_null());
        all
    }

    async fn names(&self) -> Vec<String> {
        let all = self.offered("stage").await;
        let names = all.iter().map(|one| one["name"].as_str().unwrap());
        names.map(str::to_owned).collect()
    }

    /// The cards of a column from the top.
    async fn column(&self, stage: &str) -> Vec<Value> {
        let owner = &self.office.business.owner;
        let asked = json!({ "stage": self.stages.id(stage) });
        let column = self.office.ok(owner, "crm/pipeline/stage", asked).await;
        column["ids"].as_array().unwrap().clone()
    }
}

/// What the answer of an undo says stayed: what it is about, its field and why.
pub(super) fn stayed(undone: &Value) -> Vec<[&str; 3]> {
    let all = undone["stayed"].as_array().unwrap().iter();
    let text = |one: &Value| one.as_str().unwrap_or_default().to_owned();
    all.map(|one| {
        assert_eq!(text(&one["kind"]) == "option", one["option"].is_object());
        ["kind", "field", "because"].map(|part| one[part].as_str().unwrap_or_default())
    })
    .collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_stage_stands_behind_the_open_ones() {
    let sales = Sales::open().await;
    let before = sales.names().await;
    let open = before.len() - 2;
    let last = sales.offered("stage").await[open - 1]["numbers"]["chance"].clone();
    let added = sales
        .changes("stage", json!({ "add": { "name": "Demo" } }))
        .await;
    assert_eq!(added["option"]["what"], "added");
    let now = sales.offered("stage").await;
    assert_eq!(now.len(), before.len() + 1);
    assert_eq!(now[open]["name"], "Demo");
    let halfway = last.as_i64().unwrap().midpoint(100);
    assert_eq!(now[open]["numbers"], json!({ "chance": halfway }));
    let colour = &now[open]["colour"];
    assert!(
        now[..open]
            .iter()
            .filter(|one| one["colour"] == *colour)
            .count()
            <= 1
    );

    // Everything can be said at once.
    let first = &now[0]["id"];
    let says = json!({ "name": "Call", "colour": "red", "place": { "above": first },
        "numbers": { "chance": 0, "most_days": 9999 } });
    let id = Uuid::new_v4();
    let asked = json!({ "id": id, "add": says });
    sales.changes("stage", asked).await;
    let now = sales.offered("stage").await;
    let expected = json!({ "id": id, "name": "Call", "colour": "red", "means": null,
        "numbers": { "chance": 0, "most_days": 9999 } });
    assert_eq!(now[0], expected);

    // The same request again is the same change.
    let asked = asks("stage", &json!({ "add": { "name": "Once" } }));
    let owner = &sales.office.business.owner;
    let once = sales.office.ok(owner, PATH, asked.clone()).await;
    assert_eq!(sales.office.ok(owner, PATH, asked.clone()).await, once);
    let mut other = asked;
    other["add"]["name"] = "Twice".into();
    let (status, _) = sales.office.post(owner, PATH, other).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(sales.names().await.len(), before.len() + 3);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stage_changes_field_by_field() {
    let sales = Sales::open().await;
    let before = sales.names().await;
    let changed = sales
        .stage_is(
            "Meeting",
            json!({ "name": " Demo ", "numbers": { "chance": 33, "most_days": 4 } }),
        )
        .await;
    let fields = changed["option"]["fields"].as_array().unwrap().iter();
    let fields: Vec<_> = fields.map(|one| one["field"].as_str().unwrap()).collect();
    assert_eq!(fields, ["chance", "most_days", "name"]);
    let empties = json!({ "numbers": { "most_days": null } });
    sales.stage_is("Meeting", empties).await;
    let last = &before[before.len() - 3];
    let above = json!({ "place": { "below": sales.stages.id(last) } });
    sales.stage_is("Meeting", above.clone()).await;
    let now = sales.offered("stage").await;
    let moved = &now[before.len() - 3];
    assert_eq!(moved["id"], *sales.stages.id("Meeting"));
    assert_eq!(moved["name"], "Demo");
    assert_eq!(moved["numbers"], json!({ "chance": 33 }));
    // Whoever puts it where it stands changes nothing.
    let same = sales.stage_is("Meeting", above).await;
    assert_eq!(same["revision"], Value::Null);
    // Won keeps what it means under another name.
    sales.stage_is("Won", json!({ "name": "Signed" })).await;
    let berg = company(&sales.office, "Berg").await;
    let id = sales.sells(&berg, "New").await;
    sales.wins(&id).await;
    assert_eq!(sales.status(&berg).await, "Customer");
}

/// A chance of nothing is an answer, and so is a cent of which too little is expected. Of a lost deal
/// nobody expects anything, so it says nothing there.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_of_which_nothing_is_expected_says_so() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let mut ids = Vec::new();
    for once in ["100", "0.01", "50"] {
        ids.push(adds(office, once, "EUR").await);
    }
    let never = json!({ "numbers": { "chance": 0 } });
    sales.stage_is("Meeting", never).await;
    sales.moves(&ids[0], "Meeting").await;
    sales.loses(&ids[2], "Price").await;
    let with = async |is: &str| {
        let asked = json!({ "kind": "deal", "where": [{ "field": "expected_value", "is": is }] });
        let found = office.ok(&office.business.owner, "records/list", asked);
        let found = found.await["records"].take();
        let found = found.as_array().unwrap().iter();
        let mut found: Vec<_> = found
            .map(|one| one["id"].as_str().unwrap().to_owned())
            .collect();
        found.sort_unstable();
        found
    };
    let mut open = ids[..2].to_vec();
    open.sort_unstable();
    assert_eq!(with("filled").await, open);
    assert_eq!(with("empty").await, ids[2..]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_saw_something_else_about_a_stage_hears_who_was_first() {
    let sales = Sales::open().await;
    let id = sales.stages.id("Meeting").clone();
    let saw = |saw: Value, edit: Value| json!({ "id": id, "saw": saw, "edit": edit });
    sales.stage_is("Meeting", json!({ "name": "Demo" })).await;
    let mine = saw(json!({ "name": "Meeting" }), json!({ "name": "Call" }));
    let (status, why) = sales.denies("stage", mine).await;
    assert_eq!((status, &why["error"]), (409, &"option_changed".into()));
    let owner = &sales.office.business.owner;
    let last = sales.office.ok(owner, "records/history", json!({})).await;
    let first = &last["entries"][0]["person"]["name"];
    assert!(first.is_string());
    assert_eq!(why["by"], *first);
    assert!(sales.names().await.contains(&"Demo".to_owned()));
    // Something else about it is nobody's business, and neither is what they both want.
    let likely = saw(
        json!({ "numbers": { "chance": 30 } }),
        json!({ "numbers": { "chance": 40 } }),
    );
    sales.changes("stage", likely).await;
    let same = saw(json!({ "name": "Meeting" }), json!({ "name": "Demo" }));
    assert_eq!(sales.changes("stage", same).await["revision"], Value::Null);
    let empty = saw(
        json!({ "numbers": { "most_days": null } }),
        json!({ "numbers": { "most_days": 3 } }),
    );
    assert_eq!(sales.denies("stage", empty).await.0, 409);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_refuses_what_does_not_fit_it() {
    let sales = Sales::open().await;
    let id = |name: &str| sales.stages.id(name).clone();
    let new = |says: Value| json!({ "add": says });
    let with = |key: &str, says: Value| {
        let mut asked = json!({ "name": "A" });
        asked[key] = says;
        new(asked)
    };
    let stage = |name: &str, says: Value| json!({ "id": id(name), "edit": says });
    let gone = |name: &str, to: Value| json!({ "id": id(name), "remove": to });
    let invalid = [
        with("colour", "gold".into()),
        with("numbers", json!({ "chance": 101 })),
        with("numbers", json!({ "chance": -1 })),
        with("numbers", json!({ "most_days": 0 })),
        with("numbers", json!({ "most_days": 10000 })),
        with("numbers", json!({ "size": 1 })),
        stage("New", json!({ "numbers": { "chance": null } })),
        gone("New", json!({ "to": id("New") })),
        json!({ "id": id("New"), "remove": {}, "edit": {} }),
    ];
    let unnamed = [
        new(json!({ "name": "x".repeat(61) })),
        new(json!({ "name": " " })),
        new(json!({ "colour": "red" })),
    ];
    let taken = [
        new(json!({ "name": "MEETING" })),
        stage("New", json!({ "name": "Won" })),
    ];
    let fixed = [
        with("place", json!({ "below": id("Won") })),
        stage("Won", json!({ "colour": "red" })),
        stage("Won", json!({ "numbers": { "chance": 90 } })),
        stage("Won", json!({ "place": { "above": id("New") } })),
        gone("Lost", json!({})),
        gone("New", json!({ "to": id("Lost") })),
    ];
    let unknown = [
        with("place", json!({ "below": Uuid::nil() })),
        gone("New", json!({ "to": Uuid::nil() })),
        json!({ "id": Uuid::nil(), "edit": {} }),
    ];
    for (status, error, all) in [
        (400, "invalid_request", &invalid[..]),
        (422, "invalid_name", &unnamed),
        (409, "option_name_taken", &taken),
        (409, "option_fixed", &fixed),
        (404, "option_unknown", &unknown),
    ] {
        for asked in all {
            let said = sales.denies("stage", asked.clone()).await;
            let why = (said.0, &said.1["error"]);
            assert_eq!(why, (status, &error.into()), "{asked}");
        }
    }
    sales.changes("status", new(json!({ "name": "A" }))).await;
    let said = sales.denies("unknown", new(json!({ "name": "A" }))).await;
    assert_eq!(said.0, 400);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_open_stage_and_one_reason_stay_and_there_are_up_to_twenty_stages() {
    let sales = Sales::open().await;
    let new = |name: &str| json!({ "add": { "name": name } });
    let open = sales.names().await.len() - 2;
    for number in open..20 {
        let one = new(&format!("Step {number}"));
        sales.changes("stage", one).await;
    }
    let said = sales.denies("stage", new("A")).await;
    assert_eq!(said, (409, json!({ "error": "option_limit", "most": 20 })));
    let all = sales.offered("stage").await;
    let (last, others) = all[..20].split_last().unwrap();
    for one in others {
        let gone = json!({ "id": one["id"], "remove": {} });
        sales.changes("stage", gone).await;
    }
    let said = sales.denies("stage", json!({ "id": last["id"], "remove": {} }));
    assert_eq!(said.await.1["error"], "last_option");
    let reasons = sales.offered("lost_because").await;
    let (last, others) = reasons.split_last().unwrap();
    for one in others {
        let gone = json!({ "id": one["id"], "remove": {} });
        sales.changes("lost_because", gone).await;
    }
    let gone = json!({ "id": last["id"], "remove": {} });
    let said = sales.denies("lost_because", gone).await;
    assert_eq!(said.1["error"], "last_option");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stage_that_goes_gives_its_deals_to_another_one() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let mut all = Vec::new();
    for _ in 0..3 {
        all.push(sales.sells(&berg, "Meeting").await);
    }
    let lost = sales.sells(&berg, "Meeting").await;
    sales.loses(&lost, "Price").await;
    let pause = json!({ "paused_until": sales.day(9).await });
    sales.sets("deal", &all[0], pause).await;
    let top = json!([{ "kind": "deal", "id": all[1], "place": { "above": all[2] } }]);
    office.save(owner, top).await;
    let there = sales.column("Meeting").await;
    trash(office, "deal", &all[2], true).await;
    let gone = json!({ "id": sales.stages.id("Meeting"), "remove": {} });
    let said = sales.denies("stage", gone).await;
    let expected = json!({ "error": "option_used", "records": 3, "trashed": 1,
        "to": sales.stages.id("New") });
    assert_eq!(said, (409, expected));

    let removed = sales.drops("Meeting", "New").await;
    assert_eq!(removed["records"], 3);
    assert!(!sales.names().await.contains(&"Meeting".to_owned()));
    for (at, id) in all.iter().enumerate() {
        assert_eq!(sales.stage(id).await, "New");
        let said = &office.history(owner, id).await[0];
        assert_eq!(said["id"], removed["mark"]);
        assert_eq!(said["count"], 3);
        assert_eq!(said["options"][0]["name"], "Meeting");
        assert_eq!(said["options"][0]["to"]["name"], "New");
        let stays = stays(office, &sales.stages, id).await;
        let expected = [("Meeting", true), ("New", true)];
        assert_eq!(
            stays,
            expected.map(|(name, counts)| (name.to_owned(), counts))
        );
        assert_eq!(sales.read(id).await["paused_until"].is_string(), at == 0);
    }
    // What was lost there still says where.
    let now = sales.read(&lost).await;
    assert_eq!(now["lost_in"], *sales.stages.id("Meeting"));
    let pipeline = office.ok(owner, "crm/pipeline", json!({})).await;
    let stages = pipeline["stages"].as_array().unwrap();
    assert!(
        stages
            .iter()
            .all(|one| one["stage"] != *sales.stages.id("Meeting"))
    );

    // Somebody moves one on, and one more comes to where they went.
    sales.moves(&all[1], "Proposal").await;
    let later = sales.sells(&berg, "New").await;
    let undone = undo(office, &removed["mark"]).await;
    assert_eq!(undone["options"][0]["what"], "restored");
    assert_eq!(undone["options"][0]["name"], "Meeting");
    assert_eq!(stayed(&undone), [["deal", "stage", "changed"]]);
    assert_eq!(sales.names().await[1], "Meeting");
    assert_eq!(sales.stage(&later).await, "New");
    trash(office, "deal", &all[2], false).await;
    sales.moves(&all[1], "Meeting").await;
    for id in &all {
        assert_eq!(sales.stage(id).await, "Meeting");
    }
    assert!(sales.read(&all[0]).await["paused_until"].is_string());
    let put = json!([{ "kind": "deal", "id": all[1], "place": { "above": all[2] } }]);
    office.save(owner, put).await;
    assert_eq!(sales.column("Meeting").await, there);

    // Taking that back removes it again, with whoever is there by now.
    let newer = sales.sells(&berg, "Meeting").await;
    let again = undo(office, &undone["undo"]).await;
    assert_eq!(stayed(&again), [[""; 3]; 0]);
    assert_eq!(again["options"][0]["what"], "removed");
    for id in all.iter().chain([&newer]) {
        assert_eq!(sales.stage(id).await, "New");
    }
    assert!(!sales.names().await.contains(&"Meeting".to_owned()));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn cards_stand_where_they_stood_once_a_stage_is_back() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let mut all = Vec::new();
    for _ in 0..4 {
        all.push(sales.sells(&berg, "Meeting").await);
    }
    let below = |card: usize, other: usize| json!([{ "kind": "deal", "id": all[card], "place": { "below": all[other] } }]);
    office.save(owner, below(0, 3)).await;
    office.save(owner, below(2, 0)).await;
    let there = sales.column("Meeting").await;
    let removed = sales.drops("Meeting", "New").await;
    assert_eq!(sales.column("New").await.len(), 4);
    undo(office, &removed["mark"]).await;
    assert_eq!(sales.column("Meeting").await, there);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reason_a_type_and_a_role_go_the_same_way() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let lost = sales.sells(&berg, "New").await;
    sales.loses(&lost, "Price").await;
    let price = sales.reasons.id("Price");
    let to = sales.offered("lost_because").await;
    let to = &to.iter().find(|one| one["id"] != *price).unwrap()["id"];
    let gone = json!({ "id": price, "remove": { "to": to } });
    let removed = sales.changes("lost_because", gone).await;
    let now = sales.read(&lost).await;
    assert_eq!(now["lost_because"], *to);
    assert_eq!(sales.stage(&lost).await, "Lost");
    undo(office, &removed["mark"]).await;
    assert_eq!(sales.read(&lost).await["lost_because"], *price);

    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let omar = office.add(owner, json!({ "first_name": "Omar" })).await;
    let roles = Options::of(office, "contacts.role").await;
    let decides = roles.id("Decides");
    let about = json!({ "contacts": [{ "id": nora, "role": decides }, { "id": omar }] });
    let id = add(office, about).await;
    let was = sales.read(&id).await;
    // It is there although the contact is in the trash.
    trash(office, "contact", &nora, true).await;
    let to = roles.0.as_array().unwrap().iter();
    let to = to
        .map(|one| &one["id"])
        .find(|one| *one != decides)
        .unwrap();
    let gone = json!({ "id": decides, "remove": { "to": to } });
    let removed = sales.changes("role", gone).await;
    assert_eq!(removed["records"], 1);
    trash(office, "contact", &nora, false).await;
    let now = sales.read(&id).await;
    let mut expected = was["contacts"].clone();
    expected[0]["role"] = to.clone();
    assert_eq!(now["contacts"], expected);
    // Nobody gets a role that is gone.
    let mut late = now["contacts"][1].clone();
    let saw = late.clone();
    late["role"] = decides.clone();
    let late = json!([{ "field": "contacts", "saw": saw, "want": late }]);
    let problems = office.refused(owner, edit("deal", &id, late)).await;
    assert_eq!(problems[0]["reason"], "removed");
    let late = json!({ "contacts": [{ "id": omar, "role": decides }] });
    let problems = office.refused(owner, json!([deal(late)])).await;
    assert_eq!(problems[0]["reason"], "removed");
    undo(office, &removed["mark"]).await;
    assert_eq!(sales.read(&id).await["contacts"], was["contacts"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_leaves_what_somebody_changed_about_an_option_since() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let says = json!({ "name": "Demo", "colour": "red" });
    let first = sales.stage_is("Meeting", says).await;
    let was = sales.offered("stage").await[1].clone();
    let later = sales.stage_is("Meeting", json!({ "name": "Trial" })).await;
    let undone = undo(office, &first["mark"]).await;
    assert_eq!(stayed(&undone), [["option", "name", "changed"]]);
    let one = &undone["stayed"][0];
    assert_eq!(one["option"], json!({ "list": "stage", "name": "Trial" }));
    assert_eq!(
        (&one["want"], &one["now"]),
        (&"Meeting".into(), &"Trial".into())
    );
    let now = sales.offered("stage").await[1].clone();
    assert_eq!(now["name"], "Trial");
    assert_ne!(now["colour"], was["colour"]);
    let told = office.ok(
        &office.business.owner,
        "records/history",
        json!({ "id": first["mark"] }),
    );
    let told = told.await["entries"][0].take();
    assert_eq!(
        (&told["entry"], &told["stayed"]),
        (&"options".into(), &"some".into())
    );

    // Somebody else has the old name by then.
    let new = json!({ "add": { "name": "demo" } });
    let added = sales.changes("stage", new).await;
    let undone = undo(office, &later["mark"]).await;
    assert_eq!(stayed(&undone), [["option", "name", "taken"]]);

    // One that is new stays with the deals that are in it.
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "New").await;
    let to = json!([{ "field": "stage", "saw": sales.stages.id("New"),
        "want": added["option"]["id"] }]);
    office
        .save(&office.business.owner, edit("deal", &id, to))
        .await;
    let undone = undo(office, &added["mark"]).await;
    assert_eq!(stayed(&undone), [["option", "", "linked"]]);
    trash(office, "deal", &id, true).await;
    erase(office, &id).await;
    undo(office, &undone["undo"]).await;
    let undone = undo(office, &added["mark"]).await;
    assert_eq!(stayed(&undone), [["option", "", "linked"]; 0]);
    assert!(!sales.names().await.contains(&"demo".to_owned()));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stage_that_moved_goes_back_and_the_last_one_stays() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let before = sales.names().await;
    let above = json!({ "place": { "above": sales.stages.id("New") } });
    let moved = sales.stage_is("Proposal", above).await;
    let between = json!({ "add": { "name": "Demo",
        "place": { "below": sales.stages.id("Meeting") } } });
    let added = sales.changes("stage", between).await;
    undo(office, &moved["mark"]).await;
    let mut with = before.clone();
    with.insert(2, "Demo".to_owned());
    let mut now = sales.names().await;
    now.sort_unstable();
    with.sort_unstable();
    assert_eq!(now, with);
    let demo = &added["option"]["id"];
    let open = sales.offered("stage").await;
    for one in &open[..open.len() - 2] {
        if one["id"] != *demo {
            let gone = json!({ "id": one["id"], "remove": {} });
            sales.changes("stage", gone).await;
        }
    }
    let undone = undo(office, &added["mark"]).await;
    assert_eq!(stayed(&undone), [["option", "", "last"]]);
    assert_eq!(sales.names().await[0], "Demo");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_whoever_manages_a_workspace_changes_its_options() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let admin = &office.business.admin;
    let new = |name: &str| asks("stage", &json!({ "add": { "name": name } }));
    let added = office.ok(admin, PATH, new("Demo")).await;
    let (editor, viewer) = tokio::join!(
        joins(&office.db, &office.business, "editor"),
        joins(&office.db, &office.business, "viewer"),
    );
    let refused = async |who: &Person, path: &str, asked: Value| {
        let (status, answer) = office.post(who, path, asked).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{answer}");
        answer["error"].as_str().unwrap().to_owned()
    };
    for who in [&editor, &viewer] {
        assert_eq!(refused(who, PATH, new("Trial")).await, "forbidden");
        // Not even whether it would fit.
        let wrong = asks("stage", &json!({}));
        assert_eq!(refused(who, PATH, wrong).await, "forbidden");
    }
    let back = || json!({ "operation_id": Uuid::new_v4(), "id": added["mark"] });
    let said = refused(&editor, "records/undo", back()).await;
    assert_eq!(said, "options_for_admins");
    assert_eq!(refused(&viewer, "records/undo", back()).await, "forbidden");
    assert!(sales.names().await.contains(&"Demo".to_owned()));
    office.ok(admin, "records/undo", back()).await;
    assert!(!sales.names().await.contains(&"Demo".to_owned()));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_saw_a_stage_that_is_gone_hears_it_or_moves_on() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let (id, other) = (
        sales.sells(&berg, "Meeting").await,
        sales.sells(&berg, "New").await,
    );
    let stage = |name: &str| sales.stages.id(name).clone();
    sales.drops("Meeting", "New").await;
    // Whoever still sees the old stage hears where the deal is, as after any move.
    let moves = |saw: &str, want: &str| json!([{ "field": "stage", "saw": stage(saw), "want": stage(want) }]);
    let problems = office.refused(owner, edit("deal", &id, moves("Meeting", "Proposal")));
    let problems = problems.await;
    assert_eq!(problems[0]["reason"], "changed");
    assert_eq!(problems[0]["saved"], stage("New"));
    // Where it is by now is no other change.
    let same = office.save(owner, edit("deal", &id, moves("Meeting", "New")));
    assert_eq!(same.await["revision"], Value::Null);
    let problems = office.refused(owner, edit("deal", &other, moves("New", "Meeting")));
    assert_eq!(problems.await[0]["reason"], "removed");
    let new = json!([deal(
        json!({ "company": { "id": berg }, "stage": stage("Meeting") })
    )]);
    assert_eq!(office.refused(owner, new).await[0]["reason"], "removed");
}

/// The order of the two is up to whoever has the lock first, and both end well.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "a transaction of the test holds the lock that both wait for"
)]
async fn a_move_into_a_stage_that_goes_is_in_the_removal_or_hears_of_it() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let stage = |name: &str| sales.stages.id(name).clone();
    for move_first in [true, false] {
        let id = sales.sells(&berg, "New").await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        // Both wait here, in the order in which they came.
        sqlx::query!(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            format!(
                "{}/option/{}",
                office.business.workspace,
                stage("Meeting").as_str().unwrap()
            ),
        )
        .execute(&mut *held)
        .await
        .unwrap();
        let to = json!([{ "field": "stage", "saw": stage("New"), "want": stage("Meeting") }]);
        let turn = Notify::new();
        let moves = async {
            if !move_first {
                turn.notified().await;
            }
            let moved = saving(edit("deal", &id, to));
            office.post(owner, "records/save", moved).await
        };
        let removes = async {
            if move_first {
                turn.notified().await;
            }
            sales.drops("Meeting", "New").await
        };
        let release = async {
            until_waiting(&mut held, 1).await;
            turn.notify_one();
            until_waiting(&mut held, 2).await;
            held.commit().await.unwrap();
        };
        let ((status, answer), gone, ()) = tokio::join!(moves, removes, release);
        if move_first {
            assert_eq!(status, StatusCode::OK, "{answer}");
            assert_eq!(gone["records"], 1);
            assert_eq!(sales.stage(&id).await, "New");
            undo(office, &gone["mark"]).await;
        } else {
            assert_eq!(answer["problems"][0]["reason"], "removed", "{answer}");
            assert_eq!(sales.stage(&id).await, "New");
        }
    }
}

/// The removal read its deals by then, and has to look again at what somebody changed since.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "a transaction of the test holds what the removal waits for"
)]
async fn a_removal_keeps_what_was_changed_and_erased_while_it_began() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "New").await;
    let other = sales.sells(&berg, "New").await;
    let saw = office.read(owner, &other).await["name"].clone();
    let gone = office.add(owner, json!({ "first_name": "Ivo" })).await;
    let joins = json!([{ "field": "contacts", "want": { "id": gone } }]);
    office.save(owner, edit("deal", &id, joins)).await;
    trash(office, "contact", &gone, true).await;
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        format!("{}/options", office.business.workspace),
    )
    .execute(&mut *held)
    .await
    .unwrap();
    let meanwhile = async {
        until_waiting(&mut held, 1).await;
        erase(office, &gone).await;
        let name = json!([{ "field": "name", "saw": saw, "want": "Other" }]);
        office.save(owner, edit("deal", &other, name)).await;
        held.commit().await.unwrap();
    };
    let (removed, ()) = tokio::join!(sales.drops("New", "Meeting"), meanwhile);
    assert_eq!(removed["records"], 2);
    assert_eq!(office.read(owner, &other).await["name"], "Other");
    assert_eq!(office.read(owner, &id).await["contacts"], Value::Null);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "a transaction of the test holds a deal until both wait"
)]
async fn a_new_deal_does_not_start_in_a_stage_that_just_goes() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "New").await;
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT id FROM deals WHERE workspace_id = $1 AND id = $2 FOR UPDATE",
        office.business.workspace,
        id.parse::<Uuid>().unwrap(),
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    let turn = Notify::new();
    let adds = async {
        turn.notified().await;
        let new = json!([{ "kind": "deal", "add": { "company": { "id": berg } } }]);
        office.save(owner, new).await
    };
    let release = async {
        until_waiting(&mut held, 1).await;
        turn.notify_one();
        until_waiting(&mut held, 2).await;
        held.commit().await.unwrap();
    };
    let (_, added, ()) = tokio::join!(sales.drops("New", "Meeting"), adds, release);
    let new = added["records"][0]["id"].as_str().unwrap();
    assert_eq!(sales.stage(new).await, "Meeting");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn open_pages_hear_that_an_option_changed() {
    let sales = Sales::open().await;
    let workspace = sales.office.business.workspace;
    let news = async |since: i64| {
        let seen =
            sqlx::query_scalar!(r#"SELECT record_mark($1, $2) AS "mark!""#, workspace, since,);
        let mark = seen
            .fetch_one(sales.office.db.pool().unwrap())
            .await
            .unwrap();
        let row = sqlx::query!(
            r#"SELECT revision AS "revision!", options AS "options!"
            FROM record_news($1, $2, $3, ARRAY['deal'])"#,
            workspace,
            since,
            json!([{ "revision": since, "mark": mark }]),
        );
        let row = row
            .fetch_one(sales.office.db.pool().unwrap())
            .await
            .unwrap();
        (row.revision, row.options)
    };
    let berg = company(&sales.office, "Berg").await;
    let (now, _) = news(0).await;
    sales.sells(&berg, "New").await;
    let (then, options) = news(now).await;
    assert!(!options);
    let chance = json!({ "numbers": { "chance": 77 } });
    sales.stage_is("New", chance).await;
    assert!(news(then).await.1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn removing_a_busy_stage_keeps_pauses_and_reaches_the_trash_in_both_directions() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let company = company(office, "Lime").await;
    let mut ids = Vec::new();
    for _ in 0..6 {
        let sold=office.save(owner,json!(vec![json!({"kind":"deal","add":{"company":{"id":company},"stage":sales.stages.id("New")}});100])).await;
        ids.extend(
            sold["records"]
                .as_array()
                .unwrap()
                .iter()
                .map(|one| one["id"].as_str().unwrap().to_owned()),
        );
    }
    ids.sort();
    let first = &ids[0];
    let last = &ids[599];
    sales
        .sets("deal", first, json!({"paused_until":sales.day(7).await}))
        .await;
    trash(office, "deal", first, true).await;
    let part = || {
        crate::records::job_part(
            &office.db,
            crate::native_blocks::crm::KINDS,
            office.business.workspace,
        )
    };
    let job = &sales.drops("New", "Meeting").await["job"];
    assert_eq!(job["total"], 600);
    assert!(part().await.unwrap());
    let progress = office.ok(owner, "jobs/show", json!({"id":job["id"]})).await;
    assert_eq!(progress["changed"], 100);
    assert_eq!(sales.stage(first).await, "Meeting");
    assert_eq!(sales.stage(last).await, "New");
    let extra = add(office, json!({"company":{"id":company}})).await;
    assert_eq!(sales.stage(&extra).await, "Meeting");
    while part().await.unwrap() {}
    assert_eq!(sales.stage(last).await, "Meeting");
    assert!(sales.read(first).await["paused_until"].is_string());
    assert_eq!(stays(office, &sales.stages, first).await.len(), 2);
    undo(office, &job["run"]).await;
    while part().await.unwrap() {}
    assert_eq!(sales.stage(first).await, "New");
    assert_eq!(sales.stage(last).await, "New");
    trash(office, "deal", first, false).await;
    assert!(sales.read(first).await["paused_until"].is_string());
    assert_eq!(sales.column("New").await.len(), 600);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_busy_reason_moves_a_hundred_at_a_time() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let company = company(office, "Lime").await;
    let price = sales.reasons.id("Price");
    let to = sales.offered("lost_because").await;
    let to = &to.iter().find(|one| one["id"] != *price).unwrap()["id"];
    let mut ids = Vec::new();
    for count in [200, 200, 101] {
        let sold=office.save(owner,json!(vec![json!({"kind":"deal","add":{
            "company":{"id":company},"stage":sales.stages.id("Lost"),"lost_because":price
        }});count])).await;
        ids.push(sold["records"][0]["id"].as_str().unwrap().to_owned());
    }
    let job = &sales
        .changes("lost_because", json!({"id":price,"remove":{"to":to}}))
        .await["job"];
    let part = || {
        crate::records::job_part(
            &office.db,
            crate::native_blocks::crm::KINDS,
            office.business.workspace,
        )
    };
    assert!(part().await.unwrap());
    let progress = office.ok(owner, "jobs/show", json!({"id":job["id"]})).await;
    assert_eq!(progress["changed"], 100);
    while part().await.unwrap() {}
    for id in &ids {
        assert_eq!(sales.read(id).await["lost_because"], *to);
    }
    undo(office, &job["run"]).await;
    while part().await.unwrap() {}
    for id in &ids {
        assert_eq!(sales.read(id).await["lost_because"], *price);
    }
}
