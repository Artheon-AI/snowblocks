//! One turn at a time: what it refuses, and what is left when it goes wrong.
use std::time::{Duration, Instant};

use serde_json::json;
use tokio::time::sleep;

use super::{Business, Person, add, adding, blocks, connect, insert_block};
use crate::platform::{Change, Database, Failure, Operation, Role, Taken, Turn};

async fn take(db: &Database, who: &Person) -> Result<Turn, Failure> {
    Turn::take(db, &who.context, &who.token, Role::manages).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_repeated_operation_is_saved_once() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let first = add(&db, &business.owner, "first").await.unwrap();
    let second = add(&db, &business.admin, "second").await.unwrap();
    assert_eq!((first.position, second.position), (1, 2));
    assert_eq!(add(&db, &business.owner, "first").await, Ok(first));
    // The ID of someone else's operation names nothing of one's own.
    let reused = add(&db, &business.admin, "first").await;
    assert_eq!(reused, Err(Failure::OperationReused));
    assert_eq!(blocks(&db, &business).await, ["first", "second"]);
}

/// Whoever deletes a workspace with very many records has half a minute for it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_turn_that_is_given_more_time_has_it_from_then_on() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let mut turn = take(&db, &business.owner).await.unwrap();
    // As much as any other turn has outside of the tests.
    sqlx::query!(
        "SELECT set_config(name, '0', true) AS ended, set_config(name, '2s', true) AS longest
        FROM pg_settings WHERE name = 'transaction_timeout'"
    )
    .fetch_optional(turn.db())
    .await
    .unwrap();
    sqlx::query!("SELECT pg_sleep(1)")
        .execute(turn.db())
        .await
        .unwrap();
    turn.extend().await.unwrap();
    let limit = sqlx::query_scalar!("SELECT current_setting('statement_timeout')");
    let limit = limit.fetch_one(turn.db()).await.unwrap();
    assert_eq!(limit.as_deref(), Some("30s"));
    // Longer than any other turn, and in one statement.
    sqlx::query!("SELECT pg_sleep(2.2)")
        .execute(turn.db())
        .await
        .unwrap();
    turn.commit().await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_client_from_another_history_changes_nothing() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (request, owner) = (adding("lost"), &business.owner);
    let seen = json!([{ "position": 1, "mark": "2f6f1d0c-6c1a-4d57-9a53-0b1f5f0f7a11" }]);
    let operation = Operation {
        id: "lost",
        request: &request,
        outline: None,
        seen: &seen,
        version: 0,
    };
    let taken = Turn::take_for(&db, &owner.context, &owner.token, Role::manages, &operation).await;
    assert_eq!(taken.err(), Some(Failure::Restored));
}

/// Someone else has the workspace while the turn waits. What they do in the meantime counts.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn access_that_ends_during_the_wait_is_refused() {
    let db = connect().await;
    for (removed, signed_out, expected) in [
        (true, false, Failure::Forbidden),
        (false, true, Failure::Unauthorized),
        // An ended session is reported before missing access.
        (true, true, Failure::Unauthorized),
    ] {
        let business = Business::start(&db).await;
        let mut held = take(&db, &business.owner).await.unwrap();
        let waiting = take(&db, &business.admin);
        let ending = async {
            sleep(Duration::from_millis(200)).await;
            if removed {
                sqlx::query!(
                    "DELETE FROM memberships WHERE id = $1",
                    business.admin.membership
                )
                .execute(held.db())
                .await
                .unwrap();
            }
            if signed_out {
                sqlx::query!(
                    "DELETE FROM sessions WHERE account_id = $1",
                    business.admin.account
                )
                .execute(held.db())
                .await
                .unwrap();
            }
            held.commit().await.unwrap();
        };
        let (waited, ()) = tokio::join!(waiting, ending);
        assert_eq!(waited.err(), Some(expected));
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_may_not_do_something_is_told_why() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let admin = &business.admin;
    let only_owner = |role| role == Role::Owner;
    let allows = async |token, who| admin.context.allows(&db, token, who).await;
    let take = async |token, who| {
        let turn = Turn::take(&db, &admin.context, token, who).await;
        turn.map(|turn| turn.role)
    };
    assert_eq!(allows(&admin.token, Role::manages).await, Ok(()));
    assert_eq!(take(&admin.token, Role::manages).await, Ok(Role::Admin));
    let refused = Err(Failure::Forbidden);
    assert_eq!(allows(&admin.token, only_owner).await, refused);
    assert_eq!(
        take(&admin.token, only_owner).await,
        Err(Failure::Forbidden)
    );
    let refused = Err(Failure::Unauthorized);
    assert_eq!(allows("wrong", Role::manages).await, refused);
    assert_eq!(
        take("wrong", Role::manages).await,
        Err(Failure::Unauthorized)
    );
}

