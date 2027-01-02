//! Many write at once, repeat themselves and get cut off, while access is taken away. Nothing
//! may be saved twice or after access ended, nothing may replace what its writer did not see,
//! and a list always matches its position.
//!
//! It fails without the second statement of a turn, and without either of its share locks.
//! After a change to `turn.rs`, take each away once and watch that.
mod erase;
mod handover;
mod options;
pub(super) mod records;
mod undo;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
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
/// Each kind is saved more often than this. A slow computer gets more rounds to do so.
const OF_EACH: usize = ROUNDS / 4;
const MOST_ROUNDS: usize = ROUNDS * 10;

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
    /// The same with a block that only the writer has. Every edit of one fits only the last.
    OwnAdd,
    OwnEdit,
    OwnRemove,
    /// One of the writer's own becomes everyone's, which only the role allows.
    Share,
}
impl Kind {
    fn own(self) -> bool {
        matches!(self, Self::OwnAdd | Self::OwnEdit | Self::OwnRemove)
    }
}
/// More is added than removed, so that there is always something to change.
const KINDS: [Kind; 14] = [
    Kind::Add,
    Kind::OwnAdd,
    Kind::Edit,
    Kind::Arrange,
    Kind::OwnEdit,
    Kind::Add,
    Kind::Remove,
    Kind::OwnAdd,
    Kind::Edit,
    Kind::OwnRemove,
    Kind::Rename,
    Kind::OwnAdd,
    Kind::Share,
    Kind::OwnEdit,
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
        // Everyone works on the oldest block, and the oldest one is removed. So it is with their
        // own blocks, which the same person writes to from several places.
        let now = sqlx::query!(
            r#"SELECT b.id AS "block?", b.version AS "version?",
                mark_at(w.id, b.version) AS "mark?", l.version AS "layout?",
                mark_at(w.id, l.version) AS "layout_mark?", w.named_at AS "named_at!",
                mark_at(w.id, w.named_at) AS "name_mark?"
            FROM workspaces w
            LEFT JOIN LATERAL (SELECT * FROM blocks o WHERE o.workspace_id = w.id
                AND CASE WHEN $3 THEN o.membership_id = $2 ELSE o.membership_id IS NULL END
                ORDER BY o.added_at LIMIT 1) b ON true
            LEFT JOIN layouts l ON l.membership_id = $2
            WHERE w.id = $1"#,
            business.workspace,
            who.membership,
            kind.own() || kind == Kind::Share,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        let block = now.block.map(|block| block.to_string());
        let (kind, version, mark, change) = match (kind, block) {
            (Kind::Edit | Kind::OwnEdit, Some(block)) => {
                let change = json!({ "block_id": block, "set": { "name": id } });
                (kind, now.version, now.mark, change)
            }
            (Kind::Remove | Kind::OwnRemove | Kind::Share, Some(block)) => {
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
                    "personal": kind.own(),
                });
                let add = if kind.own() { Kind::OwnAdd } else { Kind::Add };
                (add, None, None, change)
            }
        };
        let mut body: Value = who.asks(change);
        body["operation_id"] = json!(id);
        body["seen"] = mark.map_or(
            json!([]),
            |mark| json!([{ "position": version, "mark": mark }]),
        );
        if !matches!(kind, Kind::Add | Kind::OwnAdd) {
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
            Kind::Add | Kind::OwnAdd => blocks::add(db, read_as(body), token, route).await,
            Kind::Edit | Kind::OwnEdit => blocks::edit(db, read_as(body), token, route).await,
            Kind::Remove | Kind::OwnRemove => blocks::remove(db, read_as(body), token, route).await,
            Kind::Share => blocks::share(db, read_as(body), token, route).await,
            Kind::Arrange => blocks::arrange(db, read_as(body), token, route).await,
            Kind::Rename => rename(db, read_as(body), token, route).await,
        }
    }
}

/// Read a request as the server does.
fn read_as<T: serde::de::DeserializeOwned>(body: Value) -> T {
    serde_json::from_value(body).unwrap()
}

