//! Many write at once, repeat themselves and get cut off, while access is taken away. Nothing
//! may be saved twice or after access ended, and a list always matches its position.
//!
//! It fails without the second statement of a turn, and without either of its share locks.
//! After a change to `turn.rs`, take each away once and watch that.
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::Duration;

use serde_json::json;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

use super::{Business, Person, add, adding, connect, sign_in};
use crate::platform::{Database, Recorded, digest};
use crate::workspaces::change_role;

const WRITERS: usize = 6;
/// Enough that a missing protection shows in every run, and a few seconds long.
const ROUNDS: usize = 100;

/// The ways in which the Admin loses the right to write.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Ending {
    /// The Owner gives them another role, which takes a turn.
    Demoted,
    /// The role changes without a turn, as in a repair by hand.
    DemotedByHand,
    /// Neither of these waits for the workspace.
    SignedOut,
    PasswordChanged,
}
const ENDINGS: [Ending; 4] = [
    Ending::Demoted,
    Ending::DemotedByHand,
    Ending::SignedOut,
    Ending::PasswordChanged,
];

/// The database function that blocks still use. It has to take the same lock.
async fn add_by_function(db: &Database, who: &Person, id: &str) -> Option<i64> {
    let context = &who.context;
    sqlx::query_scalar!(
        "SELECT change_position FROM change_block($1,$2,$3,$4,$5,$6,$7,'[]')",
        digest(&who.token),
        context.actor.instance_id,
        context.actor.account_id,
        context.workspace_id,
        context.membership_id,
        id,
        adding(id),
    )
    .fetch_one(db.pool().unwrap())
    .await
    .ok()
    .flatten()
}

async fn saved_by(db: &Database, business: &Business, who: &Person) -> i64 {
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM changes WHERE workspace_id = $1 AND account_id = $2"#,
        business.workspace,
        who.account,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap()
}

async fn end(db: &Database, business: &Business, how: Ending) {
    let Business { owner, admin, .. } = business;
    let pool = db.pool().unwrap();
    match how {
        Ending::Demoted => {
            let request = serde_json::from_value(json!({
                "workspace": {
                    "actor": {
                        "instance_id": owner.context.actor.instance_id,
                        "account_id": owner.context.actor.account_id,
                    },
                    "workspace_id": owner.context.workspace_id,
                    "membership_id": owner.context.membership_id,
                },
                "membership_id": admin.context.membership_id,
                "from": "admin",
                "to": "viewer",
            }))
            .unwrap();
            change_role(db, request, &owner.token, &owner.context.workspace_id)
                .await
                .unwrap();
        }
        Ending::DemotedByHand => {
            sqlx::query!(
                "UPDATE memberships SET role = 'viewer' WHERE id = $1",
                admin.membership
            )
            .execute(pool)
            .await
            .unwrap();
        }
        Ending::SignedOut => {
            sqlx::query!(
                "DELETE FROM sessions WHERE token_hash = $1",
                digest(&admin.token)
            )
            .execute(pool)
            .await
            .unwrap();
        }
        Ending::PasswordChanged => {
            sqlx::query!(
                "WITH changed AS (UPDATE accounts SET password_hash = 'other' WHERE id = $1)
                DELETE FROM sessions WHERE account_id = $1",
                admin.account
            )
            .execute(pool)
            .await
            .unwrap();
        }
    }
}

