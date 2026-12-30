//! What an undo of a win takes back once something else changed. Each of the first ten is named like
//! its row in the table of `docs/adr/0023-stages-stays-and-endings.md`.
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::super::connect;
use super::super::super::records::{Office, saving};
use super::endings::Sales;
use super::{company, edit, erase, stays, trash, undo};
use crate::platform::Database;

/// A deal in Meeting at a prospect, paused and with a value, and the win that changed all of that.
struct Won {
    sales: Sales,
    berg: String,
    id: String,
    before: Value,
    /// The mark of the change.
    win: Value,
}

impl Won {
    async fn open() -> Self {
        Self::at(connect().await).await
    }

    async fn at(db: Database) -> Self {
        let sales = Sales::at(Office::at(db).await).await;
        let berg = company(&sales.office, "Berg").await;
        // The one beside it shows whether the place comes back.
        let (id, _) = tokio::join!(sales.sells(&berg, "Meeting"), sales.sells(&berg, "Meeting"));
        let (pause, expected) = tokio::join!(sales.day(6), sales.day(20));
        let value = json!({ "once": "100", "currency": "EUR" });
        let all = json!({ "paused_until": pause, "expected_close": expected, "value": value });
        sales.sets("deal", &id, all).await;
        let before = sales.read(&id).await;
        let win = sales.wins(&id).await["mark"].clone();
        assert_eq!(sales.status(&berg).await, "Customer");
        Self {
            sales,
            berg,
            id,
            before,
            win,
        }
    }

    async fn undone(&self) -> Value {
        undo(&self.sales.office, &self.win).await
    }

    /// The deal is as it was before, but for these fields. Its place among the others too.
    async fn is_back_but_for(&self, but: &[&str]) {
        let (mut now, mut before) = (self.sales.read(&self.id).await, self.before.clone());
        for field in [but, &["version"]].concat() {
            now.as_object_mut().unwrap().remove(field);
            before.as_object_mut().unwrap().remove(field);
        }
        assert_eq!(now, before);
        let stays = stays(&self.sales.office, &self.sales.stages, &self.id).await;
        let counting: Vec<_> = stays.iter().filter(|(_, counts)| *counts).collect();
        assert_eq!(counting, [&("Meeting".to_owned(), true)]);
        let rate = self.rate().await;
        assert_eq!(rate, None);
    }

    async fn rate(&self) -> Option<String> {
        let rate = sqlx::query_scalar!(
            "SELECT trim_scale(rate)::text FROM deals WHERE id = $1",
            self.id.parse::<Uuid>().unwrap(),
        );
        rate.fetch_one(self.sales.office.db.pool().unwrap())
            .await
            .unwrap()
    }
}

