//! Many move the same deals from stage to stage, delete them and add new ones, while others remove
//! those stages and take that back. No deal is ever in a stage that was removed, also not in the
//! trash, each is in the stage of the last stay that counts, and nobody waits for each other.
//!
//! After a change to `src/records/save/options.rs`, take away either way of holding the options and
//! watch this fail: alone for whoever changes one, and shared for whoever says one. After a change to
//! `ahead.rs`, take away that it forgets what somebody changed since, and what an erased person was in.
use uuid::Uuid;

use super::super::records::{Office, saving};
use super::*;

const DEALS: usize = 8;
/// How often each writer does something, and how often each kind has to work out. Until it did they
/// go on.
const STEPS: usize = 100;
const MOST_STEPS: usize = STEPS * 10;
const WORKED: usize = 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum What {
    Advance,
    Add,
    Trash,
    Remove,
    Undo,
    /// Somebody new joins a deal, and is then erased for good.
    Erase,
}
const WHATS: [What; 8] = [
    What::Advance,
    What::Remove,
    What::Add,
    What::Undo,
    What::Advance,
    What::Trash,
    What::Undo,
    What::Erase,
];
type Tally = Mutex<HashMap<What, usize>>;

fn enough(worked: &Tally) -> bool {
    let worked = worked.lock().unwrap();
    WHATS.iter().all(|what| worked.get(what) > Some(&WORKED))
}

/// What this one asks for next, from what is there now. Others may be faster.
async fn next(
    office: &Office,
    seller: Uuid,
    what: What,
    at: usize,
) -> Option<(&'static str, Value)> {
    let workspace = office.business.workspace;
    let pool = office.db.pool().unwrap();
    let open = sqlx::query_scalar!(
        "SELECT id FROM record_options WHERE workspace_id = $1 AND list = 'stage'
            AND means IS NULL AND removed_at IS NULL ORDER BY place",
        workspace,
    );
    let open = open.fetch_all(pool).await.unwrap();
    let to = open[at % open.len()];
    // Whoever takes something back may just now take this one away.
    let newest = sqlx::query_scalar!(
        r#"SELECT (options->0->>'id')::uuid AS "id!" FROM record_changes
        WHERE workspace_id = $1 AND options IS NOT NULL ORDER BY revision DESC LIMIT 1"#,
        workspace,
    );
    let newest = newest.fetch_optional(pool).await.unwrap();
    let into = newest.filter(|id| open.contains(id)).unwrap_or(to);
    let deals = sqlx::query!(
        r#"SELECT id, stage, trashed_at IS NOT NULL AS "trashed!" FROM deals
        WHERE workspace_id = $1 ORDER BY created_at, id LIMIT $2"#,
        workspace,
        i64::try_from(DEALS).unwrap(),
    );
    let deals = deals.fetch_all(pool).await.unwrap();
    let one = &deals[at % DEALS];
    Some(match what {
        What::Advance => {
            let edit = json!([{ "field": "stage", "saw": one.stage, "want": into }]);
            let edit = json!([{ "kind": "deal", "id": one.id, "edit": edit }]);
            ("records/save", saving(edit))
        }
        What::Add => {
            let add = json!({ "name": "new", "stage": into, "contacts": [{ "id": seller }] });
            (
                "records/save",
                saving(json!([{ "kind": "deal", "add": add }])),
            )
        }
        What::Trash => {
            let trash = json!([{ "kind": "deal", "id": one.id, "trash": !one.trashed }]);
            ("records/save", saving(trash))
        }
        What::Remove => {
            let id = Uuid::new_v4();
            let mut more = json!({ "operation_id": id, "list": "stage" });
            // It is a new one if there are too few to remove any.
            if open.len() < 5 {
                more["add"] = json!({ "name": id });
            } else {
                more["id"] = json!(open[(at + 1) % open.len()]);
                more["remove"] = json!({ "to": to });
            }
            ("records/options/change", more)
        }
        What::Erase => {
            let id = Uuid::new_v4();
            let add = json!({ "kind": "contact", "id": id, "add": { "first_name": "gone" } });
            let owner = &office.business.owner;
            office.save(owner, json!([add])).await;
            // Others may change or delete the deal at this moment.
            let link = json!([{ "field": "contacts", "want": { "id": id } }]);
            let link = json!([{ "kind": "deal", "id": one.id, "edit": link }]);
            office.post(owner, "records/save", saving(link)).await;
            let trash = json!([{ "kind": "contact", "id": id, "trash": true }]);
            office.save(owner, trash).await;
            let erase = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
            ("records/erase", erase)
        }
        What::Undo => {
            let last = sqlx::query_scalar!(
                "SELECT mark FROM record_changes WHERE workspace_id = $1 AND options IS NOT NULL
                ORDER BY revision DESC OFFSET $2 LIMIT 1",
                workspace,
                i64::try_from(at % 3).unwrap(),
            );
            let id = last.fetch_optional(pool).await.unwrap()?;
            let undo = json!({ "operation_id": Uuid::new_v4(), "id": id });
            ("records/undo", undo)
        }
    })
}

