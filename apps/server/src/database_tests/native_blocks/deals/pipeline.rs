//! The board of deals: what is in a column and in which order, and what a drop changes.
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::super::accounts::until_waiting;
use super::super::super::actions::joins;
use super::super::super::records::{Office, saving};
use super::super::super::{Business, Person};
use super::{Options, add, deal, edit, erase, trash, undo};

/// Deals of one company, by their name.
struct Board {
    office: Office,
    stages: Options,
    company: Value,
}

impl Board {
    async fn open() -> Self {
        let office = Office::open().await;
        let saved = json!([{ "kind": "company", "add": { "name": "Berg" } }]);
        let saved = office.save(&office.business.owner, saved).await;
        let id = &saved["records"][0]["id"];
        let company = json!({ "id": id });
        let stages = Options::of(&office, "stage").await;
        Self {
            office,
            stages,
            company,
        }
    }

    fn owner(&self) -> &Person {
        &self.office.business.owner
    }

    /// Add these in this stage. They have been there since yesterday.
    async fn add(&self, stage: &str, names: &[&str]) -> Vec<String> {
        let mut ids = Vec::new();
        for name in names {
            ids.push(self.one(stage, name, json!({})).await);
        }
        self.older(&ids).await;
        ids
    }

    async fn one(&self, stage: &str, name: &str, more: Value) -> String {
        let mut fields = json!({ "name": name, "company": self.company,
            "stage": self.stages.id(stage) });
        let all = fields.as_object_mut().unwrap();
        all.extend(more.as_object().unwrap().clone());
        add(&self.office, fields).await
    }

    async fn older(&self, ids: &[String]) {
        let ids: Vec<Uuid> = ids.iter().map(|id| id.parse().unwrap()).collect();
        sqlx::query!(
            "UPDATE deals SET created_at = created_at - interval '2 days' WHERE id = ANY($1)",
            &ids,
        )
        .execute(self.office.db.pool().unwrap())
        .await
        .unwrap();
    }

    async fn ask(&self, more: Value) -> Value {
        self.office.ok(self.owner(), "crm/pipeline", more).await
    }

    fn stage<'a>(&self, all: &'a Value, stage: &str) -> &'a Value {
        let mut stages = all["stages"].as_array().unwrap().iter();
        stages
            .find(|one| one["stage"] == *self.stages.id(stage))
            .unwrap()
    }

    /// The names of the first cards, in their order.
    fn names(&self, all: &Value, stage: &str) -> Vec<String> {
        let ids = self.stage(all, stage)["ids"].as_array().unwrap().iter();
        let records = all["records"].as_array().unwrap();
        ids.map(|id| {
            let record = records.iter().find(|one| one["id"] == *id).unwrap();
            record["name"].as_str().unwrap().to_owned()
        })
        .collect()
    }

    async fn column(&self, stage: &str) -> Vec<String> {
        self.names(&self.ask(json!({})).await, stage)
    }

    async fn rest(&self, stage: &str, cursor: Option<&Value>) -> Value {
        let asked = json!({ "stage": self.stages.id(stage), "cursor": cursor });
        self.office
            .ok(self.owner(), "crm/pipeline/stage", asked)
            .await
    }

    async fn drops(&self, id: &str, place: Value) -> Value {
        self.office.save(self.owner(), drop(id, place)).await
    }

    /// Move it there, to this place if there is any.
    fn moved(&self, id: &str, from: &str, to: &str, place: Option<Value>) -> Value {
        let to =
            json!([{ "field": "stage", "saw": self.stages.id(from), "want": self.stages.id(to) }]);
        let mut records = edit("deal", id, to);
        if let Some(place) = place {
            records[0]["place"] = place;
        }
        records
    }

    /// What an open page hears that has everything up to this save.
    async fn changed_since(&self, saved: &Value) -> Value {
        let (revision, mark) = (saved["revision"].as_i64(), saved["mark"].as_str());
        let seen = json!([{ "revision": revision, "mark": mark }]);
        sqlx::query_scalar!(
            r#"SELECT to_jsonb(n) AS "news!" FROM record_news($1, $2, $3, ARRAY['deal']) n"#,
            self.office.business.workspace,
            revision,
            seen,
        )
        .fetch_one(self.office.db.pool().unwrap())
        .await
        .unwrap()
    }

    /// The IDs that the order of this stage keeps.
    async fn kept(&self, stage: &str) -> Vec<String> {
        let stage: Uuid = self.stages.id(stage).as_str().unwrap().parse().unwrap();
        let deals = sqlx::query_scalar!(
            "SELECT deals FROM deal_orders WHERE workspace_id = $1 AND stage = $2",
            self.office.business.workspace,
            stage,
        );
        let pool = self.office.db.pool().unwrap();
        let deals = deals.fetch_optional(pool).await.unwrap();
        deals
            .unwrap_or_default()
            .iter()
            .map(Uuid::to_string)
            .collect()
    }
}

