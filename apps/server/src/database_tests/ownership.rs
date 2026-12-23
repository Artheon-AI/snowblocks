//! Handing over, leaving and deleting, where the answer got lost or something else came first.
use std::time::Duration;

use serde_json::json;
use tokio::time::sleep;

use super::{Business, Person, connect, team};
use crate::platform::{Database, Failure, Turn};
use crate::workspaces::{delete, leave, transfer};

/// Make `to` the Owner, who was seen as an Admin.
async fn hand_over(db: &Database, who: &Person, to: &Person, id: &str) -> Result<(), Failure> {
    let request = who.asks(json!({
        "operation_id": id, "membership_id": to.context.membership_id, "from": "admin",
    }));
    transfer(db, request, &who.token, &who.context.workspace_id).await
}

async fn go(db: &Database, who: &Person, id: &str) -> Result<(), Failure> {
    let request = who.asks(json!({ "operation_id": id }));
    leave(db, request, &who.token, &who.context.workspace_id).await
}

async fn erase(db: &Database, who: &Person, id: &str) -> Result<(), Failure> {
    let request = who.asks(json!({ "operation_id": id }));
    delete(db, request, &who.token, &who.context.workspace_id).await
}

async fn sign_out(db: &Database, who: &Person) {
    sqlx::query!("DELETE FROM sessions WHERE account_id = $1", who.account)
        .execute(db.pool().unwrap())
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_asks_again_hears_that_it_was_done_also_without_access() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let Business { owner, admin, .. } = &business;

    // The Owner is an Admin afterwards, who could not ask for this.
    assert_eq!(hand_over(&db, owner, admin, "transfer").await, Ok(()));
    assert_eq!(hand_over(&db, owner, admin, "transfer").await, Ok(()));
    let handed = [
        (admin.account, "owner".into()),
        (owner.account, "admin".into()),
    ];
    assert_eq!(team(&db, &business).await, handed);
    // The same ID stands for nothing else.
    let reused = Err(Failure::OperationReused);
    assert_eq!(go(&db, owner, "transfer").await, reused);
    assert_eq!(team(&db, &business).await, handed);

    // Whoever left or deleted it has no membership at all.
    assert_eq!(go(&db, owner, "leave").await, Ok(()));
    assert_eq!(go(&db, owner, "leave").await, Ok(()));
    assert_eq!(erase(&db, owner, "leave").await, reused);
    assert_eq!(go(&db, owner, "another").await, Err(Failure::Forbidden));
    assert_eq!(erase(&db, admin, "delete").await, Ok(()));
    assert_eq!(erase(&db, admin, "delete").await, Ok(()));
    assert_eq!(erase(&db, admin, "another").await, Err(Failure::Forbidden));
    assert_eq!(team(&db, &business).await, []);

    // An ended session comes first, whatever was done.
    sign_out(&db, admin).await;
    assert_eq!(
        erase(&db, admin, "delete").await,
        Err(Failure::Unauthorized)
    );
}

/// The team changed again since. A late copy of the first request must not undo that.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_late_copy_of_a_transfer_does_not_hand_over_again() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let Business { owner, admin, .. } = &business;
    let before = team(&db, &business).await;
    assert_eq!(hand_over(&db, owner, admin, "there").await, Ok(()));
    assert_eq!(hand_over(&db, admin, owner, "back").await, Ok(()));
    assert_eq!(team(&db, &business).await, before);
    assert_eq!(hand_over(&db, owner, admin, "there").await, Ok(()));
    assert_eq!(team(&db, &business).await, before);
}

/// Two workspaces do not wait for each other, so only the table can keep the ID apart.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_id_at_the_same_moment_in_two_workspaces_does_one_of_them() {
    let db = connect().await;
    let (one, mut other) = (Business::start(&db).await, Business::start(&db).await);
    // The same person is the Admin of both.
    let admin = &one.admin;
    sqlx::query!(
        "UPDATE memberships SET account_id = $2 WHERE id = $1",
        other.admin.membership,
        admin.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    other.admin.account = admin.account;
    other.admin.token.clone_from(&admin.token);
    other.admin.context.actor.account_id = admin.account.to_string();

    // Both have looked for the ID before one of them saves it.
    let mut held = Turn::take(&db, &one.owner.context, &one.owner.token, |_| true)
        .await
        .unwrap();
    sqlx::query!(
        "INSERT INTO settled_requests (account_id, operation_id, request) VALUES ($1, 'same', '')",
        admin.account
    )
    .execute(held.db())
    .await
    .unwrap();
    let (late, ()) = tokio::join!(go(&db, &other.admin, "same"), async {
        sleep(Duration::from_millis(200)).await;
        held.commit().await.unwrap();
    });
    assert_eq!(late, Err(Failure::OperationReused));
    assert_eq!(team(&db, &other).await.len(), 2);
}
