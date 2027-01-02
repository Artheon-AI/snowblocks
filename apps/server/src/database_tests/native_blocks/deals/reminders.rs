//! A task made in the same change as the loss of a deal.
use super::endings::Sales;
use super::{company, undo};
use serde_json::{Value, json};

fn loss(sales: &Sales, day: &str) -> Value {
    json!({"stage":sales.stages.id("Lost"),"lost_because":sales.reasons.id("Price"),"try_again_on":day})
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_task_per_loss_including_when_the_same_day_comes_again() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let day = "2020-03-03";
    let lost = sales.sets("deal", id, loss(&sales, day)).await;
    assert_eq!(lost["also"][0]["kind"], "task", "{lost}");
    let task = lost["also"][0]["id"].as_str().unwrap();
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Try Berg again");
    assert_eq!(now["due"], day);
    assert_eq!(now["about"], json!([{"id":id,"kind":"deal","place":1}]));
    assert_eq!(now["owner"], office.business.owner.context.actor.account_id);
    office.check_task_links(1).await;
    let back = undo(office, &lost["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_string());
    undo(office, &back["undo"]).await;
    assert!(sales.read(task).await["trashed_at"].is_null());
    let open = sales.moves(id, "Meeting").await;
    assert!(open["without_next_step"].is_null());
    assert_eq!(open["also"][0]["id"], task);
    assert!(sales.read(task).await["finished_at"].is_string());
    let activity = async |target: &str| {
        office
            .ok(
                &office.business.owner,
                "records/history",
                json!({"id":target,"show":"task"}),
            )
            .await["entries"]
            .clone()
    };
    for target in [id, &berg] {
        assert_eq!(activity(target).await[0]["id"], task);
    }
    let back = undo(office, &open["mark"]).await;
    assert!(sales.read(task).await["finished_at"].is_null());
    assert_eq!(activity(id).await, json!([]));
    undo(office, &back["undo"]).await;
    assert_eq!(activity(id).await[0]["id"], task);
    assert!(sales.read(task).await["finished_at"].is_string());
    let other = sales.sets("deal", id, loss(&sales, day)).await;
    assert_ne!(other["also"][0]["id"], task);
    office.check_task_links(2).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn clearing_and_restoring_the_day_moves_the_same_task_and_replays() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let owner = &office.business.owner;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let lost = sales.loses(id, "Timing").await;
    assert_eq!(lost["also"], json!([]));
    let day = "2030-03-03";
    let request = super::saving(super::edit(
        "deal",
        id,
        json!([{"field":"try_again_on","want":day}]),
    ));
    let first = office.ok(owner, "records/save", request.clone()).await;
    let task = first["also"][0]["id"].as_str().unwrap();
    let set = async |day: Value| sales.sets("deal", id, json!({"try_again_on":day})).await;
    let second = set(json!("2030-03-04")).await;
    assert_eq!(second["also"][0]["id"], task);
    let back = undo(office, &second["mark"]).await;
    assert_eq!(sales.read(task).await["due"], day);
    undo(office, &back["undo"]).await;
    assert_eq!(sales.read(task).await["due"], "2030-03-04");
    let cleared = set(Value::Null).await;
    assert_eq!(cleared["also"][0]["effect"]["what"], "deleted");
    assert!(sales.read(task).await["trashed_at"].is_string());
    let back = undo(office, &cleared["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_null());
    undo(office, &back["undo"]).await;
    let restored = set(json!(day)).await;
    assert_eq!(restored["also"][0]["id"], task);
    assert_eq!(restored["also"][0]["effect"]["what"], "restored");
    let back = undo(office, &restored["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_string());
    undo(office, &back["undo"]).await;
    assert_eq!(sales.read(task).await["due"], day);
    assert_eq!(office.ok(owner, "records/save", request).await, first);
    office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_persons_edits_are_independent_and_survive_an_undo() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let day = "2030-03-03";
    let lost = sales.sets("deal", id, loss(&sales, day)).await;
    let task = lost["also"][0]["id"].as_str().unwrap();
    let admin = &office.business.admin.context.actor.account_id;
    sales
        .sets("task", task, json!({"title":"Call","due":"2031-02-01"}))
        .await;
    let change = sales
        .sets("deal", id, json!({"name":"Hill","owner":admin}))
        .await;
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Call");
    assert_eq!(now["due"], "2031-02-01");
    assert_eq!(&now["owner"], admin);
    sales.sets("task", task, json!({"owner":null})).await;
    let undone = undo(office, &change["mark"]).await;
    assert_eq!(undone["stayed"][0]["field"], "owner");
    undo(office, &undone["undo"]).await;
    assert!(sales.read(task).await["owner"].is_null());
    let moved = sales
        .sets("deal", id, json!({"try_again_on":"2030-03-05"}))
        .await;
    assert_eq!(sales.read(task).await["due"], "2030-03-05");
    let back = undo(office, &moved["mark"]).await;
    assert_eq!(sales.read(task).await["due"], "2031-02-01");
    undo(office, &back["undo"]).await;
    let stay = undo(office, &lost["mark"]).await;
    assert_eq!(stay["stayed"][0]["because"], "changed");
    assert!(sales.read(task).await["trashed_at"].is_null());
    office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_manual_finish_delete_or_erase_stands_until_a_new_day() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    for (answer, count) in [("finish", 2), ("trash", 4), ("erase", 5)] {
        let id = &sales.sells(&berg, "Proposal").await;
        let lost = sales.sets("deal", id, loss(&sales, "2030-03-03")).await;
        let task = lost["also"][0]["id"].as_str().unwrap();
        let field = if answer == "finish" {
            "finish"
        } else {
            "trash"
        };
        let decided = office
            .save(
                &office.business.owner,
                json!([{"kind":"task","id":task,(field):true}]),
            )
            .await;
        let back = undo(office, &decided["mark"]).await;
        undo(office, &back["undo"]).await;
        if answer == "erase" {
            super::erase(office, task).await;
        }
        let renamed = sales
            .sets(
                "deal",
                id,
                json!({"name":"Hill","owner":office.business.admin.account}),
            )
            .await;
        assert_eq!(renamed["also"], json!([]));
        let next = sales
            .sets("deal", id, json!({"try_again_on":"2030-03-04"}))
            .await;
        let new = next["also"][0]["id"].as_str().unwrap();
        assert_ne!(new, task);
        let back = undo(office, &next["mark"]).await;
        assert!(sales.read(new).await["trashed_at"].is_string());
        undo(office, &back["undo"]).await;
        assert!(sales.read(new).await["trashed_at"].is_null());
        office.check_task_links(count).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_loss_on_add_has_one_undo_and_trashing_a_deal_keeps_its_task() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let owner = &office.business.owner;
    let mut fields = loss(&sales, "2020-03-03");
    fields["company"] = json!({"new":"Berg"});
    fields["name"] = "ö".repeat(400).into();
    let added = office.save(owner, json!([super::deal(fields)])).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let task = added["also"][1]["id"].as_str().unwrap();
    assert_eq!(
        sales.read(task).await["name"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        400
    );
    let back = undo(office, &added["mark"]).await;
    for record in [id, task] {
        assert!(sales.read(record).await["trashed_at"].is_string());
    }
    undo(office, &back["undo"]).await;
    let deleted = office
        .save(owner, json!([{"kind":"deal","id":id,"trash":true}]))
        .await;
    assert!(sales.read(task).await["trashed_at"].is_null());
    let back = undo(office, &deleted["mark"]).await;
    assert!(sales.read(task).await["finished_at"].is_null());
    undo(office, &back["undo"]).await;
    super::erase(office, id).await;
    assert!(office.read(owner, task).await.is_null());
    let remains = sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT FROM made_tasks WHERE deal_id=$1
            UNION ALL SELECT FROM made_task_values WHERE deal_id=$1
            UNION ALL SELECT FROM changed_records WHERE effect->>'source'=$1::uuid::text) AS "there!""#,
        id.parse::<uuid::Uuid>().unwrap()
    ).fetch_one(office.db.pool().unwrap()).await.unwrap();
    assert!(!remains);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_task_follows_an_imported_stay_and_the_last_server_values_even_after_undo() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales.loses(id, "Timing").await;
    sqlx::query!(
        "UPDATE deal_stays SET revision=NULL, entered_at=NULL WHERE deal_id=$1",
        id.parse::<uuid::Uuid>().unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let made = sales
        .sets("deal", id, json!({"try_again_on":"2030-03-03"}))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    let admin = office.business.admin.account;
    let change = sales
        .sets("deal", id, json!({"name":"Hill","owner":admin}))
        .await;
    assert_eq!(sales.read(task).await["name"], "Try Hill again");
    let back = undo(office, &change["mark"]).await;
    assert_eq!(sales.read(task).await["name"], "Try Berg again");
    undo(office, &back["undo"]).await;
    sales.sets("task", task, json!({"title":"Call"})).await;
    sales
        .sets("task", task, json!({"title":"Try Hill again"}))
        .await;
    sales
        .sets(
            "deal",
            id,
            json!({"name":"Lake","owner":office.business.owner.account}),
        )
        .await;
    let now = sales.read(task).await;
    assert_eq!(now["name"], "Try Lake again");
    assert_eq!(now["owner"], json!(office.business.owner.account));
    office.check_task_links(1).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_an_editor_can_cause_a_task_and_an_agent_gets_it_for_its_person_if_the_owner_left() {
    use super::super::super::undo::{agent, at_a_terminal};
    let sales = Sales::open().await;
    let office = &sales.office;
    let viewer = super::joins(&office.db, &office.business, "viewer").await;
    let editor = super::joins(&office.db, &office.business, "editor").await;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    sales
        .sets("deal", id, json!({"owner":office.business.admin.account}))
        .await;
    let rows = super::edit(
        "deal",
        id,
        sales.edits(id, &loss(&sales, "2030-03-03")).await,
    );
    let (status, _) = office
        .post(&viewer, "records/save", super::saving(rows.clone()))
        .await;
    assert_eq!(status, axum::http::StatusCode::FORBIDDEN);
    office.check_task_links(0).await;
    sqlx::query!(
        "DELETE FROM memberships WHERE id = $1",
        office.business.admin.membership
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    at_a_terminal(office, &editor).await;
    let saved = agent(office, &editor, rows).await;
    let task = saved["also"][0]["id"].as_str().unwrap();
    assert_eq!(
        office.read(&editor, task).await["owner"],
        json!(editor.account)
    );
}

/// Put two real requests behind the same lock in a known order.
#[expect(
    clippy::disallowed_methods,
    reason = "release the lock once both requests are waiting"
)]
async fn queued<A, B>(
    mut held: sqlx::Transaction<'_, sqlx::Postgres>,
    a: impl Future<Output = A>,
    b: impl Future<Output = B>,
) -> (A, B) {
    tokio::pin!(a);
    tokio::select! {
        _=&mut a=>panic!("the first request did not wait for the record"),
        ()=super::until_waiting(&mut held,1)=>{}
    }
    let (a, b, ()) = tokio::join!(a, b, async {
        super::until_waiting(&mut held, 2).await;
        held.commit().await.unwrap();
    });
    (a, b)
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold the record until both writers wait"
)]
async fn a_correction_of_a_loss_races_a_task_change_finish_delete_or_erase() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let mut count = 0;
    for first in [true, false] {
        for what in ["edit", "finish", "trash", "erase"] {
            let id = &sales.sells(&berg, "Proposal").await;
            let lost = sales.sets("deal", id, loss(&sales, "2030-03-03")).await;
            let task = lost["also"][0]["id"].as_str().unwrap();
            count += 1;
            if what == "erase" {
                super::trash(office, "task", task, true).await;
            }
            let mut held = office.db.pool().unwrap().begin().await.unwrap();
            sqlx::query!(
                "SELECT id FROM tasks WHERE id=$1 FOR UPDATE",
                task.parse::<uuid::Uuid>().unwrap()
            )
            .fetch_one(&mut *held)
            .await
            .unwrap();
            let moved = sales.sets("deal", id, json!({"try_again_on":"2030-03-04"}));
            let other = async {
                if what == "erase" {
                    super::erase(office, task).await;
                    return;
                }
                let mut row = json!({"kind":"task","id":task});
                row[what] = if what == "edit" {
                    json!([{"field":"title","saw":"Try Berg again","want":"Call"}])
                } else {
                    json!(true)
                };
                office.save(&office.business.admin, json!([row])).await;
            };
            let saved = if first {
                queued(held, moved, other).await.0
            } else {
                queued(held, other, moved).await.1
            };
            let made = what == "erase" || !first && what != "edit";
            if made {
                count += 1;
            }
            if what == "erase" {
                count -= 1;
            }
            let now = saved["also"][0]["id"].as_str().unwrap();
            assert_eq!(now != task, made, "{what} {first}");
            assert_eq!(sales.read(now).await["due"], "2030-03-04");
            if what == "edit" {
                assert_eq!(sales.read(now).await["name"], "Call");
            }
            office.check_task_links(count).await;
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "hold the record or membership until both requests wait"
)]
async fn a_loss_races_a_new_owner_and_a_departure() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let pool = office.db.pool().unwrap();
    for first in [true, false] {
        let id = &sales.sells(&berg, "Proposal").await;
        let mut held = pool.begin().await.unwrap();
        sqlx::query!(
            "SELECT id FROM deals WHERE id=$1 FOR UPDATE",
            id.parse::<uuid::Uuid>().unwrap()
        )
        .fetch_one(&mut *held)
        .await
        .unwrap();
        let lost = sales.sets("deal", id, loss(&sales, "2030-03-03"));
        let admin = office.business.admin.account;
        let owner = sales.sets("deal", id, json!({"owner":admin}));
        let saved = if first {
            queued(held, lost, owner).await.0
        } else {
            queued(held, owner, lost).await.1
        };
        let task = saved["also"][0]["id"].as_str().unwrap();
        assert_eq!(sales.read(task).await["owner"], json!(admin));

        let id = &sales.sells(&berg, "Proposal").await;
        let editor = super::joins(&office.db, &office.business, "editor").await;
        sales
            .sets("deal", id, json!({"owner":editor.account}))
            .await;
        let mut held = pool.begin().await.unwrap();
        sqlx::query!(
            "SELECT id FROM memberships WHERE id=$1 FOR UPDATE",
            editor.membership
        )
        .fetch_one(&mut *held)
        .await
        .unwrap();
        let lost = sales.sets("deal", id, loss(&sales, "2030-03-03"));
        let leaves = async {
            sqlx::query!("DELETE FROM memberships WHERE id = $1", editor.membership)
                .execute(pool)
                .await
                .unwrap();
        };
        let saved = if first {
            queued(held, lost, leaves).await.0
        } else {
            queued(held, leaves, lost).await.1
        };
        let task = saved["also"][0]["id"].as_str().unwrap();
        let expected = if first {
            editor.account
        } else {
            office.business.owner.account
        };
        assert_eq!(sales.read(task).await["owner"], json!(expected));
    }
    office.check_task_links(4).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undoing_an_automatic_deletion_cannot_reverse_a_later_manual_one() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let lost = sales.sets("deal", id, loss(&sales, "2030-03-03")).await;
    let task = lost["also"][0]["id"].as_str().unwrap();
    let cleared = sales.sets("deal", id, json!({"try_again_on":null})).await;
    super::trash(office, "task", task, false).await;
    super::trash(office, "task", task, true).await;
    let back = undo(office, &cleared["mark"]).await;
    assert!(sales.read(task).await["trashed_at"].is_string(), "{back}");
    assert_eq!(back["stayed"][0]["because"], "changed");
    undo(office, &back["undo"]).await;
    let same = sales
        .sets("deal", id, json!({"try_again_on":"2030-03-03"}))
        .await;
    assert_eq!(same["also"], json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn taking_back_a_loss_also_closes_the_task_requested_in_a_separate_save() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = &sales.sells(&berg, "Proposal").await;
    let lost = sales.loses(id, "Timing").await;
    let made = sales
        .sets("deal", id, json!({"try_again_on":"2030-03-03"}))
        .await;
    let task = made["also"][0]["id"].as_str().unwrap();
    let back = undo(office, &lost["mark"]).await;
    assert_eq!(sales.stage(id).await, "Proposal");
    assert!(sales.read(task).await["finished_at"].is_string());
    undo(office, &back["undo"]).await;
    assert_eq!(sales.read(id).await["try_again_on"], "2030-03-03");
    assert!(sales.read(task).await["finished_at"].is_null());
    let renamed = sales.sets("deal", id, json!({"name":"Hill"})).await;
    assert_eq!(renamed["also"][0]["id"], task);
    office.check_task_links(1).await;
}
