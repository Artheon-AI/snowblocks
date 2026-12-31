//! No file can be added without its content.
use serde_json::json;

use super::super::records::Office;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_are_known_but_adding_one_needs_an_upload() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let given = json!([{"kind":"file","add":{"name":"Offer.pdf"}}]);
    let wrong = office.refused(owner, given).await;
    assert_eq!(wrong[0]["reason"], "comes_later");
    let list = office
        .ok(owner, "records/list", json!({"kind":"file"}))
        .await;
    assert_eq!(list["count"], 0);
}