/// What the answer of an undo says stayed: the record, the field and why.
fn stayed(undone: &Value) -> Vec<[&str; 3]> {
    let all = undone["stayed"].as_array().unwrap().iter();
    all.map(|one| ["id", "field", "because"].map(|part| one[part].as_str().unwrap_or_default()))
        .collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_changed_since() {
    let won = Won::open().await;
    assert_eq!(won.rate().await.as_deref(), Some("1"));
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    won.is_back_but_for(&[]).await;
    assert_eq!(won.sales.status(&won.berg).await, "Prospect");
    // And all of it again.
    let again = undo(&won.sales.office, &undone["undo"]).await;
    assert_eq!(stayed(&again), [[""; 3]; 0]);
    assert_eq!(won.sales.status(&won.berg).await, "Customer");
    let now = won.sales.read(&won.id).await;
    assert_eq!(now["closed"], won.sales.day(0).await);
    assert_eq!(won.rate().await.as_deref(), Some("1"));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_rate_since() {
    let won = Won::open().await;
    let sales = &won.sales;
    let owner = &sales.office.business.owner;
    let rate = async |from: &str, to: &str| {
        let wish = json!({ "currency": { "currency": "ISK", "from": from, "to": to } });
        let (status, answer) = sales.office.post(owner, "crm/settings/change", wish).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{answer}");
    };
    let worth = async || {
        let asked = json!({ "kind": "deal", "worth": true });
        sales.office.ok(owner, "records/list", asked).await["worth"][&won.id].clone()
    };
    undo(&sales.office, &won.win).await;
    rate("none", "0.007").await;
    let value = json!({ "once": "10000", "currency": "ISK" });
    sales.sets("deal", &won.id, json!({ "value": value })).await;
    let win = sales.wins(&won.id).await;
    assert_eq!(won.rate().await.as_deref(), Some("0.007"));
    rate("0.007", "0.008").await;
    assert_eq!(worth().await, "70");
    let undone = undo(&sales.office, &win["mark"]).await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    won.is_back_but_for(&["value"]).await;
    // The deal follows the rate of today again.
    assert_eq!(worth().await, "80");
    // Whoever takes that back has what it was worth when it closed.
    undo(&sales.office, &undone["undo"]).await;
    assert_eq!(worth().await, "70");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_value_since() {
    let won = Won::open().await;
    let value = json!({ "once": "250", "currency": "EUR" });
    let more = json!({ "value": value });
    won.sales.sets("deal", &won.id, more).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    won.is_back_but_for(&["value"]).await;
    assert_eq!(won.sales.read(&won.id).await["value"]["once"], "250");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn closed_was_corrected_since() {
    let won = Won::open().await;
    let day = won.sales.day(-4).await;
    let closed = json!({ "closed": day });
    won.sales.sets("deal", &won.id, closed).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    won.is_back_but_for(&[]).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn somebody_gave_the_company_another_status_since() {
    let won = Won::open().await;
    let partner = json!({ "status": won.sales.statuses.id("Partner") });
    won.sales.sets("company", &won.berg, partner).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[won.berg.as_str(), "status", "changed"]]);
    won.is_back_but_for(&[]).await;
    assert_eq!(won.sales.status(&won.berg).await, "Partner");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_deal_of_the_company_was_won_since() {
    let won = Won::open().await;
    let sales = &won.sales;
    let other = sales.sells(&won.berg, "Won").await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[won.berg.as_str(), "status", "holds"]]);
    won.is_back_but_for(&[]).await;
    assert_eq!(sales.status(&won.berg).await, "Customer");
    // In the trash it is no reason any more.
    let id = sales.sells(&won.berg, "New").await;
    let lind = company(&sales.office, "Lind").await;
    let first = sales.sells(&lind, "New").await;
    let win = sales.wins(&first).await;
    let second = sales.sells(&lind, "Won").await;
    trash(&sales.office, "deal", &second, true).await;
    let undone = undo(&sales.office, &win["mark"]).await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    assert_eq!(sales.status(&lind).await, "Prospect");
    // One that was won before is no reason either. The company was something else then all the same.
    let earlier = sales.sells(&lind, "Won").await;
    let partner = json!({ "status": sales.statuses.id("Partner") });
    sales.sets("company", &lind, partner).await;
    let last = sales.sells(&lind, "New").await;
    let win = sales.wins(&last).await;
    undo(&sales.office, &win["mark"]).await;
    assert_eq!(sales.status(&lind).await, "Partner");
    assert_eq!(sales.stage(&earlier).await, "Won");
    // Nor is one of somebody else.
    assert_eq!(sales.stage(&id).await, "New");
    assert_eq!(sales.stage(&other).await, "Won");
}

/// A deal that was added as won stays once somebody worked on it, and so does what it brought.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_that_was_added_as_won_stays_with_its_customer() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let berg = company(office, "Berg").await;
    for is_changed in [false, true] {
        let won = json!({ "company": { "id": berg }, "stage": sales.stages.id("Won") });
        let added = json!([{ "kind": "deal", "add": won }]);
        let added = office.save(owner, added).await;
        let id = added["records"][0]["id"].as_str().unwrap();
        assert_eq!(sales.status(&berg).await, "Customer");
        if is_changed {
            sales.sets("deal", id, json!({ "name": "Pilot" })).await;
        }
        let undone = undo(office, &added["mark"]).await;
        let (expected, status): (&[_], _) = if is_changed {
            let deal = [id, "", "changed"];
            (&[deal, [&berg, "status", "holds"]], "Customer")
        } else {
            (&[], "Prospect")
        };
        let mut stays = stayed(&undone);
        stays.sort_by_key(|one| one[0] != id);
        assert_eq!(stays, expected);
        assert_eq!(sales.status(&berg).await, status);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_switch_for_customers_was_turned_since() {
    let won = Won::open().await;
    won.sales.setting(false).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[""; 3]; 0]);
    won.is_back_but_for(&[]).await;
    assert_eq!(won.sales.status(&won.berg).await, "Prospect");
    // The switch is as somebody left it.
    let other = won.sales.sells(&won.berg, "New").await;
    won.sales.wins(&other).await;
    assert_eq!(won.sales.status(&won.berg).await, "Prospect");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_deal_was_moved_by_hand_since() {
    for (another, status) in [(false, "Prospect"), (true, "Customer")] {
        let won = Won::open().await;
        let sales = &won.sales;
        sales.moves(&won.id, "Proposal").await;
        if another {
            sales.sells(&won.berg, "Won").await;
        }
        let undone = won.undone().await;
        let stays = stayed(&undone);
        assert!(stays.contains(&[won.id.as_str(), "stage", "changed"]));
        let holds = [won.berg.as_str(), "status", "holds"];
        assert_eq!(stays.contains(&holds), another);
        assert_eq!(sales.stage(&won.id).await, "Proposal");
        assert_eq!(sales.read(&won.id).await["paused_until"], Value::Null);
        assert_eq!(sales.read(&won.id).await["closed"], Value::Null);
        assert_eq!(sales.status(&won.berg).await, status);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_old_stage_was_removed_since() {
    let won = Won::open().await;
    let sales = &won.sales;
    sales.removes(sales.stages.id("Meeting")).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone), [[won.id.as_str(), "stage", "invalid"]]);
    let now = sales.read(&won.id).await;
    assert_eq!(&now["stage"], sales.stages.id("New"));
    assert_eq!(now["closed"], Value::Null);
    assert_eq!(won.rate().await, None);
    assert_eq!(sales.status(&won.berg).await, "Prospect");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_company_is_in_the_trash_or_erased_since() {
    let won = Won::open().await;
    trash(&won.sales.office, "company", &won.berg, true).await;
    let undone = won.undone().await;
    assert_eq!(stayed(&undone).len(), 1);
    assert_eq!(stayed(&undone)[0][0], won.berg);
    won.is_back_but_for(&[]).await;
    trash(&won.sales.office, "company", &won.berg, false).await;
    assert_eq!(won.sales.status(&won.berg).await, "Customer");

    let won = Won::open().await;
    trash(&won.sales.office, "company", &won.berg, true).await;
    erase(&won.sales.office, &won.berg).await;
    won.undone().await;
    won.is_back_but_for(&["company"]).await;
}

/// Whoever erases, puts away or changes the company in the moment of an undo gets one of both
/// orders, and never half of one.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_of_a_win_waits_for_whoever_has_the_company() {
    // One server for all rounds, because PostgreSQL has only so many connections for all tests.
    let db = connect().await;
    for round in 0..9 {
        let won = &Won::at(db.clone()).await;
        let sales = &won.sales;
        let owner = &sales.office.business.owner;
        let others = async {
            match round % 3 {
                0 => trash(&sales.office, "company", &won.berg, true).await,
                1 => {
                    sales.sells(&won.berg, "Won").await;
                }
                _ => {
                    let (saw, want) = ("Customer", "Partner");
                    let [saw, want] = [saw, want].map(|name| sales.statuses.id(name));
                    let edits = json!([{ "field": "status", "saw": saw, "want": want }]);
                    let records = saving(edit("company", &won.berg, edits));
                    sales.office.post(owner, "records/save", records).await;
                }
            }
        };
        let (_, ()) = tokio::join!(won.undone(), others);
        won.is_back_but_for(&[]).await;
        if round % 3 == 0 {
            trash(&sales.office, "company", &won.berg, false).await;
        }
        let status = sales.status(&won.berg).await;
        let fits: &[&str] = match round % 3 {
            0 => &["Prospect", "Customer"],
            1 => &["Customer"],
            // If the undo came first, whoever saw a customer hears that it is none.
            _ => &["Prospect", "Partner"],
        };
        assert!(fits.contains(&status.as_str()), "{round}: {status}");
    }
}