/// Do one thing after the other, each twice at once and some of them given up on.
async fn write(writer: usize, office: Arc<Office>, seller: Uuid, worked: Arc<Tally>) {
    let who = [&office.business.owner, &office.business.admin][writer % 2];
    for i in 0..MOST_STEPS {
        if i >= STEPS && enough(&worked) {
            break;
        }
        let what = WHATS[(i + writer) % WHATS.len()];
        let at = i * 5 + writer * 3;
        let Some((path, body)) = next(&office, seller, what, at).await else {
            continue;
        };
        let moment = if i.is_multiple_of(4) {
            Duration::from_micros((i as u64 * 97 + writer as u64 * 131) % 2500)
        } else {
            Duration::from_secs(60)
        };
        let (once, again) = tokio::join!(
            timeout(moment, office.post(who, path, body.clone())),
            office.post(who, path, body.clone())
        );
        for (status, answer) in once.into_iter().chain([again]) {
            // Two that wait for each other show here, because PostgreSQL ends one of them.
            let fine = status.is_success() || [404, 409].contains(&status.as_u16());
            assert!(fine, "{what:?}: {status} {answer}");
            let did = status.is_success()
                && match what {
                    What::Remove => answer["option"]["what"] == "removed",
                    What::Undo => answer["options"][0].is_object(),
                    What::Erase => true,
                    _ => answer["revision"].is_i64(),
                };
            *worked.lock().unwrap().entry(what).or_default() += usize::from(did);
        }
    }
}

/// Look at the deals and the stages in one statement, again and again.
async fn read(db: Database, workspace: Uuid, stop: Arc<AtomicBool>) -> usize {
    let mut reads = 0;
    while !stop.load(Relaxed) {
        let seen = sqlx::query!(
            r#"SELECT ARRAY(SELECT d.id FROM deals d JOIN record_options o
                    ON o.workspace_id = $1 AND o.id = d.stage
                    WHERE d.workspace_id = $1 AND o.removed_at IS NOT NULL) AS "nowhere!",
                ARRAY(SELECT d.id FROM deals d WHERE d.workspace_id = $1
                    AND d.stage IS DISTINCT FROM (SELECT s.stage FROM deal_stays s
                        WHERE s.workspace_id = $1 AND s.deal_id = d.id AND s.counts
                        ORDER BY s.number DESC LIMIT 1)) AS "stays!",
                ARRAY(SELECT d.id FROM deals d JOIN changed_records r
                    ON r.workspace_id = $1 AND r.record_id = d.id WHERE d.workspace_id = $1
                    GROUP BY d.id, d.version HAVING d.version <> count(*)) AS "versions!",
                ARRAY(SELECT stage FROM deal_orders WHERE workspace_id = $1 AND cardinality(deals)
                    <> (SELECT count(DISTINCT deal) FROM unnest(deals) deal)) AS "twice!""#,
            workspace,
        );
        let seen = seen.fetch_one(db.pool().unwrap()).await.unwrap();
        for (what, ids) in [
            ("In a stage that was removed", seen.nowhere),
            ("Not where their last stay is", seen.stays),
            ("Changed without a word", seen.versions),
            ("Columns with a deal twice", seen.twice),
        ] {
            assert!(ids.is_empty(), "{what}: {ids:?}");
        }
        reads += 1;
        sleep(Duration::from_millis(1)).await;
    }
    reads
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_deal_is_ever_in_a_stage_that_was_removed() {
    let office = Arc::new(Office::open().await);
    let (owner, workspace) = (&office.business.owner, office.business.workspace);
    let seller = office.add(owner, json!({ "first_name": "start" })).await;
    let add = json!({ "name": "start", "contacts": [{ "id": seller }] });
    let deals = vec![json!({ "kind": "deal", "add": add }); DEALS];
    office.save(owner, deals.into()).await;
    let stop = Arc::new(AtomicBool::new(false));
    let reader = tokio::spawn(read(office.db.clone(), workspace, stop.clone()));
    let worked = Arc::new(Tally::default());
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        let (office, seller) = (office.clone(), seller.parse().unwrap());
        writers.spawn(write(writer, office, seller, worked.clone()));
    }
    writers.join_all().await;
    // It looks once more at what is there now that nobody writes.
    sleep(Duration::from_millis(50)).await;
    stop.store(true, Relaxed);
    let reads = reader.await.unwrap();
    println!("{worked:?}, {reads} looks");
    assert!(reads > WORKED);
    assert!(enough(&worked), "Too few of a kind: {worked:?}");
}
