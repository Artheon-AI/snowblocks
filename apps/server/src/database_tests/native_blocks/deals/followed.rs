//! A made reminder agrees with its deal, whatever else happened in the same save or meanwhile.
use serde_json::{Value, json};

use super::endings::{Sales, leap};
use super::{company, undo};

fn monthly(months: i32) -> Value {
    json!({ "monthly": "600", "months": months, "currency": "EUR" })
}

/// A lost deal with this day, and its reminder.
async fn lost(sales: &Sales, day: &str) -> (String, String) {
    let berg = company(&sales.office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    sales.loses(&id, "Timing").await;
    let made = sales
        .sets("deal", &id, json!({ "try_again_on": day }))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap().to_owned();
    (id, task)
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_save_that_names_the_reminder_still_moves_the_rest_of_it() {
    let sales = Sales::open().await;
    let owner = &sales.office.business.owner;
    let (id, task) = lost(&sales, "2130-03-03").await;
    let both = json!([
        { "kind": "deal", "id": id, "edit": [
            { "field": "try_again_on", "saw": "2130-03-03", "want": "2130-04-04" },
            { "field": "owner", "saw": owner.account, "want": sales.office.business.admin.account }] },
        { "kind": "task", "id": task, "edit": [
            { "field": "title", "saw": "Try Berg again", "want": "Call" }] },
    ]);
    let saved = sales.office.save(owner, both).await;
    let now = sales.read(&task).await;
    assert_eq!(now["title"], "Call");
    assert_eq!(now["due"], "2130-04-04");
    assert_eq!(now["owner"], json!(sales.office.business.admin.account));
    // It is one change of the task, with one undo.
    assert_eq!(now["version"], 2);
    let history = sales.office.history(owner, &task).await;
    assert_eq!(history.len(), 2);
    let back = undo(&sales.office, &saved["mark"]).await;
    let was = sales.read(&task).await;
    assert_eq!(
        (&was["title"], &was["due"]),
        (&json!("Try Berg again"), &json!("2130-03-03"))
    );
    undo(&sales.office, &back["undo"]).await;
    // The title is theirs from now on, and the rest goes on following.
    sales
        .sets(
            "deal",
            &id,
            json!({ "name": "Hill", "try_again_on": "2130-05-05", "owner": owner.account }),
        )
        .await;
    let now = sales.read(&task).await;
    assert_eq!(
        (&now["title"], &now["due"]),
        (&json!("Call"), &json!("2130-05-05"))
    );
    assert_eq!(now["owner"], json!(owner.account));
    sales.office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_somebody_says_of_the_reminder_in_the_same_save_counts() {
    let sales = Sales::open().await;
    let owner = &sales.office.business.owner;
    for what in ["edit", "finish", "trash"] {
        let (id, task) = lost(&sales, "2130-03-03").await;
        let mut own = json!({ "kind": "task", "id": task });
        own[what] = if what == "edit" {
            json!([{ "field": "due", "saw": "2130-03-03", "want": "2130-09-09" }])
        } else {
            json!(true)
        };
        let deal = json!({ "kind": "deal", "id": id, "edit": [
            { "field": "try_again_on", "saw": "2130-03-03", "want": "2130-04-04" }] });
        let saved = sales.office.save(owner, json!([deal, own])).await;
        let now = sales.read(&task).await;
        let due = if what == "edit" {
            "2130-09-09"
        } else {
            "2130-03-03"
        };
        assert_eq!(now["due"], due, "{what}");
        assert_eq!(now["finished_at"].is_string(), what == "finish");
        assert_eq!(now["trashed_at"].is_string(), what == "trash");
        assert_eq!(saved["also"], json!([]), "{what}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn taking_back_an_owner_or_a_name_reaches_a_reminder_made_since() {
    let sales = Sales::open().await;
    let (owner, admin) = (&sales.office.business.owner, &sales.office.business.admin);
    let berg = company(&sales.office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    sales.loses(&id, "Timing").await;
    let given = sales
        .sets(
            "deal",
            &id,
            json!({ "owner": admin.account, "name": "Hill" }),
        )
        .await;
    let made = sales
        .sets("deal", &id, json!({ "try_again_on": "2130-03-03" }))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    assert_eq!(sales.read(task).await["owner"], json!(admin.account));
    let back = undo(&sales.office, &given["mark"]).await;
    let now = sales.read(task).await;
    assert_eq!(now["owner"], json!(owner.account));
    assert_eq!(now["title"], "Try Berg again");
    assert_eq!(now["due"], "2130-03-03");
    undo(&sales.office, &back["undo"]).await;
    let now = sales.read(task).await;
    assert_eq!(now["owner"], json!(admin.account));
    assert_eq!(now["title"], "Try Hill again");
    sales.office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reminder_that_the_server_put_away_and_erased_is_made_again_for_the_same_day() {
    let sales = Sales::open().await;
    let day = "2130-03-03";
    for answered in [false, true] {
        let (id, task) = lost(&sales, day).await;
        if answered {
            super::trash(&sales.office, "task", &task, true).await;
        }
        sales
            .sets("deal", &id, json!({ "try_again_on": null }))
            .await;
        assert!(sales.read(&task).await["trashed_at"].is_string());
        super::erase(&sales.office, &task).await;
        let again = sales
            .sets("deal", &id, json!({ "try_again_on": day }))
            .await;
        // Whoever deleted it answered it. The server only put it away while there was no day.
        assert_eq!(
            again["also"].as_array().unwrap().len(),
            usize::from(!answered)
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_reminder_that_already_had_the_day_is_for_that_day() {
    let sales = Sales::open().await;
    let owner = &sales.office.business.owner;
    let (id, task) = lost(&sales, "2130-03-03").await;
    sales
        .sets("task", &task, json!({ "due": "2130-04-04" }))
        .await;
    sales
        .sets("deal", &id, json!({ "try_again_on": "2130-04-04" }))
        .await;
    sales
        .office
        .save(
            owner,
            json!([{ "kind": "task", "id": task, "finish": true }]),
        )
        .await;
    sales
        .sets("deal", &id, json!({ "try_again_on": null }))
        .await;
    let again = sales
        .sets("deal", &id, json!({ "try_again_on": "2130-04-04" }))
        .await;
    assert_eq!(again["also"], json!([]));

    // The same for a contract that somebody had already moved to its later end.
    let berg = company(&sales.office, "Ahlen").await;
    let id = sales.sells(&berg, "Proposal").await;
    let won = json!({ "stage": sales.stages.id("Won"), "closed": leap(0, "01-01"), "value": monthly(96) });
    let won = sales.sets("deal", &id, won).await;
    let mut also = won["also"].as_array().unwrap().iter();
    let task = also.find(|one| one["kind"] == "task").unwrap()["id"]
        .as_str()
        .unwrap();
    assert_eq!(sales.read(task).await["due"], leap(7, "12-01"));
    sales
        .sets("task", task, json!({ "due": leap(8, "05-01") }))
        .await;
    sales
        .sets("deal", &id, json!({ "value": monthly(101) }))
        .await;
    assert_eq!(sales.read(task).await["due"], leap(8, "05-01"));
    sales
        .office
        .save(
            owner,
            json!([{ "kind": "task", "id": task, "finish": true }]),
        )
        .await;
    let corrected = sales
        .sets("deal", &id, json!({ "closed": leap(0, "01-02") }))
        .await;
    assert_eq!(corrected["also"], json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_day_in_the_answer_is_the_one_the_reminder_kept() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let (id, task) = lost(&sales, "2130-03-03").await;
    let change = json!({"try_again_on":"2130-04-04","owner":office.business.admin.account});
    let both = json!([
        {"kind":"deal","id":id,"edit":sales.edits(&id, &change).await},
        {"kind":"task","id":task,"edit":[{"field":"due","saw":"2130-03-03","want":"2130-05-05"}]}
    ]);
    let answer = office.save(&office.business.owner, both).await;
    assert_eq!(answer["records"][1]["effect"]["day"], "2130-05-05");
    assert_eq!(sales.read(&task).await["due"], "2130-05-05");
}
