//! Many write at once, repeat themselves and get cut off, while access is taken away. Nothing
//! may be saved twice or after access ended, nothing may replace what its writer did not see,
//! and a list always matches its position.
//!
//! It fails without the second statement of a turn, and without either of its share locks.
//! After a change to `turn.rs`, take each away once and watch that.
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

use super::{Business, Person, connect, sign_in};
use crate::blocks::{self, BlockChange};
use crate::platform::{Database, Failure, digest};
use crate::workspaces::{change_role, rename};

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

/// What a writer does next.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Kind {
    Add,
    /// Two edits of a name never fit together, so one that missed another is refused.
    Edit,
    Remove,
    Arrange,
    /// Another name for the workspace. No two of these fit together either.
    Rename,
}
/// More is added than removed, so that there is always something to change.
const KINDS: [Kind; 7] = [
    Kind::Add,
    Kind::Edit,
    Kind::Arrange,
    Kind::Add,
    Kind::Remove,
    Kind::Edit,
    Kind::Rename,
];

/// One operation, as often as it is sent.
struct Asked {
    id: String,
    kind: Kind,
    /// The version it was made from, of the block, the layout or the name. 0 if there was none.
    version: i64,
    body: Value,
}

impl Asked {
    /// Look at what is there now and ask for a change to it. Others may be faster.
    async fn next(
        db: &Database,
        business: &Business,
        who: &Person,
        kind: Kind,
        id: String,
    ) -> Self {
        // Everyone works on the oldest block, and the oldest one is removed.
        let now = sqlx::query!(
            r#"SELECT b.id AS "block?", b.version AS "version?",
                mark_at(w.id, b.version) AS "mark?", l.version AS "layout?",
                mark_at(w.id, l.version) AS "layout_mark?", w.named_at AS "named_at!",
                mark_at(w.id, w.named_at) AS "name_mark?"
            FROM workspaces w
            LEFT JOIN LATERAL (SELECT * FROM blocks o WHERE o.workspace_id = w.id
                ORDER BY o.added_at LIMIT 1) b ON true
            LEFT JOIN layouts l ON l.membership_id = $2
            WHERE w.id = $1"#,
            business.workspace,
            who.membership,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        let block = now.block.map(|block| block.to_string());
        let (kind, version, mark, change) = match (kind, block) {
            (Kind::Edit, Some(block)) => {
                let change = json!({ "block_id": block, "set": { "name": id } });
                (kind, now.version, now.mark, change)
            }
            (Kind::Remove, Some(block)) => {
                (kind, now.version, now.mark, json!({ "block_id": block }))
            }
            (Kind::Arrange, block) => {
                // On the rail or off it, by turns.
                let (off, on): (Vec<_>, Vec<_>) =
                    block.iter().partition(|_| now.layout.unwrap_or(0) % 2 == 0);
                let entries: Vec<_> = on.iter().map(|block| json!({ "block": block })).collect();
                let change = json!({ "layout": {
                    "entries": entries, "off": off, "changed": { "reset": id },
                } });
                (kind, now.layout, now.layout_mark, change)
            }
            (Kind::Rename, _) => (
                kind,
                Some(now.named_at),
                now.name_mark,
                json!({ "name": id }),
            ),
            _ => {
                let change = json!({
                    "name": id,
                    "destination": "https://app.example/",
                    "paint": "red",
                    "glyph": null,
                });
                (Kind::Add, None, None, change)
            }
        };
        let mut body: Value = who.asks(change);
        body["operation_id"] = json!(id);
        body["seen"] = mark.map_or(
            json!([]),
            |mark| json!([{ "position": version, "mark": mark }]),
        );
        if kind != Kind::Add {
            body["version"] = json!(version.unwrap_or(0));
        }
        Self {
            id,
            kind,
            version: version.unwrap_or(0),
            body,
        }
    }

    async fn send(&self, db: &Database, who: &Person) -> Result<BlockChange, Failure> {
        let (body, token, route) = (self.body.clone(), &*who.token, &*who.context.workspace_id);
        match self.kind {
            Kind::Add => blocks::add(db, read_as(body), token, route).await,
            Kind::Edit => blocks::edit(db, read_as(body), token, route).await,
            Kind::Remove => blocks::remove(db, read_as(body), token, route).await,
            Kind::Arrange => blocks::arrange(db, read_as(body), token, route).await,
            Kind::Rename => rename(db, read_as(body), token, route).await,
        }
    }
}

/// Read a request as the server does.
fn read_as<T: serde::de::DeserializeOwned>(body: Value) -> T {
    serde_json::from_value(body).unwrap()
}

/// How much this person saved. Whoever lost only the role still arranges their own rail.
async fn saved_by(db: &Database, business: &Business, who: &Person, how: Ending) -> i64 {
    let still_arranges = matches!(how, Ending::Demoted | Ending::DemotedByHand);
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM changes
        WHERE workspace_id = $1 AND account_id = $2 AND NOT ($3 AND arranged IS NOT NULL)"#,
        business.workspace,
        who.account,
        still_arranges,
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
            let request = owner.asks(json!({
                "membership_id": admin.context.membership_id,
                "from": "admin",
                "to": "viewer",
            }));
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

/// What one writer sent, and what the answers said.
#[derive(Default)]
struct Wrote {
    sent: Vec<Asked>,
    told: Vec<(String, Kind, i64)>,
}

/// Send each operation twice at once, and give up on every third turn at some moment.
async fn write(
    writer: usize,
    business: Arc<Business>,
    db: Database,
    stop: Arc<AtomicBool>,
    cut_off: Arc<AtomicUsize>,
) -> Wrote {
    let who = if writer.is_multiple_of(3) {
        &business.owner
    } else {
        &business.admin
    };
    let mut wrote = Wrote::default();
    for i in 0.. {
        if stop.load(Relaxed) {
            break;
        }
        let kind = KINDS[(i + writer) % KINDS.len()];
        let asked = Asked::next(&db, &business, who, kind, format!("{writer}-{i}")).await;
        let once = async {
            let saving = asked.send(&db, who);
            if !i.is_multiple_of(4) {
                return saving.await.ok();
            }
            let moment = Duration::from_micros((i as u64 * 97 + writer as u64 * 131) % 1500);
            let answer = timeout(moment, saving).await;
            if answer.is_err() {
                cut_off.fetch_add(1, Relaxed);
            }
            answer.ok()?.ok()
        };
        let again = async { asked.send(&db, who).await.ok() };
        let (once, again) = tokio::join!(once, again);
        for answer in [once, again].into_iter().flatten() {
            assert_eq!(answer.operation_id, asked.id);
            wrote
                .told
                .push((answer.operation_id, asked.kind, answer.position));
        }
        wrote.sent.push(asked);
    }
    wrote
}

/// Look at the list and its position in one statement, again and again. The list has to be
/// what the changes up to that position make.
async fn read(db: Database, business: Arc<Business>, stop: Arc<AtomicBool>) -> usize {
    let mut reads = 0;
    while !stop.load(Relaxed) {
        let seen = sqlx::query!(
            r#"WITH told AS (SELECT * FROM changes c WHERE c.workspace_id = $1),
                -- The last change to each block, to each layout and to the name.
                last AS (SELECT DISTINCT ON (record) position, block, arranged, named
                    FROM (SELECT *, coalesce(arranged, removed, (block->>'block_id')::uuid,
                        workspace_id) AS record FROM told) each
                    ORDER BY record, position DESC)
            SELECT w.sync_position AS position,
                (SELECT count(*) FROM told) AS "changes!",
                (SELECT coalesce(max(position), 0) FROM told) AS "last!",
                ARRAY(SELECT block_record(b) FROM blocks b WHERE b.workspace_id = w.id
                    ORDER BY b.id) AS "blocks!",
                ARRAY(SELECT block FROM last WHERE block IS NOT NULL
                    ORDER BY (block->>'block_id')::uuid) AS "told_blocks!",
                ARRAY(SELECT l.version FROM layouts l JOIN memberships m ON m.id = l.membership_id
                    WHERE m.workspace_id = w.id ORDER BY l.version) AS "layouts!",
                ARRAY(SELECT position FROM last WHERE arranged IS NOT NULL
                    ORDER BY position) AS "told_layouts!",
                w.name, w.named_at,
                (SELECT named FROM last WHERE named IS NOT NULL) AS told_name,
                (SELECT position FROM last WHERE named IS NOT NULL) AS told_named_at
            FROM workspaces w WHERE w.id = $1"#,
            business.workspace,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(
            [seen.changes, seen.last],
            [seen.position; 2],
            "The history does not match its position"
        );
        assert_eq!(seen.blocks, seen.told_blocks, "Blocks at {}", seen.position);
        assert_eq!(
            seen.layouts, seen.told_layouts,
            "Layouts at {}",
            seen.position
        );
        if let Some(name) = seen.told_name {
            assert_eq!(seen.name, name, "The name at {}", seen.position);
        }
        assert_eq!(seen.named_at, seen.told_named_at.unwrap_or(0));
        reads += 1;
        sleep(Duration::from_millis(1)).await;
    }
    reads
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_is_saved_twice_or_after_access_ended() {
    // The writers use up their connections. Whoever looks and takes access away has others.
    let (db, more, side) = tokio::join!(connect(), connect(), connect());
    let business = Arc::new(Business::start(&side).await);
    let stop = Arc::new(AtomicBool::new(false));
    let cut_off = Arc::new(AtomicUsize::new(0));
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        writers.spawn(write(
            writer,
            business.clone(),
            if writer.is_multiple_of(2) { &db } else { &more }.clone(),
            stop.clone(),
            cut_off.clone(),
        ));
    }
    let reader = tokio::spawn(read(side.clone(), business.clone(), stop.clone()));

    let mut late: HashMap<Ending, i64> = HashMap::new();
    for how in ENDINGS.into_iter().cycle().take(ROUNDS) {
        sleep(Duration::from_millis(15)).await;
        end(&side, &business, how).await;
        let saved = saved_by(&side, &business, &business.admin, how).await;
        // Long enough for everything that was on its way.
        sleep(Duration::from_millis(12)).await;
        let later = saved_by(&side, &business, &business.admin, how).await;
        *late.entry(how).or_default() += later - saved;
        let_back_in(&side, &business.admin).await;
    }
    stop.store(true, Relaxed);
    let (mut sent, mut told) = (HashMap::new(), Vec::new());
    for wrote in writers.join_all().await {
        sent.extend(
            wrote
                .sent
                .into_iter()
                .map(|asked| (asked.id.clone(), asked)),
        );
        told.extend(wrote.told);
    }
    assert!(reader.await.unwrap() > ROUNDS);
    late.retain(|_, count| *count != 0);
    assert!(late.is_empty(), "Saved after access ended: {late:?}");

    // Each change with the one before it to the same block or layout, or to the name.
    let history = sqlx::query!(
        r#"SELECT operation_id, position, lag(position, 1, 0::bigint) OVER (
                PARTITION BY coalesce(arranged, removed, (block->>'block_id')::uuid,
                    workspace_id)
                ORDER BY position) AS "before!"
        FROM changes WHERE workspace_id = $1"#,
        business.workspace,
    )
    .fetch_all(side.pool().unwrap())
    .await
    .unwrap();
    let mut saved: HashMap<String, i64> = HashMap::new();
    let mut kinds: HashMap<Kind, usize> = HashMap::new();
    for change in history {
        let asked = &sent[&change.operation_id];
        assert_eq!(
            asked.version, change.before,
            "{} {:?} replaced something it was not made from",
            asked.id, asked.kind
        );
        *kinds.entry(asked.kind).or_default() += 1;
        saved.insert(change.operation_id, change.position);
    }
    // Every answer was true, and both answers to one operation were the same. Only of a layout
    // it is the newest one, which may be from a later change.
    for (id, kind, position) in &told {
        let at = saved
            .get(id)
            .unwrap_or_else(|| panic!("{id} was not saved"));
        assert!(
            position == at || (*kind == Kind::Arrange && position > at),
            "{id} was saved at {at}, and the answer said {position}"
        );
    }
    // It was a race: a lot of each kind was saved, repeated and cut off.
    let cut_off = cut_off.load(Relaxed);
    println!(
        "{} saved ({kinds:?}), {} answers, {cut_off} cut off",
        saved.len(),
        told.len()
    );
    assert!(
        KINDS
            .iter()
            .all(|kind| kinds.get(kind).is_some_and(|n| *n > ROUNDS / 4))
    );
    assert!(saved.len() > ROUNDS && told.len() > saved.len() && cut_off > WRITERS);
}
