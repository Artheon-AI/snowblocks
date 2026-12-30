//! Many change, delete, bring back, take back and erase the same few records at once. The history
//! always says what is there, nobody waits for each other, and nothing is taken back twice.
//!
//! After a change to `src/records/save/undo.rs` or `erase.rs`, take away what it changed and watch
//! this fail: the look at whether a change is still in force once its records are held, and that
//! erasing holds the contacts before it removes their company. The second test is for the one order
//! in which erasing holds the changes, and the third for the place where those wait who take back
//! the same change.
use std::fmt::Write as _;

use axum::http::StatusCode;
use uuid::Uuid;

use super::super::accounts::until_waiting;
use super::super::records::{Office, saving};
use super::super::startup::empty;
use super::*;
use crate::platform::{MIGRATOR, operator};

const CONTACTS: usize = 4;
const COMPANIES: usize = 2;
const ADDRESSES: usize = 3;
/// How often each writer does something, and how often each kind has to work out.
const STEPS: usize = 160;
const WORKED: usize = 12;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum What {
    Rename,
    /// A contact gets one of the few addresses, or gives it up.
    Address,
    Delete,
    BringBack,
    /// One of the last changes, whoever made it, and also one that is an undo.
    Undo,
    /// Everything that an agent did in one go, or that another undo took back.
    UndoRun,
    Erase,
}
const WHATS: [What; 11] = [
    What::Rename,
    What::Undo,
    What::Address,
    What::Delete,
    What::UndoRun,
    What::Rename,
    What::BringBack,
    What::Undo,
    What::Address,
    What::BringBack,
    What::Erase,
];

