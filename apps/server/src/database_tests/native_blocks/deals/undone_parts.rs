//! What a deal says after somebody took back a part of what an agent did, or an ending that has another
//! one behind it.
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::super::undo::{agent, at_a_terminal};
use super::endings::Sales;
use super::{company, edit, stays, undo};

impl Sales {
    /// An agent does this, and the answer names its run.
    async fn works(&self, records: Value) -> Value {
        let owner = &self.office.business.owner;
        at_a_terminal(&self.office, owner).await;
        let saved = agent(&self.office, owner, records).await;
        let mark = json!({ "id": saved["mark"] });
        let told = self.office.ok(owner, "records/history", mark).await;
        told["entries"][0]["run"].clone()
    }

    /// Take back what this run made of the deal, or of one field of it.
    async fn takes_back(&self, run: &Value, id: &str, field: Option<&str>) -> Value {
        let owner = &self.office.business.owner;
        let asked = json!({ "operation_id": Uuid::new_v4(), "id": run, "record": id,
            "field": field });
        self.office.ok(owner, "records/undo", asked).await
    }

    /// Everything that happened here was so many days sooner.
    async fn ages(&self, id: &str, days: i32) {
        self.office.wait(days * 24 * 60).await;
        sqlx::query!(
            "UPDATE deal_stays SET entered_at = entered_at - make_interval(days => $2)
                WHERE deal_id = $1",
            id.parse::<Uuid>().unwrap(),
            days,
        )
        .execute(self.office.db.pool().unwrap())
        .await
        .unwrap();
    }
}

/// An agent opens a lost deal again, somebody takes that back, and then thinks better of it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reopening_that_comes_back_has_the_loss_before_it() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Price").await;
    let (lost, meeting) = (sales.stages.id("Lost"), sales.stages.id("Meeting"));
    let opens = json!([{ "field": "stage", "saw": lost, "want": meeting }]);
    let run = sales.works(edit("deal", id, opens)).await;
    sales.ages(id, 3).await;
    let before = sales.read(id).await;
    let price = (sales.day(0).await.into(), json!("Price"));
    assert_eq!(sales.lost_before(id).await, price);

    for field in [Some("stage"), None] {
        let part = sales.takes_back(&run, id, field).await;
        assert_eq!(sales.stage(id).await, "Lost");
        assert_eq!(sales.lost_before(id).await, (Value::Null, Value::Null));
        let undone = undo(&sales.office, &part["change"]).await;
        assert_eq!(sales.lost_before(id).await, price);
        let now = sales.read(id).await;
        assert_eq!(now["days_in_stage"], before["days_in_stage"]);
        // Once more in both directions.
        undo(&sales.office, &undone["undo"]).await;
        assert_eq!(sales.stage(id).await, "Lost");
        assert_eq!(sales.endings(id).await, []);
        let newest = &sales.office.history(&sales.office.business.owner, id).await[0]["id"];
        undo(&sales.office, newest).await;
        assert_eq!(sales.lost_before(id).await, price);
        assert_eq!(sales.endings(id).await.len(), 1);
    }
    let stays = stays(&sales.office, &sales.stages, id).await;
    let counting = stays.iter().filter(|(_, counts)| *counts);
    let counting: Vec<_> = counting.map(|(stage, _)| stage.as_str()).collect();
    assert_eq!(counting, ["Proposal", "Lost", "Meeting"]);
}

/// The day of the win was corrected. That is nothing about the loss before it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_loss_that_comes_back_has_its_own_day() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Price").await;
    let (then, corrected) = (sales.day(-40).await, sales.day(-4).await);
    sales.sets("deal", id, json!({ "closed": then })).await;
    let win = sales.wins(id).await;
    sales.sets("deal", id, json!({ "closed": corrected })).await;
    let undone = undo(&sales.office, &win["mark"]).await;
    assert_eq!(undone["stayed"], json!([]));
    let now = sales.read(id).await;
    assert_eq!(sales.stage(id).await, "Lost");
    assert_eq!(now["closed"], then);
    assert_eq!(&now["lost_because"], sales.reasons.id("Price"));
    // The other way round it is the win that comes back, with the day that somebody corrected.
    undo(&sales.office, &undone["undo"]).await;
    assert_eq!(sales.read(id).await["closed"], corrected);
}