/// Nobody waits for the answer any more, so the server drops what it was doing.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_dropped_turn_leaves_nothing_behind() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let mut turn = take(&db, &business.owner).await.unwrap();
    insert_block(&mut turn, "dropped").await.unwrap();
    drop(turn);
    let started = Instant::now();
    let next = add(&db, &business.admin, "next").await.unwrap();
    assert_eq!(next.position, 1);
    assert!(
        started.elapsed() < Duration::from_secs(1),
        "It kept its lock"
    );
    assert_eq!(blocks(&db, &business).await, ["next"]);
}

/// After a failed statement a commit saves nothing, and both PostgreSQL and SQLx call that
/// a success.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_swallowed_error_is_no_success() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let mut turn = take(&db, &business.owner).await.unwrap();
    insert_block(&mut turn, "saved").await.unwrap();
    // Two blocks cannot have been added at one position.
    assert!(insert_block(&mut turn, "refused").await.is_err());
    assert_eq!(turn.commit().await, Err(Failure::Unavailable));
    assert_eq!(blocks(&db, &business).await, [""; 0]);
}

/// PostgreSQL ends a write that stopped between two statements.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_frozen_write_lets_the_next_one_through() {
    let db = connect().await;
    let (stuck, mut calm) = (Business::start(&db).await, Business::start(&db).await);
    // Now and then two of them share a line, and then one does wait for the other.
    let line = |business: &Business| Database::line_of(&business.owner.context.workspace_id);
    while line(&calm) == line(&stuck) {
        calm = Business::start(&db).await;
    }
    let mut frozen = take(&db, &stuck.owner).await.unwrap();
    insert_block(&mut frozen, "frozen").await.unwrap();
    let started = Instant::now();
    // More than there are connections.
    let names: Vec<_> = (0..12).map(|i| format!("waiting {i}")).collect();
    let mut crowd = tokio::task::JoinSet::new();
    let stuck = std::sync::Arc::new(stuck);
    for name in names {
        let (db, stuck) = (db.clone(), stuck.clone());
        crowd.spawn(async move { add(&db, &stuck.admin, &name).await });
    }
    sleep(Duration::from_millis(100)).await;

    // Another business notices nothing.
    let elsewhere = Instant::now();
    add(&db, &calm.owner, "elsewhere").await.unwrap();
    let elsewhere = elsewhere.elapsed();
    assert!(elsewhere < Duration::from_millis(500), "{elsewhere:?}");

    for added in crowd.join_all().await {
        added.unwrap();
    }
    let waited = started.elapsed();
    assert!(
        waited > Duration::from_millis(1500),
        "Nothing was frozen: {waited:?}"
    );
    assert!(waited < Duration::from_millis(3500), "{waited:?}");
    assert_eq!(frozen.commit().await, Err(Failure::Unavailable));
    let saved = blocks(&db, &stuck).await;
    assert_eq!(saved.len(), 12);
    assert!(!saved.contains(&"frozen".to_owned()));
}

