//! A mention is independent of About. Its first change is the fact a reader needs.
use super::{Office, around, undo};
use serde_json::{Value, json};
use uuid::Uuid;

async fn occurrences(office: &Office, id: &str) -> Vec<(i64, bool)> {
    sqlx::query!(
        "SELECT revision, gone_at IS NULL AS \"present!\" FROM note_mentions
        WHERE workspace_id=$1 AND note_id=$2 ORDER BY revision",
        office.business.workspace,
        Uuid::parse_str(id).unwrap()
    )
    .fetch_all(office.db.pool().unwrap())
    .await
    .unwrap()
    .into_iter()
    .map(|r| (r.revision, r.present))
    .collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_move_or_an_undo_keeps_the_mention_and_about_is_independent() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let target = json!({"kind":"contact","id":contact});
    let text = format!("@[contact:{contact}] and @[contact:{contact}]");
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":text}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let first = made["revision"].as_i64().unwrap();
    let count = async || around(&office, owner, &json!(contact)).await.0;
    assert_eq!(count().await, 1);
    assert_eq!(occurrences(&office, id).await, [(first, true)]);
    assert_eq!(office.history(owner, &contact).await[0]["entry"], "pointer");
    let edit = async |of: Value| {
        office
            .save(owner, json!([{"kind":"note","id":id,"edit":[of]}]))
            .await
    };
    let cut = async || edit(json!({"field":"text","saw":text})).await;
    let paste = async || edit(json!({"field":"text","want":text})).await;
    edit(json!({"field":"about","want":target})).await;
    cut().await;
    assert_eq!(occurrences(&office, id).await, [(first, false)]);
    assert_eq!(count().await, 1);
    let joined = paste().await;
    assert!(joined["joined"].is_string());
    assert_eq!(office.history(owner, id).await.len(), 2);
    edit(json!({"field":"about","saw":target})).await;
    assert_eq!(count().await, 1);
    assert_eq!(occurrences(&office, id).await, [(first, true)]);
    office.wait(11).await;
    let removed = cut().await;
    assert_eq!(count().await, 0);
    office.wait(1440).await;
    undo(&office, owner, &removed["mark"]).await;
    assert_eq!(occurrences(&office, id).await, [(first, true)]);
    cut().await;
    office.wait(1440).await;
    let later = paste().await;
    assert_eq!(
        occurrences(&office, id).await,
        [(first, false), (later["revision"].as_i64().unwrap(), true)]
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_limit_counts_mentions_even_when_the_same_person_is_named_twice() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let mention = format!("@[member:{}]", owner.account);
    let text = mention.repeat(200);
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":text}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let problem=office.refused(owner,json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":text,"want":mention.repeat(201)}]}])).await;
    assert_eq!(
        problem[0]["message"],
        "Use at most 200 mentions in one text."
    );
    assert_eq!(office.read(owner, id).await["text"], text);
    assert_eq!(occurrences(&office, id).await.len(), 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_member_who_left_can_still_be_read_but_not_named_elsewhere() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let text = format!("@[member:{}]", admin.account);
    let add = json!([{"kind":"note","add":{"text":text}}]);
    let made = office.save(owner, add.clone()).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let name = office.read(owner, id).await["mentions"][0]["name"].clone();
    assert!(name.is_string() && name != "Removed member", "{name}");
    sqlx::query!("DELETE FROM memberships WHERE id = $1", admin.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    office
        .save(owner, json!([{"kind":"note","id":id,"append":"New"}]))
        .await;
    assert_eq!(office.read(owner, id).await["mentions"][0]["name"], name);
    let made = office.save(owner, add).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    assert_eq!(office.read(owner, id).await["text"], format!("\\{text}"));
    assert_eq!(occurrences(&office, id).await, Vec::<(i64, bool)>::new());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_brings_back_the_mention_of_somebody_who_was_erased_or_left_since() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let text = format!("@[contact:{contact}] and @[member:{}]", admin.account);
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":text}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    office.wait(11).await;
    let edit = json!([{"field":"text","saw":text,"want":"Nobody"}]);
    let cut = office
        .save(owner, json!([{"kind":"note","id":id,"edit":edit}]))
        .await;
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    let gone = json!({"ids":[contact],"operation_id":Uuid::new_v4()});
    office.ok(owner, "records/erase", gone).await;
    sqlx::query!("DELETE FROM memberships WHERE id = $1", admin.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    undo(&office, owner, &cut["mark"]).await;
    let back = office.read(owner, id).await;
    assert_eq!(back["text"], text);
    assert_eq!(back["mentions"][0]["name"], "Removed contact");
    assert_ne!(back["mentions"][1]["name"], "Removed member");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn references_follow_the_merged_lines_including_an_append() {
    let office = Office::open().await;
    let (writer, other) = (&office.business.owner, &office.business.admin);
    let contact = office.add(writer, json!({"first_name":"Ada"})).await;
    let name = format!("@[contact:{contact}]");
    let made = office
        .save(writer, json!([{"kind":"note","add":{"text":"First"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let append = office
        .save(other, json!([{"kind":"note","id":id,"append":name}]))
        .await;
    let save = async |saw: &str, want: &str| {
        office
            .save(
                writer,
                json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":saw,"want":want}]}]),
            )
            .await
    };
    save("First", "My line").await;
    let both = format!("My line\n\n{name}");
    assert_eq!(office.read(writer, id).await["text"], both);
    assert_eq!(
        occurrences(&office, id).await,
        [(append["revision"].as_i64().unwrap(), true)]
    );
    save(&both, "My line").await;
    save(&both, &format!("Changed\n\n{name}")).await;
    assert_eq!(office.read(writer, id).await["text"], "Changed");
    assert_eq!(around(&office, other, &json!(contact)).await.0, 0);
}
