//! An instance or a system vault that takes its time, while the person goes on.

use std::sync::Arc;
use std::time::Duration;

use snowblocks_desktop::{HostError, Outcome};

use super::desk::{Desk, OTHER, Step, TOKEN, approve, desk, slow_desk};

#[tokio::test]
async fn an_unused_session_is_not_shown_to_a_replacement_at_its_address() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    desk.host.cancel_sign_in(&started.id);
    // Another installation takes over before the unused session can be ended.
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    reply.open.notify_one();
    approved.await.expect("answer page");
    assert_eq!(desk.instance.credentials_sent(), before);
}

fn check_status(desk: &Arc<Desk>) -> tokio::task::JoinHandle<String> {
    let desk = desk.clone();
    tokio::spawn(async move { desk.status(&desk.host).await })
}

/// Long enough for an operation that does not wait its turn to finish.
async fn settle() {
    tokio::time::sleep(Duration::from_millis(100)).await;
}

#[tokio::test]
async fn a_late_answer_to_a_cancelled_sign_in_leaves_the_next_one_alone() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    let first = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    desk.host.cancel_sign_in(&first.id);

    // The retry does not wait for the delayed answer.
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    reply.open.notify_one();
    let (_, location) = approved.await.expect("answer page");
    assert!(location.ends_with("?result=cancelled"));

    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    assert_eq!(desk.instance.live(), [format!("{TOKEN}-2")]);
}

#[tokio::test]
async fn cancelling_while_the_vault_saves_never_activates_the_session() {
    let (desk, vault) = slow_desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    vault.at(Step::Write);
    let approved = approve(&desk);
    vault.reached().await;
    desk.host.cancel_sign_in(&started.id);
    let during = check_status(&desk);
    settle().await;
    vault.resume();
    let (_, location) = approved.await.expect("answer page");
    assert!(location.ends_with("?result=cancelled"));
    assert_eq!(during.await.expect("status"), "claimed");
    assert_eq!(desk.statuses().await, ["claimed", "claimed"]);
    assert_eq!(desk.instance.live(), Vec::<String>::new());

    // The same cancellation keeps a session this device already had.
    desk.signed_in().await;
    let kept = desk.instance.live();
    let again = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start again");
    vault.at(Step::Write);
    let approved = approve(&desk);
    vault.reached().await;
    desk.host.cancel_sign_in(&again.id);
    vault.resume();
    approved.await.expect("answer page");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    assert_eq!(desk.instance.live(), kept);
}

#[tokio::test]
async fn a_slow_removal_of_an_ended_session_spares_a_new_sign_in() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    desk.instance.end_all();
    vault.at(Step::Remove);
    let ended = check_status(&desk);
    vault.reached().await;
    let retry = tokio::spawn({
        let desk = desk.clone();
        async move { desk.signed_in().await }
    });
    settle().await;
    vault.resume();
    retry.await.expect("retry");
    assert_eq!(ended.await.expect("status"), "session_ended");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn a_slow_start_does_not_retire_a_newer_sign_in() {
    let desk = Arc::new(desk().await);
    let page = desk.instance.delay("/api/client-authorization");
    let first = tokio::spawn({
        let (host, connection) = (desk.host.clone(), desk.connection.clone());
        async move { host.begin_sign_in(&connection).await }
    });
    page.reached().await;
    let second = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    page.open.notify_one();
    assert!(matches!(
        first.await.expect("first start"),
        Err(HostError::Moved)
    ));
    assert_eq!(desk.opened.lock().expect("opened").len(), 1);
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        desk.host.finish_sign_in(&second.id).await,
        Outcome::Connected
    );
}

#[tokio::test]
async fn a_busy_vault_entry_does_not_hold_up_another_installation() {
    let (desk, vault) = slow_desk().await;
    vault.at(Step::Read);
    let waiting = check_status(&desk);
    vault.reached().await;
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let other = tokio::time::timeout(Duration::from_secs(5), desk.status(&desk.host)).await;
    vault.resume();
    assert_eq!(other.expect("no waiting"), "claimed");
    waiting.await.expect("status");
}