/// Whoever waits has more time than the write in front of them, so only that one fails.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stuck_write_is_ended_and_the_next_one_saved() {
    let db = connect().await;
    let version = db.pool().unwrap().acquire().await.unwrap();
    let limits_all = version.server_version_num() >= Some(170_000);
    drop(version);
    // One statement that hangs, and many that are each quick enough.
    for (naps, seconds) in [(1, 30.0), (30, 0.3)] {
        if naps > 1 && !limits_all {
            continue;
        }
        let business = Business::start(&db).await;
        let mut stuck = take(&db, &business.owner).await.unwrap();
        let started = Instant::now();
        let working = async {
            insert_block(&mut stuck, "stuck").await.unwrap();
            for _ in 0..naps {
                sqlx::query!("SELECT pg_sleep($1)", seconds)
                    .execute(stuck.db())
                    .await?;
            }
            Ok::<_, sqlx::Error>(())
        };
        let (worked, next) = tokio::join!(working, add(&db, &business.admin, "next"));
        let waited = started.elapsed();
        assert!(worked.is_err());
        assert_eq!(next.unwrap().position, 1);
        assert!(waited > Duration::from_millis(1500), "{waited:?}");
        assert!(waited < Duration::from_millis(3000), "{waited:?}");
        drop(stuck);
        assert_eq!(blocks(&db, &business).await, ["next"]);
    }
}

/// The limit is for one write. A connection that made one goes on without it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_connection_forgets_the_limit_of_its_write() {
    let db = connect().await;
    let business = Business::start(&db).await;
    add(&db, &business.owner, "quick").await.unwrap();
    // This pool hands out the connection that came back last.
    sqlx::query!("SELECT pg_sleep(2.5)")
        .execute(db.pool().unwrap())
        .await
        .unwrap();
}

/// Reads ask PostgreSQL which roles someone may give, and writes ask the server.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn postgresql_and_the_server_agree_on_who_assigns_which_role() {
    let db = connect().await;
    let roles = [Role::Owner, Role::Admin, Role::Editor, Role::Viewer];
    for actor in roles {
        for target in roles {
            let there = sqlx::query_scalar!(
                r#"SELECT assignable_roles($1, $2) AS "roles!: Vec<Role>""#,
                actor as Role,
                target as Role,
            )
            .fetch_one(db.pool().unwrap())
            .await
            .unwrap();
            assert_eq!(there, actor.assignable(target), "{actor:?} and {target:?}");
        }
    }
}

/// The history says what happened to whom.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_kind_of_change_is_recorded_at_the_next_position() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let owner = &business.owner;
    add(&db, owner, "added").await.unwrap();
    let block = sqlx::query_scalar!(
        "SELECT id FROM blocks WHERE workspace_id = $1",
        business.workspace
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    for (id, change) in [
        ("removed", Change::Removed(block)),
        ("arranged", Change::Arranged),
        ("named", Change::Named("Other")),
        ("private", Change::Personal(block)),
    ] {
        let (request, outline, seen) = (json!(id), json!("something"), json!([]));
        let operation = Operation {
            id,
            request: &request,
            outline: Some(&outline),
            seen: &seen,
            version: 0,
        };
        let taken = Turn::take_for(&db, &owner.context, &owner.token, |_| true, &operation).await;
        let Ok(Taken::New(turn)) = taken else {
            panic!("{id} was refused");
        };
        turn.record(&operation, change).await.unwrap();
    }
    let history = sqlx::query!(
        "SELECT c.position, c.operation_id, c.removed, c.arranged, c.named, c.personal,
            c.personal_block, c.request
        FROM changes c WHERE c.workspace_id = $1 ORDER BY c.position",
        business.workspace
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    // Of someone's own block only the outline is kept.
    let private = history.last().unwrap();
    assert_eq!(private.request, json!("something"));
    assert_eq!(history[3].request, json!("named"));
    assert_eq!(
        (private.personal, private.personal_block),
        (Some(owner.membership), Some(block))
    );
    let history: Vec<_> = history
        .iter()
        .map(|c| {
            let named = c.named.as_deref();
            (c.position, &*c.operation_id, c.removed, c.arranged, named)
        })
        .collect();
    assert_eq!(
        history,
        [
            (1, "added", None, None, None),
            (2, "removed", Some(block), None, None),
            (3, "arranged", None, Some(owner.membership), None),
            (4, "named", None, None, Some("Other")),
            (5, "private", None, None, None),
        ]
    );
}