/// In one run an agent opens a lost deal, loses it for another reason and opens it once more. Each
/// of the two losses is one, and the later one is the last.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_run_that_comes_back_has_all_its_losses() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Price").await;
    let (lost, meeting) = (sales.stages.id("Lost"), sales.stages.id("Meeting"));
    let opens = json!([{ "field": "stage", "saw": lost, "want": meeting }]);
    let run = sales.works(edit("deal", id, opens.clone())).await;
    let loses = json!([{ "field": "stage", "saw": meeting, "want": lost },
        { "field": "lost_because", "want": sales.reasons.id("Timing") }]);
    assert_eq!(sales.works(edit("deal", id, loses)).await, run);
    assert_eq!(sales.works(edit("deal", id, opens)).await, run);
    let timing = (sales.day(0).await.into(), json!("Timing"));
    let endings = sales.endings(id).await;
    assert_eq!(endings.len(), 2);

    for _ in 0..2 {
        let part = sales.takes_back(&run, id, None).await;
        assert_eq!(
            &sales.read(id).await["lost_because"],
            sales.reasons.id("Price")
        );
        assert_eq!(sales.endings(id).await, []);
        undo(&sales.office, &part["change"]).await;
        assert_eq!(sales.lost_before(id).await, timing);
        let mut now = sales.endings(id).await;
        now.reverse();
        assert_eq!(now, endings);
    }
}

/// In one run an agent loses an open deal, opens it again and wins it. The loss counts as long as the
/// run does, whatever the deal is before and after.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_loss_within_a_run_goes_and_comes_with_it() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let [proposal, lost, meeting, won] =
        ["Proposal", "Lost", "Meeting", "Won"].map(|name| sales.stages.id(name));
    let loses = json!([{ "field": "stage", "saw": proposal, "want": lost },
        { "field": "lost_because", "want": sales.reasons.id("Price") }]);
    let run = sales.works(edit("deal", id, loses)).await;
    let opens = json!([{ "field": "stage", "saw": lost, "want": meeting }]);
    assert_eq!(sales.works(edit("deal", id, opens)).await, run);
    let price = (sales.day(0).await.into(), json!("Price"));
    // Open at the end of the run, and then won in it as well.
    for wins in [false, true] {
        if wins {
            let wins = json!([{ "field": "stage", "saw": meeting, "want": won }]);
            assert_eq!(sales.works(edit("deal", id, wins)).await, run);
        }
        for _ in 0..2 {
            assert_eq!(sales.lost_before(id).await, price);
            let part = sales.takes_back(&run, id, None).await;
            assert_eq!(sales.stage(id).await, "Proposal");
            assert_eq!(sales.endings(id).await, []);
            undo(&sales.office, &part["change"]).await;
            assert_eq!(sales.endings(id).await.len(), 1);
        }
    }
}

