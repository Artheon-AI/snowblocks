//! Nobody gives a task to somebody who can only read. They keep those that they have.
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::accounts::until_waiting;
use super::super::actions::joins;
use super::super::records::{Office, saving};
use super::super::undo::undo;
use super::super::{Business, Person};

fn gives(id: &Value, saw: Uuid, want: Uuid) -> Value {
    let edit = json!([{ "field": "owner", "saw": saw, "want": want }]);
    json!({ "kind": "task", "id": id, "edit": edit })
}

async fn task(office: &Office, who: &Person, title: &str) -> Value {
    let new = json!([{ "kind": "task", "add": { "title": title } }]);
    office.save(who, new).await["records"][0]["id"].clone()
}

async fn owner_of(office: &Office, id: &Value) -> Value {
    let owner = &office.business.owner;
    office.read(owner, id.as_str().unwrap()).await["owner"].clone()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_task_goes_to_somebody_who_only_reads() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let (one, two) = (
        task(&office, owner, "One").await,
        task(&office, owner, "Two").await,
    );
    let new = |who: Uuid| json!({ "kind": "task", "add": { "title": "Call", "owner": who } });
    let to_them = |id: &Value| gives(id, owner.account, viewer.account);
    // The place of each record that is in the way.
    for (records, wrong) in [
        (json!([new(viewer.account)]), vec![0]),
        (json!([to_them(&one)]), vec![0]),
        (json!([to_them(&one), to_them(&two)]), vec![0, 1]),
        (
            json!([{ "kind": "contact", "add": { "first_name": "Ira" } },
                new(admin.account), new(viewer.account)]),
            vec![2],
        ),
    ] {
        let problems = office.refused(owner, records).await;
        let at: Vec<_> = problems.iter().map(|one| one["at"].clone()).collect();
        assert_eq!(json!(at), json!(wrong), "{problems:?}");
        for one in problems {
            assert_eq!(one["reason"], "only_reads");
            assert_eq!(one["field"], "owner");
            assert_eq!(one["want"], json!(viewer.account));
        }
    }
    assert_eq!(owner_of(&office, &one).await, json!(owner.account));
    // They can have a company, a contact and a deal, as before.
    let others = json!([
        { "kind": "company", "add": { "name": "Aster", "owner": viewer.account } },
        { "kind": "contact", "add": { "first_name": "Ira", "owner": viewer.account } },
        { "kind": "deal", "add": { "name": "Pilot", "company": { "new": "Birch" },
            "owner": viewer.account } },
    ]);
    office.save(owner, others).await;
    // Whoever left is another case than whoever reads.
    let gone = office.refused(owner, json!([new(Uuid::new_v4())])).await;
    assert_eq!(gone[0]["reason"], "missing");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_becomes_a_viewer_keeps_their_tasks_and_others_go_on_with_them() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let editor = joins(&office.db, &office.business, "editor").await;
    let id = task(&office, &editor, "Call").await;
    office.becomes(&editor, "editor", "viewer").await;
    let theirs = json!(editor.account);
    let edit = |field: &str, saw: Value, want: Value| json!({ "kind": "task", "id": id, "edit": [{ "field": field, "saw": saw, "want": want }] });
    for change in [
        edit("title", json!("Call"), json!("Write")),
        edit("due", Value::Null, json!("2030-03-04")),
        // Said once more it is no change, whatever somebody saw there.
        gives(&id, editor.account, editor.account),
        gives(&id, owner.account, editor.account),
        json!({ "kind": "task", "id": id, "finish": true }),
        json!({ "kind": "task", "id": id, "finish": false }),
        json!({ "kind": "task", "id": id, "trash": true }),
        json!({ "kind": "task", "id": id, "trash": false }),
    ] {
        office.save(owner, json!([change])).await;
        assert_eq!(owner_of(&office, &id).await, theirs, "{change}");
    }
    let trash = json!([{ "kind": "task", "id": id, "trash": true }]);
    let gone = office.save(owner, trash).await;
    let back = undo(&office, owner, &gone["mark"]).await;
    assert_eq!(back["stayed"], json!([]));
    assert_eq!(owner_of(&office, &id).await, theirs);
    // Once somebody else has it, it does not come back to them.
    office
        .save(owner, json!([gives(&id, editor.account, admin.account)]))
        .await;
    let refused = office
        .refused(owner, json!([gives(&id, admin.account, editor.account)]))
        .await;
    assert_eq!(refused[0]["reason"], "only_reads");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_gives_no_task_back_to_a_viewer_and_says_so() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let editor = joins(&office.db, &office.business, "editor").await;
    let id = task(&office, &editor, "Call").await;
    let mut given = gives(&id, editor.account, admin.account);
    let title = json!({ "field": "title", "saw": "Call", "want": "Write" });
    given["edit"].as_array_mut().unwrap().push(title);
    let given = office.save(owner, json!([given])).await;
    office.becomes(&editor, "editor", "viewer").await;
    let back = undo(&office, owner, &given["mark"]).await;
    assert_eq!(back["stayed_count"], 1, "{back}");
    let stayed = &back["stayed"][0];
    assert_eq!(
        ["field", "because", "want", "now"].map(|key| stayed[key].clone()),
        [
            json!("owner"),
            json!("only_reads"),
            json!(editor.account),
            json!(admin.account)
        ]
    );
    let now = office.read(owner, id.as_str().unwrap()).await;
    assert_eq!(now["title"], "Call");
    assert_eq!(now["owner"], json!(admin.account));
}

/// Whichever comes first, no task is given to somebody who reads by then.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold what both wait for until they do"
)]
async fn a_new_role_and_a_task_in_the_same_moment_wait_for_each_other() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let pool = office.db.pool().unwrap();
    // The change of the role is first. It holds the membership as the page of the team does.
    let editor = joins(&office.db, &office.business, "editor").await;
    let mut held = pool.begin().await.unwrap();
    sqlx::query!(
        "SELECT id FROM memberships WHERE id=$1 FOR UPDATE",
        editor.membership
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    sqlx::query!(
        "UPDATE memberships SET role = 'viewer' WHERE id = $1",
        editor.membership
    )
    .execute(&mut *held)
    .await
    .unwrap();
    let new = json!([{ "kind": "task", "add": { "title": "Call", "owner": editor.account } }]);
    let save = office.post(owner, "records/save", saving(new.clone()));
    tokio::pin!(save);
    tokio::select! {
        () = until_waiting(&mut held, 1) => (),
        answer = &mut save => panic!("The task passed a change of the role: {answer:?}"),
    }
    held.commit().await.unwrap();
    let (_, answer) = save.await;
    assert_eq!(answer["problems"][0]["reason"], "only_reads", "{answer}");

    // The task is first, and stops just before its revision.
    office.becomes(&editor, "viewer", "editor").await;
    task(&office, owner, "First").await;
    let mut held = pool.begin().await.unwrap();
    sqlx::query!(
        "SELECT revision FROM record_revisions WHERE workspace_id=$1 FOR UPDATE",
        office.business.workspace
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    let (saved, ()) = tokio::join!(office.save(owner, new), async {
        until_waiting(&mut held, 1).await;
        tokio::join!(office.becomes(&editor, "editor", "viewer"), async {
            until_waiting(&mut held, 2).await;
            held.commit().await.unwrap();
        });
    });
    let id = &saved["records"][0]["id"];
    assert_eq!(owner_of(&office, id).await, json!(editor.account));
}
