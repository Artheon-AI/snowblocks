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

    /// Everything that happened to this deal was so many days sooner.
    async fn ages(&self, id: &str, days: i32) {
        sqlx::query!(
            "WITH stays AS (UPDATE deal_stays SET entered_at = entered_at - make_interval(days => $2)
                WHERE deal_id = $1)
            UPDATE record_changes c SET at = c.at - make_interval(days => $2) FROM changed_records r
            WHERE r.workspace_id = c.workspace_id AND r.revision = c.revision AND r.record_id = $1",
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
        let last = &sales.office.history(&sales.office.business.owner, id).await[0]["id"];
        undo(&sales.office, last).await;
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