/// Whoever finds only the reason of an agent wrong gives another one, or takes the whole loss back.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_lost_deal_keeps_its_reason_when_only_that_goes_back() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let [price, timing] = ["Price", "Timing"].map(|name| sales.reasons.id(name));
    let loses = json!([{ "field": "stage", "saw": sales.stages.id("Proposal"),
            "want": sales.stages.id("Lost") }, { "field": "lost_because", "want": price }]);
    let run = sales.works(edit("deal", id, loses)).await;
    let part = sales.takes_back(&run, id, Some("lost_because")).await;
    assert_eq!(part["stayed"][0]["because"], "invalid", "{part}");
    assert_eq!(&sales.read(id).await["lost_because"], price);
    sales.takes_back(&run, id, Some("stage")).await;
    assert_eq!(sales.stage(id).await, "Proposal");
    assert_eq!(sales.read(id).await["lost_because"], Value::Null);

    // One that was there before comes back alone. What the agent does next is a run of its own.
    let owner = &sales.office.business.owner;
    sales
        .office
        .post(owner, "records/run/keep", json!({ "run": run }))
        .await;
    sales.loses(id, "Price").await;
    let corrects = json!([{ "field": "lost_because", "saw": price, "want": timing }]);
    let run = sales.works(edit("deal", id, corrects)).await;
    sales.takes_back(&run, id, Some("lost_because")).await;
    assert_eq!(&sales.read(id).await["lost_because"], price);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_part_of_an_agent_run_takes_back_only_the_task_of_the_chosen_loss() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let a = sales.sells(&berg, "Proposal").await;
    let b = sales.sells(&berg, "Proposal").await;
    let loses = |id: &str| {
        json!({"kind":"deal","id":id,"edit":[
        {"field":"stage","saw":sales.stages.id("Proposal"),"want":sales.stages.id("Lost")},
        {"field":"lost_because","want":sales.reasons.id("Timing")},
        {"field":"try_again_on","want":"2030-03-03"}]})
    };
    let run = sales.works(json!([loses(&a), loses(&b)])).await;
    let count = async || {
        office
            .ok(
                &office.business.owner,
                "records/list",
                json!({"kind":"task"}),
            )
            .await["count"]
            .clone()
    };
    assert_eq!(count().await, 2);
    for field in [Some("stage"), None] {
        let back = sales.takes_back(&run, &a, field).await;
        assert_eq!(sales.stage(&a).await, "Proposal");
        assert_eq!(sales.stage(&b).await, "Lost");
        assert_eq!(count().await, 1);
        undo(office, &back["change"]).await;
        assert_eq!(count().await, 2);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn taking_back_a_name_keeps_the_other_defaults_from_the_same_change() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Timing").await;
    let made = sales
        .sets("deal", id, json!({"try_again_on":"2030-03-03"}))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    let admin = office.business.admin.account;
    let fields = json!({"name":"Hill","owner":admin,"try_again_on":"2030-03-04"});
    let run = sales
        .works(edit("deal", id, sales.edits(id, &fields).await))
        .await;
    let back = sales.takes_back(&run, id, Some("name")).await;
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Try Berg again");
    assert_eq!(now["owner"], json!(admin));
    assert_eq!(now["due"], "2030-03-04");
    undo(office, &back["change"]).await;
    assert_eq!(sales.read(task).await["name"], "Try Hill again");
    sales.takes_back(&run, id, Some("name")).await;
    let owner = office.business.owner.account;
    sales
        .sets("deal", id, json!({"name":"Lake","owner":owner}))
        .await;
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Try Lake again");
    assert_eq!(now["owner"], json!(owner));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_title_in_the_same_save_does_not_keep_a_reminder_open() {
    for reopen in [false, true] {
        let sales = Sales::open().await;
        let office = &sales.office;
        let berg = company(office, "Berg").await;
        let id = sales.sells(&berg, "Proposal").await;
        sales.loses(&id, "Timing").await;
        let made = sales
            .sets("deal", &id, json!({"try_again_on":"2130-03-03"}))
            .await;
        let task = made["also"][0]["id"].as_str().unwrap();
        let change = if reopen {
            json!({"stage":sales.stages.id("Meeting")})
        } else {
            json!({"try_again_on":null})
        };
        let run = sales.works(json!([
            {"kind":"task","id":task,"edit":[{"field":"title","saw":"Try Berg again","want":"Call"}]},
            {"kind":"deal","id":id,"edit":sales.edits(&id, &change).await}
        ])).await;
        let ended = if reopen { "finished_at" } else { "trashed_at" };
        let now = sales.read(task).await;
        assert!(now[ended].is_string(), "{now}");
        assert_eq!(now["title"], "Call");
        assert_eq!(now["version"], 2);
        let history = office.history(&office.business.owner, task).await;
        assert_eq!(history.len(), 2);
        assert_eq!(
            history[0]["what"],
            if reopen { "edited" } else { "deleted" }
        );
        let fields = history[0]["fields"].as_array().unwrap();
        assert!(
            fields.contains(&json!({"field":"title","before":"Try Berg again","after":"Call"}))
        );
        if reopen {
            assert!(
                fields
                    .iter()
                    .any(|e| e["field"] == "finished_at" && e["after"] == now[ended])
            );
            assert_eq!(now["finished_by"], json!(office.business.owner.account));
        }
        let direct = sales.takes_back(&run, task, None).await;
        let was = sales.read(task).await;
        assert!(was[ended].is_null());
        assert_eq!(was["title"], "Try Berg again");
        undo(office, &direct["change"]).await;
        let part = sales.takes_back(&run, &id, None).await;
        let back = sales.read(task).await;
        assert!(back[ended].is_null());
        assert_eq!(back["title"], "Call");
        undo(office, &part["change"]).await;
        assert!(sales.read(task).await[ended].is_string());
        undo(office, &run).await;
        let was = sales.read(task).await;
        assert!(was[ended].is_null());
        assert_eq!(was["title"], "Try Berg again");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn taking_back_the_deal_leaves_only_the_agents_own_reminder_edits() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    sales.loses(&id, "Timing").await;
    let made = sales
        .sets("deal", &id, json!({"try_again_on":"2130-03-03"}))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    let owner = office.business.owner.account;
    let admin = office.business.admin.account;
    let change = json!({"try_again_on":"2130-04-04","name":"Hill","owner":admin});
    let run = sales.works(json!([
        {"kind":"deal","id":id,"edit":sales.edits(&id, &change).await},
        {"kind":"task","id":task,"edit":[{"field":"title","saw":"Try Berg again","want":"Call"}]}
    ])).await;
    let part = sales.takes_back(&run, &id, None).await;
    let back = sales.read(task).await;
    assert_eq!(back["due"], "2130-03-03");
    assert_eq!(back["owner"], json!(owner));
    assert_eq!(back["title"], "Call");
    undo(office, &part["change"]).await;
    let again = sales.read(task).await;
    assert_eq!(again["due"], "2130-04-04");
    assert_eq!(again["owner"], json!(admin));
    let part = sales.takes_back(&run, task, None).await;
    assert_eq!(sales.read(task).await["title"], "Try Berg again");
    assert_eq!(sales.read(&id).await["try_again_on"], "2130-04-04");
    undo(office, &part["change"]).await;
    undo(office, &run).await;
    let was = sales.read(task).await;
    assert_eq!(was["title"], "Try Berg again");
    assert_eq!(was["due"], "2130-03-03");
    assert_eq!(was["owner"], json!(owner));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undo_of_the_deal_stops_at_the_last_day_chosen_for_the_task_in_the_run() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    sales.loses(&id, "Timing").await;
    let made = sales
        .sets("deal", &id, json!({"try_again_on":"2130-03-03"}))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    let choose = async |kind: &str, record: &str, fields: Value| {
        sales
            .works(edit(kind, record, sales.edits(record, &fields).await))
            .await
    };
    let run = choose("deal", &id, json!({"try_again_on":"2130-04-04"})).await;
    assert_eq!(choose("task", task, json!({"due":"2130-05-05"})).await, run);
    assert_eq!(
        choose("deal", &id, json!({"try_again_on":"2130-06-06"})).await,
        run
    );
    assert_eq!(sales.read(task).await["due"], "2130-06-06");
    sales.takes_back(&run, &id, None).await;
    assert_eq!(sales.read(task).await["due"], "2130-05-05");
}