/// Undo any of the endings.
async fn let_back_in(db: &Database, admin: &Person) {
    sqlx::query!(
        "UPDATE memberships SET role = 'admin' WHERE id = $1 AND role <> 'admin'",
        admin.membership
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    sign_in(db, admin.account, &admin.token).await;
}

/// Send each operation twice at once, half of the time also through the function, and give up
/// on every third turn at some moment. Returns what the answers said.
async fn write(
    writer: usize,
    business: Arc<Business>,
    [db, functions]: [Database; 2],
    stop: Arc<AtomicBool>,
    cut_off: Arc<AtomicUsize>,
) -> Vec<(String, i64)> {
    let who = if writer.is_multiple_of(3) {
        &business.owner
    } else {
        &business.admin
    };
    let position = |answer: Recorded| answer.position;
    let mut told = Vec::new();
    for i in 0.. {
        if stop.load(Relaxed) {
            break;
        }
        let id = format!("{writer}-{i}");
        let once = async {
            let saving = add(&db, who, &id);
            if i % 3 != 0 {
                return saving.await.ok().map(position);
            }
            let moment = Duration::from_micros((i * 97 + writer as u64 * 131) % 1500);
            let answer = timeout(moment, saving).await;
            if answer.is_err() {
                cut_off.fetch_add(1, Relaxed);
            }
            answer.ok()?.ok().map(position)
        };
        let again = async {
            if writer.is_multiple_of(2) {
                add_by_function(&functions, who, &id).await
            } else {
                add(&db, who, &id).await.ok().map(position)
            }
        };
        let (once, again) = tokio::join!(once, again);
        told.extend(
            [once, again]
                .into_iter()
                .flatten()
                .map(|at| (id.clone(), at)),
        );
    }
    told
}

/// Look at the list and its position in one statement, again and again.
async fn read(db: Database, business: Arc<Business>, stop: Arc<AtomicBool>) -> usize {
    let mut reads = 0;
    while !stop.load(Relaxed) {
        let seen = sqlx::query!(
            r#"SELECT w.sync_position AS position,
                (SELECT count(*) FROM changes c WHERE c.workspace_id = w.id) AS "changes!",
                (SELECT coalesce(max(c.position), 0) FROM changes c WHERE c.workspace_id = w.id)
                    AS "last!",
                (SELECT count(*) FROM blocks b WHERE b.workspace_id = w.id) AS "blocks!"
            FROM workspaces w WHERE w.id = $1"#,
            business.workspace,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(
            [seen.changes, seen.last, seen.blocks],
            [seen.position; 3],
            "A list does not match its position"
        );
        reads += 1;
        sleep(Duration::from_millis(1)).await;
    }
    reads
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_is_saved_twice_or_after_access_ended() {
    // The writers use up their connections. Whoever looks and takes access away has others.
    let (db, functions, side) = tokio::join!(connect(), connect(), connect());
    let business = Arc::new(Business::start(&side).await);
    let stop = Arc::new(AtomicBool::new(false));
    let cut_off = Arc::new(AtomicUsize::new(0));
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        writers.spawn(write(
            writer,
            business.clone(),
            [db.clone(), functions.clone()],
            stop.clone(),
            cut_off.clone(),
        ));
    }
    let reader = tokio::spawn(read(side.clone(), business.clone(), stop.clone()));

    let mut late: HashMap<Ending, i64> = HashMap::new();
    for how in ENDINGS.into_iter().cycle().take(ROUNDS) {
        sleep(Duration::from_millis(15)).await;
        end(&side, &business, how).await;
        let saved = saved_by(&side, &business, &business.admin).await;
        // Long enough for everything that was on its way.
        sleep(Duration::from_millis(12)).await;
        let later = saved_by(&side, &business, &business.admin).await;
        *late.entry(how).or_default() += later - saved;
        let_back_in(&side, &business.admin).await;
    }
    stop.store(true, Relaxed);
    let told: Vec<_> = writers.join_all().await.into_iter().flatten().collect();
    assert!(reader.await.unwrap() > ROUNDS);
    late.retain(|_, count| *count != 0);
    assert!(late.is_empty(), "Saved after access ended: {late:?}");

    let saved: HashMap<String, i64> = sqlx::query!(
        "SELECT operation_id, position FROM changes WHERE workspace_id = $1",
        business.workspace,
    )
    .fetch_all(side.pool().unwrap())
    .await
    .unwrap()
    .into_iter()
    .map(|change| (change.operation_id, change.position))
    .collect();
    // Every answer was true, and both answers to one operation were the same.
    for (id, position) in &told {
        assert_eq!(saved.get(id), Some(position), "{id}");
    }
    // It was a race: a lot was saved, repeated and cut off.
    let cut_off = cut_off.load(Relaxed);
    println!(
        "{} saved, {} answers, {cut_off} cut off",
        saved.len(),
        told.len()
    );
    assert!(saved.len() > ROUNDS && told.len() > saved.len() && cut_off > WRITERS);
}