fn drop(id: &str, place: Value) -> Value {
    let mut card = json!({ "kind": "deal", "id": id });
    card["place"] = place;
    json!([card])
}

fn below(id: &str) -> Value {
    json!({ "below": id })
}

fn above(id: &str) -> Value {
    json!({ "above": id })
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_column_without_a_hand_begins_with_what_is_new_and_ends_with_what_is_paused() {
    let board = Board::open().await;
    let day = |day: &str| json!({ "expected_close": day });
    let old = [
        board.one("New", "Late", day("2031-06-01")).await,
        board.one("New", "Zoe", day("2031-05-01")).await,
        board.one("New", "Adam", day("2031-05-01")).await,
        board.one("New", "Never", json!({})).await,
        board
            .one("New", "Paused", json!({ "paused_until": "2999-01-01" }))
            .await,
    ];
    board.older(&old).await;
    board.one("New", "Today", json!({})).await;
    let by_rule = ["Today", "Adam", "Zoe", "Late", "Never", "Paused"];
    assert_eq!(board.column("New").await, by_rule);

    // The first drop gives each of them its place, and one that comes later is seen first.
    board.drops(&old[0], below(&old[2])).await;
    let by_hand = ["Today", "Adam", "Late", "Zoe", "Never", "Paused"];
    assert_eq!(board.column("New").await, by_hand);
    let soon = board.one("New", "Soon", day("2031-01-01")).await;
    board.older(&[soon]).await;
    let now = board.column("New").await;
    assert_eq!(now[0], "Soon");
    assert_eq!(now[1..], by_hand);

    // Whoever sorts sees that and not the order by hand. A pause that is over is none.
    let sorted = board.ask(json!({ "sort": [{ "field": "name" }] })).await;
    let names = board.names(&sorted, "New");
    assert!(names.is_sorted(), "{names:?}");
    let today = json!([{ "field": "paused_until", "saw": "2999-01-01", "want": null }]);
    let owner = board.owner();
    board.office.save(owner, edit("deal", &old[4], today)).await;
    assert_eq!(board.column("New").await[6], "Paused");
    let moved = drop(&old[4], above(&old[2]));
    board.office.save(owner, moved).await;
    let top = &board.column("New").await[..3];
    assert_eq!(top, ["Soon", "Today", "Paused"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_drop_changes_no_deal_and_can_be_taken_back() {
    let board = Board::open().await;
    let (owner, admin) = (board.owner(), &board.office.business.admin);
    let ids = board.add("New", &["A", "B", "C", "D"]).await;
    let before = board.office.read(owner, &ids[3]).await;
    let all = board.office.ok(owner, "records/history", json!({})).await;
    let last = board.office.save(owner, saving_nothing(&ids[0])).await;
    assert_eq!(last["revision"], Value::Null);

    let asked = saving(drop(&ids[3], below(&ids[0])));
    let saved = board.office.ok(owner, "records/save", asked.clone()).await;
    assert_eq!(board.column("New").await, ["A", "D", "B", "C"]);
    assert_eq!(saved["records"][0]["stood"], below(&ids[2]));
    assert_eq!(saved["records"][0]["replaced"], json!([]));
    assert_eq!(board.office.read(owner, &ids[3]).await, before);
    let now = board.office.ok(owner, "records/history", json!({})).await;
    assert_eq!(now["entries"], all["entries"], "It is in no history");
    // There is nothing that an undo could take back.
    let undo = json!({ "operation_id": Uuid::new_v4(), "id": saved["mark"] });
    let (status, _) = board.office.post(owner, "records/undo", undo).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    // A lost answer comes again, and the place is no other one for it.
    board.drops(&ids[1], above(&ids[0])).await;
    let again = board.office.ok(owner, "records/save", asked.clone()).await;
    assert_eq!(again, saved);
    let mut other = asked;
    other["records"][0]["place"] = above(&ids[0]);
    let (status, _) = board.office.post(owner, "records/save", other).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(board.column("New").await, ["B", "A", "D", "C"]);

    // Where it stood is a place like any other, so what a colleague did meanwhile stays.
    let theirs = drop(&ids[2], above(&ids[1]));
    board.office.save(admin, theirs).await;
    assert_eq!(board.column("New").await, ["C", "B", "A", "D"]);
    let back = saved["records"][0]["stood"].clone();
    board.drops(&ids[3], back).await;
    assert_eq!(board.column("New").await, ["C", "D", "B", "A"]);
    // Whoever puts it where it stands changes nothing.
    let same = board.drops(&ids[3], below(&ids[2])).await;
    assert_eq!(same["revision"], Value::Null);

    // The one on top has nothing above it.
    let top = board.drops(&ids[2], below(&ids[0])).await;
    assert_eq!(top["records"][0]["stood"], above(&ids[3]));
    // Two cards go together.
    let both = json!([
        { "kind": "deal", "id": ids[3], "place": below(&ids[2]) },
        { "kind": "deal", "id": ids[1], "place": below(&ids[3]) },
    ]);
    let saved = board.office.save(owner, both).await;
    assert_eq!(board.column("New").await, ["A", "C", "D", "B"]);
    let back = saved["records"].as_array().unwrap().iter();
    let back = back.map(|one| json!({ "kind": "deal", "id": one["id"], "place": one["stood"] }));
    board
        .office
        .save(owner, back.collect::<Vec<_>>().into())
        .await;
    assert_eq!(board.column("New").await, ["D", "B", "A", "C"]);
}

/// An edit that finds what it wants.
fn saving_nothing(id: &str) -> Value {
    edit(
        "deal",
        id,
        json!([{ "field": "name", "saw": "A", "want": "A" }]),
    )
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_order_says_which_column_it_is_of_and_nothing_else() {
    let board = Board::open().await;
    let ids = board.add("New", &["A", "B"]).await;
    let since = board
        .office
        .save(
            board.owner(),
            edit(
                "deal",
                &ids[0],
                json!([{ "field": "name", "saw": "A", "want": "AA" }]),
            ),
        )
        .await;
    let quiet = board.changed_since(&since).await;
    assert_eq!([&quiet["changed"], &quiet["arranged"]], [&json!([]); 2]);
    let saved = board.drops(&ids[0], above(&ids[1])).await;
    assert_eq!(
        saved["revision"],
        Value::Null,
        "It is there already: {saved}"
    );
    let saved = board.drops(&ids[0], below(&ids[1])).await;
    let news = board.changed_since(&since).await;
    assert_eq!(news["revision"], saved["revision"]);
    assert_eq!(news["changed"], json!([]));
    assert_eq!(news["arranged"], json!([board.stages.id("New")]));
    // A move with a place says both.
    let there = board.add("Meeting", &["D"]).await;
    let moved = board.moved(&ids[0], "New", "Meeting", Some(below(&there[0])));
    let moved = board.office.save(board.owner(), moved).await;
    let news = board.changed_since(&saved).await;
    assert_eq!(news["arranged"], json!([board.stages.id("Meeting")]));
    assert!(
        news["changed"].to_string().contains(&ids[0]),
        "{news} {moved}"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_that_an_undo_brings_back_stands_where_it_stood() {
    let board = Board::open().await;
    let owner = board.owner();
    let ids = board.add("New", &["A", "B", "C", "D"]).await;
    let there = board.add("Meeting", &["E", "F"]).await;
    board.drops(&ids[3], below(&ids[0])).await;
    assert_eq!(board.column("New").await, ["A", "D", "B", "C"]);
    let moved = board.moved(&ids[3], "New", "Meeting", Some(below(&there[0])));
    let moved = board.office.save(owner, moved).await;
    assert_eq!(moved["records"][0]["stood"], Value::Null);
    assert_eq!(board.column("Meeting").await, ["E", "D", "F"]);
    assert_eq!(board.column("New").await, ["A", "B", "C"]);
    // Others put the column in order meanwhile, and it stays above the one that it stood above.
    board.drops(&ids[0], below(&ids[2])).await;
    undo(&board.office, &moved["mark"]).await;
    assert_eq!(board.column("New").await, ["D", "B", "C", "A"]);
    assert_eq!(board.column("Meeting").await, ["E", "F"]);

    // The same for one that comes back from the trash.
    trash(&board.office, "deal", &ids[2], true).await;
    board.drops(&ids[0], above(&ids[1])).await;
    trash(&board.office, "deal", &ids[2], false).await;
    assert_eq!(board.column("New").await, ["D", "A", "B", "C"]);

    // By hand and without a place it goes on top.
    let away = board.moved(&ids[2], "New", "Meeting", None);
    board.office.save(owner, away).await;
    assert_eq!(board.column("Meeting").await[0], "C");
    let back = board.moved(&ids[2], "Meeting", "New", None);
    board.office.save(owner, back).await;
    assert_eq!(board.column("New").await, ["C", "D", "A", "B"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_place_beside_a_card_that_is_gone_is_on_top() {
    let board = Board::open().await;
    let owner = board.owner();
    let ids = board.add("New", &["A", "B", "C", "D", "E"]).await;
    let there = board.add("Meeting", &["F"]).await;
    trash(&board.office, "deal", &ids[0], true).await;
    let gone = board.add("New", &["G"]).await.remove(0);
    trash(&board.office, "deal", &gone, true).await;
    erase(&board.office, &gone).await;
    for (at, beside) in [
        (3, below(&ids[0])),
        (2, above(&there[0])),
        (1, below(&gone)),
        (3, below(&Uuid::new_v4().to_string())),
    ] {
        board.drops(&ids[at], beside.clone()).await;
        let now = board.column("New").await;
        assert_eq!(now[0], ["A", "B", "C", "D"][at], "{beside}");
        assert_eq!(now.len(), 4);
    }
    // A move to such a place is a move all the same.
    let moved = board.moved(&ids[4], "New", "Meeting", Some(below(&ids[1])));
    board.office.save(owner, moved).await;
    assert_eq!(board.column("Meeting").await, ["E", "F"]);
    // A card that is in the trash itself gets none, and whoever drops it hears that.
    let trashed = drop(&ids[0], below(&ids[1]));
    let refused = board.office.refused(owner, trashed).await;
    assert_eq!(refused[0]["reason"], "trashed");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn won_and_lost_begin_with_what_closed_last_and_show_three_months() {
    let board = Board::open().await;
    let (office, owner) = (&board.office, board.owner());
    let reasons = Options::of(office, "lost_because").await;
    let day = async |days: i32| {
        sqlx::query_scalar!(
            r#"SELECT day((now() AT TIME ZONE w.time_zone)::date - $2::int) AS "day!"
            FROM workspaces w WHERE w.id = $1"#,
            office.business.workspace,
            days,
        )
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap()
    };
    let value = json!({ "once": "100", "currency": "EUR" });
    let mut ids = Vec::new();
    for (name, stage, days) in [
        ("Now", "Won", 0),
        ("Then", "Won", 91),
        ("Before", "Won", 92),
        ("Gone", "Lost", 0),
        ("Off", "Lost", 40),
    ] {
        let mut more = json!({ "closed": day(days).await, "value": value });
        if stage == "Lost" {
            let why = if days == 0 { "Price" } else { "Timing" };
            more["lost_because"] = reasons.id(why).clone();
        }
        ids.push(board.one(stage, name, more).await);
    }
    let all = board.ask(json!({})).await;
    assert_eq!(board.names(&all, "Won"), ["Now", "Then"]);
    let won = board.stage(&all, "Won");
    assert_eq!(
        (&won["count"], &won["sums"]["total"]),
        (&2.into(), &"200".into())
    );
    assert_eq!(won["ended"]["month"]["count"], 1);
    assert_eq!(won["ended"]["month"]["sums"]["total"], "100");
    let ever = |all: &Value, name: &str| board.stage(all, name)["ended"]["all"].clone();
    assert_eq!(
        (ever(&all, "Won"), ever(&all, "Lost")),
        (3.into(), 2.into())
    );
    assert_eq!(board.stage(&all, "New")["ended"], Value::Null);
    let because = |all: &Value, name: &str| {
        let mut reasons_now = all["lost_because"].as_array().unwrap().iter();
        let one = reasons_now.find(|one| one["reason"] == *reasons.id(name));
        one.unwrap()["count"].clone()
    };
    assert_eq!(because(&all, "Price"), 1);
    assert_eq!(because(&all, "Timing"), 1);
    assert_eq!(because(&all, "No answer"), 0);

    // A view of what is open keeps these two columns, and any other condition counts there too.
    let ended = json!([board.stages.id("Won"), board.stages.id("Lost")]);
    let without = json!([{ "field": "stage", "is": "is_not", "value": ended }]);
    let open = board.ask(json!({ "where": without })).await;
    assert_eq!(board.names(&open, "Won"), ["Now", "Then"]);
    assert_eq!(ever(&open, "Won"), 3);
    let named = json!([{ "field": "name", "is": "contains", "value": "off" }]);
    let named = board.ask(json!({ "where": named })).await;
    assert_eq!(board.stage(&named, "Won")["count"], 0);
    assert_eq!(because(&named, "Timing"), 1);
    assert_eq!(because(&named, "Price"), 0);
    assert_eq!(
        (ever(&named, "Won"), ever(&named, "Lost")),
        (0.into(), 1.into())
    );

    // They have no order by hand, so a place changes nothing there.
    let same = office.save(owner, drop(&ids[0], below(&ids[1]))).await;
    assert_eq!(same["revision"], Value::Null);
    let won = json!([{ "field": "stage", "saw": board.stages.id("New"),
        "want": board.stages.id("Won") }]);
    let new = board.add("New", &["Fresh"]).await.remove(0);
    let mut won = edit("deal", &new, won);
    won[0]["place"] = below(&ids[1]);
    office.save(owner, won).await;
    let mut now = board.column("Won").await;
    assert_eq!(now.pop().unwrap(), "Then");
}

/// What a column says is what a list of the same deals says.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_numbers_of_a_column_are_those_of_a_list() {
    let board = Board::open().await;
    let (office, owner) = (&board.office, board.owner());
    let eur = |once: &str| json!({ "value": { "once": once, "currency": "EUR" } });
    for (stage, name, more) in [
        ("New", "Pilot one", eur("100.55")),
        ("New", "Pilot two", eur("33.33")),
        ("New", "Other", json!({})),
        ("Meeting", "Pilot three", eur("7")),
        ("Proposal", "Large", eur("90000")),
    ] {
        board.one(stage, name, more).await;
    }
    let mine = json!({ "field": "owner", "is": "is", "value": owner.account });
    let large = json!({ "field": "value", "is": "more_than", "value": "50" });
    for asked in [
        json!({}),
        json!({ "search": "pilot" }),
        // The second one is in another place than the first one, and nothing has the last one.
        json!({ "search": "ber t" }),
        json!({ "search": "berg pilot three" }),
        json!({ "search": "pilot nobody" }),
        json!({ "sort": [{ "field": "days_in_stage", "descending": true }] }),
        json!({ "sort": [{ "field": "contacts", "descending": false }], "search": "pilot" }),
        json!({ "where": [large] }),
        json!({ "where": [mine, large], "search": "pilot" }),
        json!({ "where": [{ "field": "value", "is": "empty" }] }),
        json!({ "where": [mine], "any": [large, { "field": "name", "is": "contains", "value": "OTHER" }] }),
    ] {
        let all = board.ask(asked.clone()).await;
        for name in ["New", "Meeting", "Proposal", "Negotiation"] {
            let mut list = asked.clone();
            list["kind"] = "deal".into();
            list["worth"] = true.into();
            let of = json!({ "field": "stage", "is": "is", "value": board.stages.id(name) });
            let mut conditions = asked["where"].as_array().cloned().unwrap_or_default();
            conditions.push(of);
            list["where"] = conditions.into();
            let list = office.ok(owner, "records/list", list).await;
            let stage = board.stage(&all, name);
            assert_eq!(
                [&stage["count"], &stage["sums"]],
                [&list["count"], &list["sums"]],
                "{name} {asked}"
            );
            if asked["sort"].is_array() {
                let records = list["records"].as_array().unwrap().iter();
                let ids: Vec<_> = records.map(|one| one["id"].clone()).collect();
                assert_eq!(stage["ids"], json!(ids), "{name} {asked}");
            }
        }
    }
}

/// The rest of a column goes on where its first cards ended, whatever others do meanwhile.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_column_goes_on_where_it_was_while_others_put_cards_there() {
    let names: Vec<_> = (0..40).map(|at| format!("Deal {at:02}")).collect();
    for by_hand in [false, true] {
        let board = Board::open().await;
        let owner = board.owner();
        let all = names
            .iter()
            .map(|name| deal(json!({ "name": name, "company": board.company })));
        let saved = board.office.save(owner, all.collect::<Vec<_>>().into());
        let ids = saved.await["records"].as_array().unwrap().clone();
        let ids: Vec<_> = ids
            .iter()
            .map(|one| one["id"].as_str().unwrap().to_owned())
            .collect();
        if by_hand {
            board.drops(&ids[1], above(&ids[0])).await;
            board.drops(&ids[1], below(&ids[0])).await;
        }
        let whole = board.rest("New", None).await;
        assert_eq!(whole["ids"], json!(ids));
        assert_eq!(whole["next"], Value::Null);
        let first = 20;
        let what: [(&str, usize, Value); 5] = [
            ("one from below goes up", 39, above(&ids[0])),
            ("one from above goes down", 3, below(&ids[39])),
            (
                "the last one that is known goes down",
                first - 1,
                below(&ids[39]),
            ),
            (
                "the last one that is known goes up",
                first - 1,
                above(&ids[0]),
            ),
            ("the first one that is not goes up", first, above(&ids[2])),
        ];
        for (says, card, to) in what {
            let shown = board.ask(json!({})).await;
            let shown = board.stage(&shown, "New");
            let known = shown["ids"].as_array().unwrap().clone();
            assert_eq!(known.len(), first);
            let before = board.rest("New", None).await["ids"].clone();
            let place = before.as_array().unwrap().iter();
            let place: Vec<_> = place.map(|id| id.as_str().unwrap().to_owned()).collect();
            let name = |id: &str| ids.iter().position(|one| one == id).unwrap();
            let moved = &place[card];
            let to = if to.get("above").is_some() {
                above(&place[name(to["above"].as_str().unwrap())])
            } else {
                below(&place[39])
            };
            board.drops(moved, to).await;
            let rest = board.rest("New", Some(&shown["next"])).await;
            let rest = rest["ids"].as_array().unwrap().clone();
            let missing: Vec<_> = place
                .iter()
                .filter(|id| !known.contains(&json!(id)) && !rest.contains(&json!(id)))
                .collect();
            // One that went up under the eyes of whoever reads is where they have been.
            assert!(
                missing.iter().all(|id| *id == moved),
                "{says}: {missing:?} is left out"
            );
            let twice: Vec<_> = rest.iter().filter(|id| known.contains(id)).collect();
            assert!(
                twice.iter().all(|id| **id == json!(moved)),
                "{says}: {twice:?} comes twice"
            );
        }
        let (status, _) = board
            .office
            .post(
                owner,
                "crm/pipeline/stage",
                json!({ "stage": board.stages.id("New"), "cursor": "x" }),
            )
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

/// An order would otherwise keep every deal that ever was in its stage.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_order_forgets_whoever_left_long_ago() {
    let board = Board::open().await;
    let owner = board.owner();
    let ids = board.add("New", &["A", "B", "C", "D"]).await;
    board.drops(&ids[3], above(&ids[0])).await;
    for id in &ids[..2] {
        let away = board.moved(id, "New", "Meeting", None);
        board.office.save(owner, away).await;
    }
    let long_ago: Uuid = ids[0].parse().unwrap();
    sqlx::query!(
        "UPDATE deal_stays SET entered_at = entered_at - interval '31 days' WHERE deal_id = $1",
        long_ago,
    )
    .execute(board.office.db.pool().unwrap())
    .await
    .unwrap();
    board.drops(&ids[3], below(&ids[2])).await;
    assert_eq!(board.column("New").await, ["C", "D"]);
    assert_eq!(board.kept("New").await, [&*ids[1], &ids[2], &ids[3]]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_card_leads_to_its_own_contact_and_first_live_task() {
    let board = Board::open().await;
    let office = &board.office;
    let owner = board.owner();
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let other = Business::start(&office.db).await;
    let mut expected = Vec::new();
    for name in ["Ada", "Finn"] {
        let contact = office.add(owner, json!({"first_name": name})).await;
        let elsewhere = json!([{"id": contact, "kind":"contact","add":{"first_name":"Elsewhere"}}]);
        office.save(&other.owner, elsewhere).await;
        let id = board
            .one("New", name, json!({"contacts":[{"id":contact}]}))
            .await;
        let task = |title: &str| {
            json!({"kind":"task", "add":{
                "title":title,"about":[{"kind":"deal","id":id}]
            }})
        };
        let tasks = office.save(owner, json!([task("Gone"), task(name)])).await;
        let gone = &tasks["records"][0]["id"];
        trash(office, "task", gone.as_str().unwrap(), true).await;
        let live = tasks["records"][1]["id"].clone();
        expected.push((id, contact, live, name));
    }
    let removed = board.one("New", "Removed", json!({})).await;
    trash(office, "deal", &removed, true).await;
    for who in [owner, &viewer] {
        let all = office.ok(who, "crm/pipeline", json!({})).await;
        let cards = all["records"].as_array().unwrap();
        let linked = all["linked"].as_array().unwrap();
        assert_eq!(cards.len(), 2);
        // Two contacts, two tasks and the one company they share.
        assert_eq!(linked.len(), 5);
        assert!(linked.iter().all(|r| r["trashed_at"].is_null()));
        for (id, contact, live, name) in &expected {
            let card = cards.iter().find(|r| r["id"] == *id).unwrap();
            assert_eq!(card["contacts"][0]["id"], *contact);
            assert_eq!(card["next_step"]["id"], *live);
            let person = linked.iter().find(|r| r["id"] == *contact).unwrap();
            assert_eq!(person["kind"], "contact");
            assert_eq!(person["first_name"], *name);
            let task = linked.iter().find(|r| r["id"] == *live).unwrap();
            assert_eq!(task["kind"], "task");
            assert_eq!(task["title"], *name);
            assert_eq!(task["about"][0]["id"], *id);
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_only_reads_sees_the_board_and_puts_nothing_in_order() {
    let board = Board::open().await;
    let ids = board.add("New", &["A", "B"]).await;
    let viewer = &joins(&board.office.db, &board.office.business, "viewer").await;
    let all = board.office.ok(viewer, "crm/pipeline", json!({})).await;
    assert_eq!(board.names(&all, "New"), ["A", "B"]);
    let asked = saving(drop(&ids[0], below(&ids[1])));
    let (status, _) = board.office.post(viewer, "records/save", asked).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(board.column("New").await, ["A", "B"]);
    // Somebody of another workspace sees nothing of this one.
    let other = Business::start(&board.office.db).await;
    let mut stranger = other.owner;
    stranger.context.workspace_id = board.office.business.workspace.to_string();
    for (path, more) in [
        ("crm/pipeline", json!({})),
        (
            "crm/pipeline/stage",
            json!({ "stage": board.stages.id("New") }),
        ),
    ] {
        let (status, _) = board.office.post(&stranger, path, more).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
    }
    // Only a deal stands on a board.
    let company =
        json!([{ "kind": "company", "id": board.company["id"], "place": below(&ids[0]) }]);
    let asked = saving(company);
    let (status, _) = board
        .office
        .post(board.owner(), "records/save", asked)
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// Somebody else holds the order of the column, so both drops wait there at the same moment.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "another server holds the order until both wait"
)]
async fn two_drops_into_one_column_at_once_both_count() {
    let board = Board::open().await;
    let Business { owner, admin, .. } = &board.office.business;
    let ids = board.add("New", &["A", "B", "C", "D"]).await;
    board.drops(&ids[1], above(&ids[0])).await;
    board.drops(&ids[1], below(&ids[0])).await;
    for (one, other, expected) in [
        (
            drop(&ids[2], above(&ids[0])),
            drop(&ids[3], below(&ids[0])),
            ["C", "A", "D", "B"],
        ),
        // A drop beside a move out of the column.
        (
            drop(&ids[2], below(&ids[1])),
            board.moved(&ids[3], "New", "Meeting", None),
            ["A", "B", "C", ""],
        ),
    ] {
        let mut held = board.office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT stage FROM deal_orders WHERE workspace_id = $1 FOR UPDATE",
            board.office.business.workspace,
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let waits = if expected[3].is_empty() { 1 } else { 2 };
        tokio::join!(
            board.office.save(owner, one),
            board.office.save(admin, other),
            async {
                until_waiting(&mut held, waits).await;
                held.commit().await.unwrap();
            }
        );
        let now = board.column("New").await;
        let expected = expected.iter().filter(|name| !name.is_empty());
        assert_eq!(now, expected.copied().collect::<Vec<_>>());
    }
}

/// Of two people who move one card at the same moment one wins, and the other hears who it was.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn of_two_moves_with_a_place_one_wins() {
    let board = Board::open().await;
    let Business { owner, admin, .. } = &board.office.business;
    let there = board.add("Meeting", &["A", "B"]).await;
    let far = board.add("Proposal", &["C", "D"]).await;
    for round in 0..8 {
        let id = board.add("New", &["Pilot"]).await.remove(0);
        let to =
            |stage: &str, beside: &str| saving(board.moved(&id, "New", stage, Some(below(beside))));
        let (one, other) = tokio::join!(
            board
                .office
                .post(owner, "records/save", to("Meeting", &there[0])),
            board
                .office
                .post(admin, "records/save", to("Proposal", &far[0])),
        );
        let first_won = one.0 == StatusCode::OK;
        let (won, lost) = if first_won {
            (one, other)
        } else {
            (other, one)
        };
        assert_eq!(
            (won.0, lost.0),
            (StatusCode::OK, StatusCode::CONFLICT),
            "{round}"
        );
        let problem = &lost.1["problems"][0];
        assert_eq!(problem["reason"], "changed");
        assert!(problem["changed"]["person"]["name"].is_string());
        let (stage, empty) = if first_won {
            ("Meeting", "Proposal")
        } else {
            ("Proposal", "Meeting")
        };
        assert_eq!(board.column(stage).await[1], "Pilot");
        assert!(!board.column(empty).await.contains(&"Pilot".to_owned()));
        // Whoever drops it in the column that it left says what they saw, and hears it too.
        let mut late = board.moved(&id, "New", "New", None);
        late[0]["place"] = below(&there[0]);
        let refused = board.office.refused(owner, late).await;
        assert_eq!(refused[0]["reason"], "changed");
        trash(&board.office, "deal", &id, true).await;
    }
}

/// A drop holds the order while somebody erases a deal of the same column.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "another server holds the order until both wait"
)]
async fn a_drop_beside_erasing_brings_nobody_back() {
    let board = Board::open().await;
    let owner = board.owner();
    let ids = board.add("New", &["A", "B", "C"]).await;
    let gone = board.add("New", &["D", "E"]).await;
    board.drops(&ids[2], above(&ids[0])).await;
    for id in &gone {
        trash(&board.office, "deal", id, true).await;
    }
    for (round, id) in gone.iter().enumerate() {
        let mut held = board.office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT stage FROM deal_orders WHERE workspace_id = $1 FOR UPDATE",
            board.office.business.workspace,
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let place = if round == 0 {
            below(&ids[1])
        } else {
            above(&ids[0])
        };
        tokio::join!(
            erase(&board.office, id),
            board.office.save(owner, drop(&ids[2], place)),
            async {
                until_waiting(&mut held, 2).await;
                held.commit().await.unwrap();
            }
        );
        assert!(!board.kept("New").await.contains(id), "{round}");
        assert_eq!(board.column("New").await.len(), 3);
    }
}

/// Whoever needs the orders of two columns takes the one with the lower ID first. Otherwise two of
/// them could each have one, and wait for each other.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "another server holds one order until somebody waits for it"
)]
async fn two_orders_are_always_held_one_after_the_other() {
    let board = Board::open().await;
    let owner = board.owner();
    let ids = board.add("New", &["A", "B", "C"]).await;
    let there = board.add("Meeting", &["D", "E"]).await;
    board.drops(&ids[2], above(&ids[0])).await;
    // It stays in the order that it left, so erasing it needs both.
    let moved = board.moved(&ids[2], "New", "Meeting", Some(below(&there[0])));
    board.office.save(owner, moved).await;
    trash(&board.office, "deal", &ids[2], true).await;
    let kept = [board.kept("New").await, board.kept("Meeting").await];
    assert!(kept.iter().all(|kept| kept.contains(&ids[2])), "{kept:?}");
    let pool = board.office.db.pool().unwrap();
    let stages = sqlx::query_scalar!(
        "SELECT stage FROM deal_orders WHERE workspace_id = $1 ORDER BY stage",
        board.office.business.workspace,
    );
    let stages = stages.fetch_all(pool).await.unwrap();
    assert_eq!(stages.len(), 2);
    for erases in [false, true] {
        let mut held = pool.begin().await.unwrap();
        let lock = |stage: Uuid| {
            sqlx::query!(
                "SELECT stage FROM deal_orders WHERE stage = $1 FOR UPDATE NOWAIT",
                stage,
            )
        };
        lock(stages[0]).fetch_one(&mut *held).await.unwrap();
        let both = json!([
            { "kind": "deal", "id": ids[0], "place": below(&ids[1]) },
            { "kind": "deal", "id": there[0], "place": below(&there[1]) },
        ]);
        let changes = async {
            if erases {
                erase(&board.office, &ids[2]).await;
            } else {
                board.office.save(owner, both).await;
            }
        };
        tokio::join!(changes, async {
            until_waiting(&mut held, 1).await;
            let second = lock(stages[1]).fetch_one(&mut *held).await;
            assert!(second.is_ok(), "It is held already, erasing: {erases}");
            held.commit().await.unwrap();
        });
    }
    assert_eq!(board.column("New").await, ["B", "A"]);
    assert_eq!(board.column("Meeting").await, ["E", "D"]);
}