/// The contacts and companies that everybody writes to. An erased one gets a successor.
struct Shared(Mutex<Vec<(&'static str, Uuid)>>);

impl Shared {
    fn one(&self, at: usize) -> (&'static str, Uuid) {
        self.0.lock().unwrap()[at % (CONTACTS + COMPANIES)]
    }
}

/// A new contact is at both companies, so that erasing one gives it the other.
async fn new(office: &Office, shared: &Shared, kind: &'static str) -> Uuid {
    let add = if kind == "company" {
        json!({ "name": "start" })
    } else {
        let all = shared.0.lock().unwrap().clone();
        let companies = all.iter().filter(|(kind, _)| *kind == "company");
        let companies: Vec<_> = companies.map(|(_, id)| json!({ "id": id })).collect();
        json!({ "first_name": "start", "companies": companies })
    };
    let owner = &office.business.owner;
    let mut asked = json!([{ "kind": kind, "add": add }]);
    loop {
        let (status, saved) = office
            .post(owner, "records/save", saving(asked.clone()))
            .await;
        if status == StatusCode::OK {
            return saved["records"][0]["id"].as_str().unwrap().parse().unwrap();
        }
        // One of the companies is in the trash just now.
        assert_eq!(saved["problems"][0]["reason"], "missing", "{saved}");
        asked[0]["add"]["companies"] = json!([]);
    }
}

/// The change or the run that was made so many before the last one.
async fn before(office: &Office, back: usize, runs: bool) -> Option<Uuid> {
    sqlx::query_scalar!(
        r#"SELECT CASE WHEN $3 THEN run ELSE mark END AS "id!" FROM record_changes
        WHERE workspace_id = $1 AND (run IS NOT NULL OR NOT $3)
        ORDER BY revision DESC OFFSET $2 LIMIT 1"#,
        office.business.workspace,
        i64::try_from(back).unwrap(),
        runs,
    )
    .fetch_optional(office.db.pool().unwrap())
    .await
    .unwrap()
}

/// What this one asks for next, from what is there now.
async fn next(
    office: &Office,
    shared: &Shared,
    what: What,
    at: usize,
) -> Option<(&'static str, Value)> {
    let owner = &office.business.owner;
    let (kind, id) = shared.one(at);
    let edit = |field: &str, saw: Value, want: Value| {
        let edit = json!([{ "field": field, "saw": saw, "want": want }]);
        saving(json!([{ "kind": kind, "id": id, "edit": edit }]))
    };
    Some(match what {
        What::Rename => {
            let now = office.read(owner, &id.to_string()).await;
            let field = if kind == "company" {
                "name"
            } else {
                "first_name"
            };
            (
                "records/save",
                edit(field, now[field].clone(), Uuid::new_v4().to_string().into()),
            )
        }
        What::Address if kind == "contact" => {
            let address = json!(format!("shared-{}@x.example", at % ADDRESSES));
            let now = office.read(owner, &id.to_string()).await;
            let has = now["emails"]
                .as_array()
                .is_some_and(|all| all.contains(&address));
            let (saw, want) = if has {
                (address, Value::Null)
            } else {
                (Value::Null, address)
            };
            ("records/save", edit("emails", saw, want))
        }
        What::Address => return None,
        What::Delete | What::BringBack => {
            let trash = what == What::Delete;
            let more = shared.one(at + 1);
            let all = [(kind, id), more]
                .map(|(kind, id)| json!({ "kind": kind, "id": id, "trash": trash }));
            ("records/save", saving(json!(all)))
        }
        What::Undo | What::UndoRun => {
            let id = before(office, at % 7, what == What::UndoRun).await?;
            (
                "records/undo",
                json!({ "operation_id": Uuid::new_v4(), "id": id }),
            )
        }
        What::Erase => {
            let ids: Vec<_> = (0..CONTACTS + COMPANIES)
                .map(|more| shared.one(at + more).1)
                .collect();
            let there = office
                .ok(owner, "records/read", json!({ "ids": ids }))
                .await;
            let there = there["records"].as_array().unwrap().iter();
            let trashed = there.filter(|one| one["trashed_at"].is_string());
            let ids: Vec<_> = trashed.map(|one| one["id"].clone()).take(2).collect();
            if ids.is_empty() {
                return None;
            }
            (
                "records/erase",
                json!({ "operation_id": Uuid::new_v4(), "ids": ids }),
            )
        }
    })
}

/// Do one thing after the other, each twice at once and some of them given up on.
async fn write(writer: usize, office: Arc<Office>, shared: Arc<Shared>) -> HashMap<What, usize> {
    let who = if writer.is_multiple_of(2) {
        &office.business.owner
    } else {
        &office.business.admin
    };
    let mut worked = HashMap::new();
    for i in 0..STEPS {
        let what = WHATS[(i + writer) % WHATS.len()];
        let at = i * 5 + writer * 3;
        let Some((path, mut body)) = next(&office, &shared, what, at).await else {
            continue;
        };
        if path != "records/erase" && writer < 2 {
            body["agent"] = "Helper".into();
        }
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
            // Nobody takes back that something was erased.
            let not_that = path == "records/undo" && answer["error"] == "change_unknown";
            let fine = status == StatusCode::OK || status == StatusCode::CONFLICT || not_that;
            assert!(fine, "{what:?}: {status} {answer}");
            let did = match path {
                "records/undo" => answer["records"].as_i64() > Some(0),
                "records/erase" => status == StatusCode::OK,
                _ => answer["revision"].is_i64(),
            };
            *worked.entry(what).or_default() += usize::from(did);
        }
        if what == What::Erase {
            replace(&office, &shared, &body["ids"]).await;
        }
    }
    worked
}

/// Put a new record in the place of each that is gone.
async fn replace(office: &Office, shared: &Shared, ids: &Value) {
    let asked = json!({ "ids": ids });
    let there = office
        .ok(&office.business.owner, "records/read", asked)
        .await;
    let there: Vec<_> = there["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| &one["id"])
        .collect();
    let gone = ids
        .as_array()
        .unwrap()
        .iter()
        .filter(|id| !there.contains(id));
    for id in gone {
        let same = |(_, one): &(&str, Uuid)| *id == json!(one);
        let place = shared.0.lock().unwrap().iter().position(same);
        let Some(place) = place else { continue };
        let kind = shared.one(place).0;
        let successor = new(office, shared, kind).await;
        shared.0.lock().unwrap()[place].1 = successor;
    }
}

/// Everything at one moment that does not fit together.
async fn wrong(db: &Database, workspace: Uuid) -> String {
    let seen = sqlx::query!(
        r#"WITH told AS (SELECT r.*, c.undoes FROM changed_records r
                JOIN record_changes c USING (workspace_id, revision) WHERE r.workspace_id = $1),
            contact AS (SELECT * FROM contacts WHERE workspace_id = $1),
            company AS (SELECT * FROM companies WHERE workspace_id = $1),
            record AS (SELECT id, version, trashed_at, first_name AS name FROM contact
                UNION ALL SELECT id, version, trashed_at, name FROM company),
            gone AS (SELECT record_id FROM told WHERE what = 'erased'),
            field AS (SELECT t.*, f.* FROM told t, jsonb_to_recordset(t.fields)
                AS f (field text, before text, after text)),
            last AS (SELECT DISTINCT ON (record_id, field, CASE field WHEN 'emails'
                    THEN coalesce(before, after) END) * FROM field
                WHERE field IN ('name', 'first_name', 'emails', 'main_email')
                ORDER BY record_id, field, CASE field WHEN 'emails'
                    THEN coalesce(before, after) END, revision DESC)
        SELECT (SELECT max(revision) - count(*) FROM record_changes WHERE workspace_id = $1)
                AS "revisions!",
            ARRAY(SELECT r.id FROM record r JOIN told t ON t.record_id = r.id
                GROUP BY r.id, r.version HAVING r.version <> count(*)) AS "versions!",
            ARRAY(SELECT concat_ws(' ', l.field, l.after) FROM last l
                JOIN record r ON r.id = l.record_id LEFT JOIN contact c ON c.id = r.id
                WHERE l.after IS DISTINCT FROM CASE l.field WHEN 'main_email' THEN c.main_email
                    WHEN 'emails' THEN (SELECT i.written FROM identities i WHERE i.workspace_id = $1
                        AND i.contact_id = c.id AND i.key = coalesce(l.after, l.before))
                    ELSE r.name END) AS "values!",
            ARRAY(SELECT r.id FROM record r WHERE (r.trashed_at IS NOT NULL) <> ((SELECT t.what
                FROM told t WHERE t.record_id = r.id AND t.what <> 'edited'
                ORDER BY t.revision DESC LIMIT 1) = 'deleted')) AS "trashed!",
            -- Whoever is in the trash holds nothing, and whoever is not holds all.
            ARRAY(SELECT i.record_id FROM identities i JOIN record r ON r.id = i.record_id
                WHERE i.workspace_id = $1 AND i.trashed <> (r.trashed_at IS NOT NULL))
                AS "identities!",
            -- Nobody is left at a company that is gone, or without one that they have.
            ARRAY(SELECT c.id FROM contact c WHERE CASE WHEN c.main_company IS NULL
                THEN EXISTS (SELECT FROM contact_companies l WHERE l.workspace_id = $1
                    AND l.contact_id = c.id)
                ELSE NOT EXISTS (SELECT FROM contact_companies l WHERE l.workspace_id = $1
                    AND l.contact_id = c.id AND l.company_id = c.main_company) END) AS "homeless!",
            -- An undo puts back what the change replaced, and nothing else.
            ARRAY(SELECT u.revision FROM field u WHERE u.undoes IS NOT NULL
                AND u.field IN ('name', 'first_name') AND NOT EXISTS (SELECT FROM field t
                    WHERE t.revision = u.undoes AND t.record_id = u.record_id AND t.field = u.field
                        AND t.after = u.before AND t.before = u.after)) AS "other!",
            ARRAY(SELECT t.record_id FROM told t JOIN gone USING (record_id)
                WHERE t.fields IS NOT NULL AND t.fields <> '[]'
                UNION ALL SELECT k.record_id FROM record_undo_kept k JOIN gone USING (record_id)
                    WHERE k.want IS NOT NULL
                UNION ALL SELECT r.id FROM record r JOIN gone g ON g.record_id = r.id) AS "left!""#,
        workspace,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    let mut wrong = String::new();
    let mut say = |what: &str, all: String, none: bool| {
        if !none {
            writeln!(wrong, "{what}: {all}").unwrap();
        }
    };
    say("revisions", seen.revisions.to_string(), seen.revisions == 0);
    say(
        "values",
        format!("{:?}", seen.values),
        seen.values.is_empty(),
    );
    say(
        "not what was there",
        format!("{:?}", seen.other),
        seen.other.is_empty(),
    );
    for (what, ids) in [
        ("versions", seen.versions),
        ("trashed", seen.trashed),
        ("identities", seen.identities),
        ("main companies", seen.homeless),
        ("left of an erased one", seen.left),
    ] {
        say(what, format!("{ids:?}"), ids.is_empty());
    }
    wrong
}

/// Whether nothing until then took it back for good. `undone` has what each undo took back.
fn in_force(undone: &[(i64, i64)], change: i64, until: i64) -> bool {
    let mut undoes = undone
        .iter()
        .filter(|(by, of)| *of == change && *by < until);
    !undoes.any(|(by, _)| in_force(undone, *by, until))
}

/// Every undo took back something that counted at that moment.
async fn check_undone(db: &Database, workspace: Uuid) {
    let undone = sqlx::query!(
        r#"SELECT revision, undoes AS "undoes!" FROM record_changes
        WHERE workspace_id = $1 AND undoes IS NOT NULL"#,
        workspace,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    let undone: Vec<_> = undone
        .into_iter()
        .map(|row| (row.revision, row.undoes))
        .collect();
    for (by, of) in &undone {
        assert!(
            in_force(&undone, *of, *by),
            "{by} took back {of}, which somebody did before"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whatever_is_taken_back_or_erased_the_history_fits() {
    let (office, side) = tokio::join!(Office::open(), connect());
    let workspace = office.business.workspace;
    // An agent says who it is only in a terminal.
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = ANY($1)",
        &[office.business.owner.account, office.business.admin.account],
    )
    .execute(side.pool().unwrap())
    .await
    .unwrap();
    let shared = Shared(Mutex::new(Vec::new()));
    for at in 0..COMPANIES + CONTACTS {
        let kind = if at < COMPANIES { "company" } else { "contact" };
        let id = new(&office, &shared, kind).await;
        shared.0.lock().unwrap().push((kind, id));
    }
    let (office, shared) = (Arc::new(office), Arc::new(shared));
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        writers.spawn(write(writer, office.clone(), shared.clone()));
    }
    let stop = Arc::new(AtomicBool::new(false));
    let reader = tokio::spawn({
        let stop = stop.clone();
        async move {
            let mut reads = 0;
            while !stop.load(Relaxed) {
                assert_eq!(wrong(&side, workspace).await, "");
                reads += 1;
                sleep(Duration::from_millis(5)).await;
            }
            reads
        }
    });
    let mut worked: HashMap<What, usize> = HashMap::new();
    for did in writers.join_all().await {
        for (what, count) in did {
            *worked.entry(what).or_default() += count;
        }
    }
    stop.store(true, Relaxed);
    let reads = reader.await.unwrap();
    assert_eq!(wrong(&office.db, workspace).await, "");
    check_undone(&office.db, workspace).await;
    println!("{worked:?}, {reads} reads");
    assert!(reads > WRITERS && worked.len() == 7, "{worked:?}");
    assert!(worked.values().all(|count| *count > WORKED), "{worked:?}");
}

/// Let every connection of this server read a table in one way only.
#[expect(clippy::disallowed_methods, reason = "no saved query has a setting")]
async fn reads(server: &Office, how: &str) {
    let pool = server.db.pool().unwrap();
    let mut all = Vec::new();
    for _ in 0..pool.options().get_max_connections() {
        let mut one = pool.acquire().await.unwrap();
        for off in how.split(' ') {
            let set = format!("SET enable_{off} = off");
            sqlx::query(sqlx::AssertSqlSafe(set))
                .execute(&mut *one)
                .await
                .unwrap();
        }
        all.push(one);
    }
}

/// Contacts of one import share its changes. Whoever erases one of them empties these as well. One of the
/// two finds them from the first to the last, and the other one from the last to the first.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "the test decides when the records are free"
)]
async fn those_who_erase_one_import_do_not_wait_for_each_other() {
    let (place, _) = empty(&MIGRATOR).await;
    let office = Office::at(operator(&place).await.unwrap()).await;
    let other = Office::at(operator(&place).await.unwrap()).await;
    let owner = &office.business.owner;
    let add = json!({ "kind": "contact", "add": { "first_name": "0", "companies": [] } });
    let saved = office.save(owner, json!([add, add])).await;
    let ids = [0, 1].map(|at| saved["records"][at]["id"].clone());
    let all = |what: &str, to: Value| {
        let all = ids
            .iter()
            .map(|id| json!({ "kind": "contact", "id": id, what: to }));
        all.collect::<Value>()
    };
    for step in 0..20 {
        let edit = json!([{ "field": "first_name", "saw": step.to_string(),
            "want": (step + 1).to_string() }]);
        office.save(owner, all("edit", edit)).await;
    }
    office.save(owner, all("trash", true.into())).await;

    // A row that is written again stands at the end of its table. Whichever of the two a plan begins
    // with, it then comes to the newest change first.
    let (pool, workspace) = (office.db.pool().unwrap(), office.business.workspace);
    let all = sqlx::query_scalar!(
        "SELECT revision FROM record_changes WHERE workspace_id = $1 ORDER BY revision DESC",
        workspace,
    );
    let there = all.fetch_all(pool).await.unwrap();
    for revision in &there {
        sqlx::query!(
            "WITH records AS (UPDATE changed_records SET what = what
                WHERE workspace_id = $1 AND revision = $2)
            UPDATE record_changes SET at = at WHERE workspace_id = $1 AND revision = $2",
            workspace,
            revision,
        )
        .execute(pool)
        .await
        .unwrap();
    }
    let stand = sqlx::query_scalar!(
        "SELECT revision FROM record_changes WHERE workspace_id = $1 ORDER BY ctid",
        workspace,
    );
    assert_eq!(stand.fetch_all(pool).await.unwrap(), there);
    reads(
        &office,
        "indexscan indexonlyscan bitmapscan nestloop mergejoin",
    )
    .await;
    reads(&other, "seqscan hashagg hashjoin").await;

    // Both have some of them by the time that they come to the one in the middle.
    let mut held = pool.begin().await.unwrap();
    sqlx::query!(
        "SELECT revision FROM record_changes WHERE workspace_id = $1 AND revision = $2 FOR UPDATE",
        workspace,
        there[there.len() / 2],
    )
    .fetch_one(&mut *held)
    .await
    .unwrap();
    let erase = |server, id| {
        let server: &Office = server;
        let body = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
        server.ok(owner, "records/erase", body)
    };
    tokio::join!(erase(&office, &ids[0]), erase(&other, &ids[1]), async {
        until_waiting(&mut held, 2).await;
        held.commit().await.unwrap();
    });
}

/// It goes while two take the same change back, and nothing of the record is left where they could wait
/// for each other.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "the test decides when the records are free"
)]
async fn a_change_of_an_erased_record_is_taken_back_once() {
    // Of one workspace only two write at once on a server.
    let (office, other) = tokio::join!(Office::open(), Office::open());
    let owner = &office.business.owner;
    for _ in 0..10 {
        let id = &office
            .add(owner, json!({ "first_name": "0", "companies": [] }))
            .await;
        let of = |what: &str, to: Value| json!([{ "kind": "contact", "id": id, what: to }]);
        let edit = json!([{ "field": "first_name", "saw": "0", "want": "1" }]);
        let change = &office.save(owner, of("edit", edit)).await["mark"];
        office.save(owner, of("trash", true.into())).await;

        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        sqlx::query!(
            "SELECT revision FROM record_changes WHERE (workspace_id, revision) IN (SELECT
                workspace_id, revision FROM changed_records WHERE record_id = $1) FOR UPDATE",
            id.parse::<Uuid>().unwrap(),
        )
        .fetch_all(&mut *held)
        .await
        .unwrap();
        let undo = async || {
            let body = json!({ "operation_id": Uuid::new_v4(), "id": change });
            let (status, answer) = office.post(owner, "records/undo", body).await;
            // Whoever comes after all of that finds nothing to take back.
            let is_late = answer["error"] == "change_unknown";
            assert!(status == StatusCode::OK || is_late, "{status} {answer}");
            answer["changes"].as_i64().unwrap_or_default()
        };
        let erase = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
        let (_, both) = tokio::join!(other.ok(owner, "records/erase", erase), async {
            until_waiting(&mut held, 1).await;
            let (one, two, ()) = tokio::join!(undo(), undo(), async {
                until_waiting(&mut held, 2).await;
                // The other one waits for the first, which nobody sees from here.
                sleep(Duration::from_millis(50)).await;
                held.commit().await.unwrap();
            });
            [one, two]
        });
        assert_eq!(both.iter().sum::<i64>(), 1, "{both:?}");
    }
}