/// How much this person saved. Whoever lost only the role still arranges their own rail and
/// changes their own blocks, which is the other number.
async fn saved_by(
    db: &Database,
    business: &Business,
    who: &Person,
    how: Option<Ending>,
) -> (i64, i64) {
    let still_member = matches!(how, Some(Ending::Demoted | Ending::DemotedByHand));
    let saved = sqlx::query!(
        r#"SELECT count(*) FILTER (WHERE NOT ($3 AND own)) AS "ended!",
            count(*) FILTER (WHERE $3 AND own) AS "allowed!"
        FROM (SELECT arranged IS NOT NULL OR personal IS NOT NULL AS own FROM changes
            WHERE workspace_id = $1 AND account_id = $2) saved"#,
        business.workspace,
        who.account,
        still_member,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    (saved.ended, saved.allowed)
}

async fn end(db: &Database, business: &Business, how: Ending) {
    let Business { owner, admin, .. } = business;
    let pool = db.pool().unwrap();
    match how {
        Ending::Demoted => {
            let ask = || {
                let request = owner.asks(json!({
                    "membership_id": admin.context.membership_id,
                    "from": "admin",
                    "to": "viewer",
                }));
                change_role(db, request, &owner.token, &owner.context.workspace_id)
            };
            // On a busy machine it can wait too long behind the writers, some of whom were cut off.
            // Nobody knows then whether it was done, so whoever asked tries again.
            match ask().await {
                Err(Failure::Unavailable) => ask().await.unwrap(),
                told => told.unwrap(),
            }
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

/// What all writers did so far.
#[derive(Default)]
struct Tally {
    cut_off: AtomicUsize,
    /// Only what an answer confirmed. More may be saved.
    saved: Mutex<HashMap<Kind, usize>>,
}

/// Whether a lot of each kind was saved.
fn enough(saved: &HashMap<Kind, usize>) -> bool {
    KINDS
        .iter()
        .all(|kind| saved.get(kind).is_some_and(|n| *n > OF_EACH))
}

/// Send each operation twice at once, and give up on every third turn at some moment.
async fn write(
    writer: usize,
    business: Arc<Business>,
    db: Database,
    stop: Arc<AtomicBool>,
    tally: Arc<Tally>,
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
                tally.cut_off.fetch_add(1, Relaxed);
            }
            answer.ok()?.ok()
        };
        let again = async { asked.send(&db, who).await.ok() };
        let (once, again) = tokio::join!(once, again);
        if once.is_some() || again.is_some() {
            *tally.saved.lock().unwrap().entry(asked.kind).or_default() += 1;
        }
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
                last AS (SELECT DISTINCT ON (record) *
                    FROM (SELECT *, coalesce(arranged, removed, personal_block,
                        (block->>'block_id')::uuid, workspace_id) AS record FROM told) each
                    ORDER BY record, position DESC)
            SELECT w.sync_position AS position,
                (SELECT count(*) FROM told) AS "changes!",
                (SELECT coalesce(max(position), 0) FROM told) AS "last!",
                ARRAY(SELECT block_record(b) FROM blocks b WHERE b.workspace_id = w.id
                    AND b.membership_id IS NULL ORDER BY b.id) AS "blocks!",
                ARRAY(SELECT block FROM last WHERE block IS NOT NULL
                    ORDER BY (block->>'block_id')::uuid) AS "told_blocks!",
                -- Whose and which, and since when it is as it is. Nothing says more.
                ARRAY(SELECT concat_ws(' ', b.membership_id, b.id, b.version) FROM blocks b
                    WHERE b.workspace_id = w.id AND b.membership_id IS NOT NULL
                    ORDER BY b.id) AS "own!",
                ARRAY(SELECT concat_ws(' ', personal, personal_block, position) FROM last
                    WHERE personal IS NOT NULL AND NOT request ? 'remove'
                    ORDER BY personal_block) AS "told_own!",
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
        assert_eq!(seen.own, seen.told_own, "Own at {}", seen.position);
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
    let tally = Arc::new(Tally::default());
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        writers.spawn(write(
            writer,
            business.clone(),
            if writer.is_multiple_of(2) { &db } else { &more }.clone(),
            stop.clone(),
            tally.clone(),
        ));
    }
    let reader = tokio::spawn(read(side.clone(), business.clone(), stop.clone()));

    let mut late: HashMap<Ending, i64> = HashMap::new();
    let mut still_allowed = 0;
    for (round, how) in ENDINGS.into_iter().cycle().take(MOST_ROUNDS).enumerate() {
        if round >= ROUNDS && enough(&tally.saved.lock().unwrap()) {
            break;
        }
        sleep(Duration::from_millis(15)).await;
        end(&side, &business, how).await;
        let (saved, own) = saved_by(&side, &business, &business.admin, Some(how)).await;
        // Long enough for everything that was on its way.
        sleep(Duration::from_millis(12)).await;
        let (later, more_own) = saved_by(&side, &business, &business.admin, Some(how)).await;
        *late.entry(how).or_default() += later - saved;
        still_allowed += more_own - own;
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

    assert!(
        still_allowed > 0,
        "A Viewer could not change what is only theirs"
    );

    // Each change with the one before it to the same block or layout, or to the name.
    let history = sqlx::query!(
        r#"SELECT operation_id, position, lag(position, 1, 0::bigint) OVER (
                PARTITION BY coalesce(arranged, removed, personal_block,
                    (block->>'block_id')::uuid, workspace_id)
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
    // and of one's own block it is the newest one, which may be from a later change.
    for (id, kind, position) in &told {
        let at = saved
            .get(id)
            .unwrap_or_else(|| panic!("{id} was not saved"));
        assert!(
            position == at || ((*kind == Kind::Arrange || kind.own()) && position > at),
            "{id} was saved at {at}, and the answer said {position}"
        );
    }
    // It was a race: a lot of each kind was saved, repeated and cut off.
    let cut_off = tally.cut_off.load(Relaxed);
    println!(
        "{} saved ({kinds:?}), {} answers, {cut_off} cut off",
        saved.len(),
        told.len()
    );
    assert!(enough(&kinds), "Too few of a kind: {kinds:?}");
    assert!(saved.len() > ROUNDS && told.len() > saved.len() && cut_off > WRITERS);
}

/// Whoever is removed loses their own blocks, whatever was on its way. Nobody lets them back in
/// here, so each round has a business of its own.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_of_a_member_is_saved_or_kept_after_they_are_removed() {
    let (db, side) = tokio::join!(connect(), connect());
    let mut kept = 0;
    for _ in 0..ROUNDS / 4 {
        let business = Arc::new(Business::start(&side).await);
        let admin = &business.admin;
        let stop = Arc::new(AtomicBool::new(false));
        let mut writers = JoinSet::new();
        for writer in 0..WRITERS {
            writers.spawn(write(
                writer,
                business.clone(),
                db.clone(),
                stop.clone(),
                Arc::default(),
            ));
        }
        sleep(Duration::from_millis(40)).await;
        // By hand, so it waits only for whoever holds on to this membership.
        let gone = sqlx::query_scalar!(
            r#"WITH gone AS (DELETE FROM memberships WHERE id = $1)
            SELECT count(*) AS "own!" FROM blocks WHERE membership_id = $1"#,
            admin.membership,
        )
        .fetch_one(side.pool().unwrap())
        .await
        .unwrap();
        kept += gone;
        let (saved, _) = saved_by(&side, &business, admin, None).await;
        sleep(Duration::from_millis(15)).await;
        stop.store(true, Relaxed);
        writers.join_all().await;
        let (later, _) = saved_by(&side, &business, admin, None).await;
        assert_eq!(later, saved, "Saved after they were removed");
        let left = sqlx::query_scalar!(
            r#"SELECT count(*) AS "left!" FROM blocks b
            WHERE b.workspace_id = $1 AND b.membership_id IS NOT NULL
                AND b.membership_id <> $2"#,
            business.workspace,
            business.owner.membership,
        )
        .fetch_one(side.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(left, 0, "Their own blocks are still there");
    }
    assert!(kept > 0, "They had none");
}
