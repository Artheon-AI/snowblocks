//! A renewal belongs to one win, even when a correction moves its last day.
use serde_json::{Value, json};

use super::endings::{Sales, leap};
use super::{company, undo};

fn monthly(months: i32) -> Value {
    json!({"monthly":"600", "months":months, "currency":"EUR"})
}

async fn contract(sales: &Sales, closed: &str, months: i32) -> (String, Value) {
    let berg = company(&sales.office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    let win = sales
        .sets(
            "deal",
            &id,
            json!({"stage":sales.stages.id("Won"),
        "closed":closed,"value":monthly(months)}),
        )
        .await;
    (id, win)
}

fn made(change: &Value) -> &str {
    change["also"]
        .as_array()
        .unwrap()
        .iter()
        .find(|other| other["effect"]["purpose"] == "renew")
        .unwrap_or_else(|| panic!("no renewal in {change}"))["id"]
        .as_str()
        .unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn renew_a_calendar_month_before_the_end_including_short_months() {
    let sales = Sales::open().await;
    let (id, win) = contract(&sales, &leap(0, "01-31"), 146).await;
    let task = made(&win);
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Renew: Berg");
    assert_eq!(now["due"], leap(12, "02-29"));
    assert_eq!(now["about"], json!([{"id":id,"kind":"deal","place":1}]));
    let back = undo(&sales.office, &win["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_string());
    undo(&sales.office, &back["undo"]).await;
    assert!(sales.read(task).await["trashed_at"].is_null());
    sales.sets("deal", &id, json!({"value":monthly(134)})).await;
    assert_eq!(sales.read(task).await["due"], leap(11, "02-28"));
    sales
        .sets("deal", &id, json!({"closed":leap(0, "01-30")}))
        .await;
    assert_eq!(sales.read(task).await["due"], leap(11, "02-28"));
    sales
        .sets("deal", &id, json!({"closed":leap(0, "02-29")}))
        .await;
    assert_eq!(sales.read(task).await["due"], leap(11, "03-29"));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_month_beyond_the_last_server_move_can_replace_an_answer() {
    let sales = Sales::open().await;
    let office = &sales.office;
    for answer in ["trash", "finish", "erase"] {
        let (id, win) = contract(&sales, &leap(0, "01-01"), 120).await;
        let task = made(&win);
        let moved = sales.sets("deal", &id, json!({"value":monthly(126)})).await;
        assert_eq!(made(&moved), task);
        assert_eq!(sales.read(task).await["due"], leap(10, "06-01"));
        let field = if answer == "erase" { "trash" } else { answer };
        office
            .save(
                &office.business.owner,
                json!([{"kind":"task","id":task,(field):true}]),
            )
            .await;
        if answer == "erase" {
            super::erase(office, task).await;
        }
        for day in [3, 6, 9, 12, 15, 18, 21, 24, 27, 29, 31] {
            let one = sales
                .sets(
                    "deal",
                    &id,
                    json!({"closed":leap(0, &format!("01-{day:02}"))}),
                )
                .await;
            assert_eq!(one["also"], json!([]), "{day} after {answer}");
        }
        let next = sales
            .sets("deal", &id, json!({"closed":leap(0, "02-01")}))
            .await;
        let another = made(&next);
        assert_ne!(another, task);
        assert_eq!(sales.read(another).await["due"], leap(10, "07-01"));
        let back = undo(office, &next["mark"]).await;
        assert!(sales.read(another).await["trashed_at"].is_string());
        undo(office, &back["undo"]).await;
        assert!(sales.read(another).await["trashed_at"].is_null());
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_manual_day_stays_until_extension_and_other_fields_stay_independently() {
    let sales = Sales::open().await;
    let (id, win) = contract(&sales, &leap(0, "01-31"), 120).await;
    let task = made(&win);
    let admin = sales.office.business.admin.account;
    sales
        .sets(
            "task",
            task,
            json!({"due":leap(7, "02-01"),"title":"Phone"}),
        )
        .await;
    sales
        .sets(
            "deal",
            &id,
            json!({"name":"Trial","owner":admin,"closed":leap(0, "02-28")}),
        )
        .await;
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Phone");
    assert_eq!(now["owner"], json!(admin));
    assert_eq!(now["due"], leap(10, "01-28"));
    sales
        .sets("task", task, json!({"due":leap(7, "02-01"),"owner":null}))
        .await;
    sales
        .sets(
            "deal",
            &id,
            json!({"owner":sales.office.business.owner.account,"closed":leap(0, "03-27")}),
        )
        .await;
    let now = sales.read(task).await;
    assert_eq!(now["due"], leap(7, "02-01"));
    assert!(now["owner"].is_null());
    let changed = sales
        .sets("deal", &id, json!({"closed":leap(0, "03-28")}))
        .await;
    assert_eq!(sales.read(task).await["due"], leap(10, "02-28"));
    let back = undo(&sales.office, &changed["mark"]).await;
    assert_eq!(sales.read(task).await["due"], leap(7, "02-01"));
    undo(&sales.office, &back["undo"]).await;
    let cleared = sales
        .sets("deal", &id, json!({"value":{"once":"100"}}))
        .await;
    assert_eq!(made(&cleared), task);
    assert!(sales.read(task).await["trashed_at"].is_string());
    let back = undo(&sales.office, &cleared["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_null());
    undo(&sales.office, &back["undo"]).await;
    let restored = sales.sets("deal", &id, json!({"value":monthly(119)})).await;
    assert_eq!(made(&restored), task);
    assert_eq!(sales.read(task).await["due"], leap(10, "01-28"));
    sales.office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn switching_between_won_and_lost_has_one_undo_for_both_purposes() {
    let sales = Sales::open().await;
    let (id, win) = contract(&sales, &leap(0, "01-31"), 120).await;
    let renew = made(&win);
    let loss = sales
        .sets(
            "deal",
            &id,
            json!({"stage":sales.stages.id("Lost"),
        "lost_because":sales.reasons.id("Timing"),"try_again_on":leap(6, "01-31")}),
        )
        .await;
    let again = loss["also"][0]["id"].as_str().unwrap();
    assert_eq!(sales.read(again).await["name"], "Try Berg again");
    assert!(sales.read(renew).await["trashed_at"].is_string());
    let back = undo(&sales.office, &loss["mark"]).await;
    assert!(sales.read(renew).await["trashed_at"].is_null());
    assert!(sales.read(again).await["trashed_at"].is_string());
    undo(&sales.office, &back["undo"]).await;
    let won = sales.wins(&id).await;
    let second = made(&won);
    assert_ne!(renew, second);
    assert!(sales.read(again).await["finished_at"].is_string());
    let back = undo(&sales.office, &won["mark"]).await;
    assert!(sales.read(second).await["trashed_at"].is_string());
    assert!(sales.read(again).await["finished_at"].is_null());
    undo(&sales.office, &back["undo"]).await;
    assert!(sales.read(second).await["trashed_at"].is_null());
    let opened = sales.moves(&id, "Meeting").await;
    assert!(sales.read(second).await["trashed_at"].is_string());
    undo(&sales.office, &opened["mark"]).await;
    assert!(sales.read(second).await["trashed_at"].is_null());
    sales.office.check_task_links(3).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_short_contract_is_for_the_workspace_day_once() {
    let sales = Sales::open().await;
    let zone = async |zone: &str| {
        sqlx::query!(
            "UPDATE workspaces SET time_zone=$2 WHERE id=$1",
            sales.office.business.workspace,
            zone
        )
        .execute(sales.office.db.pool().unwrap())
        .await
        .unwrap();
    };
    zone("Pacific/Pago_Pago").await;
    let today = sales.day(0).await;
    let (id, win) = contract(&sales, &sales.day(-8).await, 1).await;
    let task = made(&win);
    assert_eq!(sales.read(task).await["due"], today);
    zone("Pacific/Kiritimati").await;
    assert_ne!(sales.day(0).await, today);
    let rename = sales.sets("deal", &id, json!({"name":"Hill"})).await;
    assert_eq!(rename["also"][0]["effect"]["day"], today);
    assert_eq!(sales.read(task).await["due"], today);
    assert_eq!(sales.read(task).await["title"], "Renew: Hill");
    let corrected = sales
        .sets("deal", &id, json!({"closed":sales.day(-5).await}))
        .await;
    assert_eq!(made(&corrected), task);
    assert_eq!(sales.read(task).await["due"], sales.day(0).await);
    let (_, ended) = contract(&sales, &sales.day(-100).await, 1).await;
    assert!(
        ended["also"]
            .as_array()
            .unwrap()
            .iter()
            .all(|one| one["kind"] != "task")
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold the task while a person corrects the price"
)]
async fn changing_the_price_alone_never_waits_for_the_task() {
    let sales = Sales::open().await;
    let (id, win) = contract(&sales, &leap(0, "01-31"), 120).await;
    let mut held = sales.office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!(
        "SELECT id FROM tasks WHERE id=$1 FOR UPDATE",
        made(&win).parse::<uuid::Uuid>().unwrap()
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    tokio::select! {
        change = sales.sets("deal", &id, json!({"value":{"monthly":"45","months":120}})) => {
            assert_eq!(change["also"],json!([]));
        }
        () = super::until_waiting(&mut held, 1) => panic!("a price edit waited for the task"),
    }
}
