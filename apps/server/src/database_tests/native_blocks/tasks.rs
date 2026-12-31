//! Tasks and the copy of the day that an open deal reads.
use serde_json::json;
use uuid::Uuid;

use super::super::records::Office;
use super::super::undo::undo;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_day_and_open_on_each_link_follow_every_save() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let deal = office
        .save(
            owner,
            json!([{"kind":"deal","add":{
                "name":"New office", "contacts":[contact]
            }}]),
        )
        .await;
    let about =
        json!([{"kind":"contact","id":contact},{"kind":"deal","id":deal["records"][0]["id"]}]);
    let add = json!({"kind":"task","add":{"title":"Call Ada","due":"2027-01-03","about":about}});
    let both = office.save(owner, json!([add, add])).await;
    copies(&office, 4).await;
    let id = both["records"][0]["id"].as_str().unwrap();
    let other = &both["records"][1]["id"];
    assert_ne!(other, id);
    let read = office.read(owner, id).await;
    assert_eq!(read["name"], "Call Ada");
    assert_eq!(read["owner"], owner.context.actor.account_id);
    assert_eq!(read["due"], "2027-01-03");
    let list = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"task","search":"office"}),
        )
        .await;
    assert_eq!(list["count"], 2);
    let similar = office
        .ok(owner, "records/similar", json!({"ids":[id,other]}))
        .await;
    assert_eq!(similar["similar"], json!([]));
    let edit =
        json!([{"kind":"task","id":id,"edit":[{"field":"due","saw":"2027-01-03","want":null}]}]);
    let changed = office.save(owner, edit).await;
    copies(&office, 4).await;
    assert!(office.read(owner, id).await["due"].is_null());
    undo(&office, owner, &changed["mark"]).await;
    copies(&office, 4).await;
    assert_eq!(office.read(owner, id).await["due"], "2027-01-03");
    let trash = |trash| json!([{"kind":"task","id":id,"trash":trash}]);
    office.save(owner, trash(true)).await;
    copies(&office, 4).await;
    assert!(office.read(owner, id).await["trashed_at"].is_string());
    office.save(owner, trash(false)).await;
    copies(&office, 4).await;
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    office
        .ok(
            owner,
            "records/erase",
            json!({"ids":[contact],"operation_id":Uuid::new_v4()}),
        )
        .await;
    copies(&office, 2).await;
    assert_eq!(office.read(owner, id).await["about"], json!([about[1]]));
    assert_eq!(
        office.history(owner, id).await[0]["fields"][0]["field"],
        "about"
    );
}

/// A missing link must not make the comparison pass.
async fn copies(office: &Office, count: i64) {
    let checked = sqlx::query!(
        r#"SELECT count(*) AS "links!", count(*) FILTER (WHERE a.due IS DISTINCT FROM t.due
            OR a.open IS DISTINCT FROM (t.finished_at IS NULL AND t.trashed_at IS NULL)) AS "wrong!"
        FROM tasks t JOIN entry_about a ON a.workspace_id = t.workspace_id AND a.task_id = t.id
        WHERE t.workspace_id = $1"#,
        office.business.workspace,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!((checked.links, checked.wrong), (count, 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_task_made_by_the_server_can_have_no_author() {
    let office = Office::open().await;
    let pool = office.db.pool().unwrap();
    let insert = async |server: bool| {
        sqlx::query!(
            "INSERT INTO tasks (workspace_id, id, version, title, search, by_server)
        VALUES ($1,gen_random_uuid(),1,'Renew','renew',$2)",
            office.business.workspace,
            server,
        )
        .execute(pool)
        .await
    };
    let refused = insert(false).await.unwrap_err();
    assert!(refused.as_database_error().unwrap().is_check_violation());
    insert(true).await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn somebody_can_change_a_task_that_the_server_added_alone() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let new = json!([{"kind":"task","add":{"title":"Renew"}}]);
    let made = office.save(owner, new).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    // Give it the same provenance as a task from the first pass.
    sqlx::query!(
        "UPDATE tasks SET added_by = NULL, by_server = true WHERE workspace_id = $1 AND id = $2",
        office.business.workspace,
        Uuid::parse_str(id).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let edit =
        json!([{"kind":"task","id":id,"edit":[{"field":"title","saw":"Renew","want":"Call"}]}]);
    office.save(owner, edit).await;
    let read = office.read(owner, id).await;
    assert!(read["added_by"].is_null());
    assert_eq!(read["title"], "Call");
}
