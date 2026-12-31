//! A save cannot give a record to somebody after the removal has counted what they left.
use super::super::{
    accounts::until_waiting,
    actions::joins,
    records::{Office, saving},
};
use serde_json::json;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "stop a removal just before it commits"
)]
async fn an_assignment_waits_for_the_membership_it_needs() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let mut held = office.db.pool().unwrap().begin().await.unwrap();
    sqlx::query!("DELETE FROM memberships WHERE id = $1", editor.membership)
        .execute(&mut *held)
        .await
        .unwrap();
    let request =
        saving(json!([{"kind":"contact","add":{"first_name":"Ira","owner":editor.account}}]));
    let save = office.post(owner, "records/save", request);
    tokio::pin!(save);
    tokio::select! {
        () = until_waiting(&mut held, 1) => (),
        answer = &mut save => panic!("The assignment passed a pending removal: {answer:?}"),
    }
    held.commit().await.unwrap();
    let (_, answer) = save.await;
    assert_eq!(answer["problems"][0]["reason"], "missing", "{answer}");
}
