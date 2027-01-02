//! The same for records, which many save at once instead of taking turns.
//!
//! After a change to `src/records/save.rs` or a step in `save/`, take away what it changed and
//! watch this fail: the locks on the session, the membership, the records and the operation, the
//! statement that looks again after the wait, the comparison with what was seen, the order of the
//! addresses, that companies are locked before contacts, that whoever looks for a new name is alone,
//! that a deal gets its stay in the save that moves it, and that whoever puts a column in order holds it.
//! Erasing somebody beside those who sell to them is in `native_blocks/deals/erased.rs`, because here
//! nobody may lose what they saved.
use uuid::Uuid;

use super::*;
use crate::native_blocks::crm::KINDS;
use crate::records::{SaveRecords, Saved, Unsaved, save};

/// Everybody writes to these few contacts, companies and deals, and wants these few addresses for them.
const CONTACTS: usize = 4;
const COMPANIES: usize = 3;
const DEALS: usize = 2;
const ADDRESSES: usize = 6;

/// All but `Want`.
const WHAT_IS_SAVED: usize = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum What {
    Add,
    /// No two of these fit together, so one that missed another is refused.
    Rename,
    RenameAll,
    /// An address goes from whoever has it to somebody else.
    Move,
    /// A new one that wants several addresses which the others have. It holds no contact, so only
    /// the order of the addresses keeps two of these from waiting for each other. It is always
    /// refused in the end, or it would keep them.
    Want,
    /// A new contact of a company that nobody has yet. Others add theirs at the same moment, and
    /// all of them get one company.
    Bring,
    /// A new contact of a company that is named and not there yet. Others name the same one at the
    /// same moment, and all of them get one company.
    Name,
    /// Two companies get another name, and two contacts leave one of them or join it.
    Join,
    /// Two deals go to another stage, each to a place beside the other one.
    Advance,
    /// Three cards of the first stage get another place in it.
    Arrange,
    /// A new deal with a company that is named and not there yet, as in `Name`.
    Sell,
}
const WHATS: [What; 14] = [
    What::Rename,
    What::Bring,
    What::Name,
    What::Move,
    What::Join,
    What::Advance,
    What::Sell,
    What::RenameAll,
    What::Name,
    What::Bring,
    What::Add,
    What::Move,
    What::Arrange,
    What::Want,
];

pub(in crate::database_tests) struct Order {
    id: String,
    what: What,
    records: Value,
}

/// What everybody writes to.
pub(in crate::database_tests) struct Shared {
    contacts: Vec<Uuid>,
    companies: Vec<Uuid>,
    deals: Vec<Uuid>,
}

fn edit(contact: Uuid, edits: &Value) -> Value {
    json!({ "kind": "contact", "id": contact.to_string(), "edit": edits })
}

/// Other names for two companies, and the way in or out of the first one for two contacts.
async fn joins(db: &Database, workspace: Uuid, shared: &Shared, at: usize, id: &str) -> Vec<Value> {
    let company = shared.companies[at % COMPANIES];
    let names = sqlx::query!(
        "SELECT id, name FROM companies WHERE workspace_id = $1 AND id = ANY($2)",
        workspace,
        &[company, shared.companies[(at + 1) % COMPANIES]],
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    let mut records: Vec<_> = names
        .iter()
        .map(|one| {
            json!({ "kind": "company", "id": one.id, "edit": [
                { "field": "name", "saw": one.name, "want": id },
            ] })
        })
        .collect();
    for contact in [at % CONTACTS, (at + 1) % CONTACTS].map(|at| shared.contacts[at]) {
        let there = sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT FROM contact_companies WHERE workspace_id = $1
                AND contact_id = $2 AND company_id = $3) AS "there!""#,
            workspace,
            contact,
            company,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        let link = json!({ "id": company });
        records.push(edit(
            contact,
            &if there {
                json!([{ "field": "companies", "saw": link }])
            } else {
                json!([{ "field": "companies", "want": link }])
            },
        ));
    }
    records
}

/// The next stage for each of the deals, and the first one after the last.
async fn advances(db: &Database, workspace: Uuid, shared: &Shared) -> Vec<Value> {
    let deals = sqlx::query!(
        r#"SELECT d.id, d.stage, (SELECT o.id FROM record_options o, record_options was
            WHERE o.workspace_id = $1 AND o.list = 'stage' AND o.means IS NULL
                AND was.workspace_id = $1 AND was.id = d.stage
            ORDER BY o.place <= was.place, o.place LIMIT 1) AS "next!"
        FROM deals d WHERE d.workspace_id = $1 AND d.id = ANY($2)"#,
        workspace,
        &shared.deals,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    let deals = deals.iter().map(|one| {
        json!({ "kind": "deal", "id": one.id, "edit": [
            { "field": "stage", "saw": one.stage, "want": one.next },
        ], "place": { "above": shared.deals.iter().find(|other| **other != one.id) } })
    });
    deals.collect()
}

/// Three cards of the fullest column, each below another one.
async fn arranges(db: &Database, workspace: Uuid) -> Vec<Value> {
    let cards = sqlx::query_scalar!(
        "SELECT id FROM deals WHERE workspace_id = $1 AND stage = (SELECT stage FROM deals
            WHERE workspace_id = $1 GROUP BY stage ORDER BY count(*) DESC LIMIT 1)
        ORDER BY random() LIMIT 4",
        workspace,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap();
    let cards = cards.windows(2);
    let cards =
        cards.map(|two| json!({ "kind": "deal", "id": two[0], "place": { "below": two[1] } }));
    cards.collect()
}

impl Order {
    /// Look at what is there now and ask for a change to it. Others may be faster.
    pub(in crate::database_tests) async fn next(
        db: &Database,
        workspace: Uuid,
        shared: &Shared,
        at: usize,
        id: String,
    ) -> Self {
        let now = sqlx::query!(
            "SELECT c.id, c.first_name, c.last_name,
                ARRAY(SELECT i.key FROM identities i
                    WHERE i.workspace_id = c.workspace_id AND i.contact_id = c.id) AS keys
            FROM contacts c WHERE c.workspace_id = $1 AND c.id = ANY($2)",
            workspace,
            &shared.contacts,
        )
        .fetch_all(db.pool().unwrap())
        .await
        .unwrap();
        let what = WHATS[at % WHATS.len()];
        let wanted = |at: usize| format!("shared-{}@x.example", at % ADDRESSES);
        let address = wanted(at);
        let mut records = match what {
            What::Add => vec![json!({ "kind": "contact", "add": {
                "first_name": id, "emails": [format!("{id}@x.example")], "companies": [],
            } })],
            What::Rename => vec![edit(
                now[0].id,
                &json!([{ "field": "first_name", "saw": now[0].first_name, "want": id }]),
            )],
            What::RenameAll => now
                .iter()
                .map(|one| {
                    let last = json!({ "field": "last_name", "saw": one.last_name, "want": id });
                    edit(one.id, &json!([last]))
                })
                .collect(),
            What::Move => {
                let has = |keys: &Option<Vec<String>>| {
                    keys.as_ref().is_some_and(|keys| keys.contains(&address))
                };
                let holder = now.iter().position(|one| has(&one.keys));
                let to = holder.map_or(at, |holder| holder + 1 + at % (CONTACTS - 1)) % CONTACTS;
                let wants = json!([{ "field": "emails", "want": address }]);
                let mut records = vec![edit(now[to].id, &wants)];
                records.extend(holder.map(|holder| {
                    let gone = json!([{ "field": "emails", "saw": address }]);
                    edit(now[holder].id, &gone)
                }));
                records
            }
            What::Want => {
                let emails: Vec<_> = (0..ADDRESSES / 2).map(|more| wanted(at + more)).collect();
                vec![json!({ "kind": "contact", "add": { "shoe_size": 38, "emails": emails } })]
            }
            What::Bring => vec![json!({ "kind": "contact", "add": {
                "first_name": id, "emails": [format!("{id}@new-{}.example", at / WHATS.len())],
            } })],
            What::Name => vec![json!({ "kind": "contact", "add": {
                "first_name": id, "companies": [{ "new": format!("Firm {}", at / WHATS.len()) }],
            } })],
            What::Join => joins(db, workspace, shared, at, &id).await,
            What::Advance => advances(db, workspace, shared).await,
            What::Arrange => arranges(db, workspace).await,
            What::Sell => vec![json!({ "kind": "deal", "add": {
                "name": id, "company": { "new": format!("Firm {}", at / WHATS.len()) },
            } })],
        };
        // No two in the same order.
        let by = at % records.len().max(1);
        records.rotate_left(by);
        if at.is_multiple_of(2) {
            records.reverse();
        }
        Self {
            id,
            what,
            records: records.into(),
        }
    }

    pub(in crate::database_tests) async fn send(
        &self,
        db: &Database,
        who: &Person,
    ) -> Result<Saved, Unsaved> {
        let body = json!({ "operation_id": self.id, "records": self.records });
        let request: SaveRecords = who.asks(body);
        save(
            &crate::uploads::Store::default(),
            db,
            KINDS,
            request,
            &who.token,
            &who.context.workspace_id,
        )
        .await
    }
}

struct Office {
    business: Business,
    shared: Shared,
}

/// The contacts, companies and deals that everybody writes to.
pub(in crate::database_tests) async fn shared(db: &Database, owner: &Person) -> Shared {
    let add = json!({ "kind": "contact", "add": { "first_name": "start", "last_name": "start" } });
    let company = json!({ "kind": "company", "add": { "name": "start" } });
    let mut records = vec![add; CONTACTS];
    records.extend(vec![company; COMPANIES]);
    let seller = Uuid::new_v4();
    let about = json!({ "name": "start", "contacts": [{ "id": seller }] });
    records.extend(vec![json!({ "kind": "deal", "add": about }); DEALS]);
    records.push(json!({ "kind": "contact", "id": seller, "add": { "first_name": "start" } }));
    let start = Order {
        id: "start".to_owned(),
        what: What::Add,
        records: records.into(),
    };
    let saved = start.send(db, owner).await.unwrap();
    let mut all = saved.records.iter().map(|one| one.id);
    Shared {
        contacts: all.by_ref().take(CONTACTS).collect(),
        companies: all.by_ref().take(COMPANIES).collect(),
        deals: all.take(DEALS).collect(),
    }
}

impl Office {
    async fn open(db: &Database) -> Self {
        let business = Business::start(db).await;
        Self {
            shared: shared(db, &business.owner).await,
            business,
        }
    }

    async fn saved_by_admin(&self, db: &Database) -> i64 {
        sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM record_changes
            WHERE workspace_id = $1 AND account_id = $2"#,
            self.business.workspace,
            self.business.admin.account,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap()
    }
}

type Told = (Order, Vec<Saved>);

/// What was saved and cut off so far.
#[derive(Default)]
struct Tally {
    saved: Mutex<HashMap<What, usize>>,
    cut_off: AtomicUsize,
}

/// A lot of each.
fn enough(saved: &HashMap<What, usize>) -> bool {
    saved.len() == WHAT_IS_SAVED && saved.values().all(|count| *count > OF_EACH)
}

/// Send each save twice at once, and give up on some of them at some moment.
async fn write(
    writer: usize,
    office: Arc<Office>,
    db: Database,
    stop: Arc<AtomicBool>,
    tally: Arc<Tally>,
) -> Vec<Told> {
    let who = if writer.is_multiple_of(3) {
        &office.business.owner
    } else {
        &office.business.admin
    };
    let mut wrote = Vec::new();
    for i in 0.. {
        if stop.load(Relaxed) {
            break;
        }
        let order = Order::next(
            &db,
            office.business.workspace,
            &office.shared,
            i + writer,
            format!("{writer}-{i}"),
        )
        .await;
        let moment = if i.is_multiple_of(4) {
            Duration::from_micros((i as u64 * 97 + writer as u64 * 131) % 2500)
        } else {
            Duration::from_secs(60)
        };
        let (once, again) =
            tokio::join!(timeout(moment, order.send(&db, who)), order.send(&db, who));
        if once.is_err() {
            tally.cut_off.fetch_add(1, Relaxed);
        }
        let answers: Vec<_> = once.into_iter().chain([again]).collect();
        // Two that wait for each other show here, because PostgreSQL ends one of them.
        let failed = |one: &&Result<Saved, Unsaved>| {
            matches!(one, Err(Unsaved::Failed(failure))
                if !matches!(failure, Failure::Unauthorized | Failure::Forbidden))
        };
        assert_eq!(answers.iter().find(failed), None, "{:?}", order.what);
        // What did not fit the first time can fit the second time only for an address.
        // Whoever finds a deal where they want it saves nothing, and it can move on before the repeat.
        let saved =
            |one: &Result<Saved, Unsaved>| matches!(one, Ok(saved) if saved.revision.is_some());
        let was_saved = answers.iter().any(saved);
        if was_saved && order.what != What::Want {
            let mut saved = tally.saved.lock().unwrap();
            *saved.entry(order.what).or_default() += 1;
        }
        if order.what != What::Move && was_saved {
            let refused = |one: &&Result<Saved, Unsaved>| matches!(one, Err(Unsaved::Refused(_)));
            assert_eq!(answers.iter().find(refused), None, "The repeat was refused");
        }
        wrote.push((order, answers.into_iter().flatten().collect()));
    }
    wrote
}

/// A deal is in the stage of its last stay, and has one for each time that it moved.
async fn deals_fit(db: &Database, workspace: Uuid) {
    let wrong = sqlx::query_scalar!(
        "SELECT d.id FROM deals d WHERE d.workspace_id = $1 AND NOT EXISTS (SELECT
            FROM deal_stays s WHERE s.workspace_id = $1 AND s.deal_id = d.id
            HAVING (array_agg(s.stage ORDER BY s.number DESC))[1] = d.stage
                AND count(*) = d.version)",
        workspace,
    );
    let wrong = wrong.fetch_all(db.pool().unwrap()).await.unwrap();
    assert!(wrong.is_empty(), "Stays: {wrong:?}");
    let twice = sqlx::query_scalar!(
        "SELECT stage FROM deal_orders WHERE workspace_id = $1
            AND cardinality(deals) <> (SELECT count(DISTINCT deal) FROM unnest(deals) deal)",
        workspace,
    );
    let twice = twice.fetch_all(db.pool().unwrap()).await.unwrap();
    assert!(twice.is_empty(), "A deal is in an order twice: {twice:?}");
}

/// Look at the records and their history in one statement, again and again.
async fn read(db: Database, office: Arc<Office>, stop: Arc<AtomicBool>) -> usize {
    let mut reads = 0;
    while !stop.load(Relaxed) {
        let seen = sqlx::query!(
            r#"WITH told AS (SELECT * FROM changed_records WHERE workspace_id = $1),
                -- The last change to each field. An address is a field of its own.
                last AS (SELECT DISTINCT ON (record_id, field, key) *
                    FROM (SELECT t.record_id, t.revision, f.*, CASE f.field WHEN 'emails'
                            THEN coalesce(f.before, f.after) WHEN 'companies'
                            THEN coalesce(f.before, f.after)::jsonb->>'id' ELSE '' END AS key
                        FROM told t, jsonb_to_recordset(t.fields)
                            AS f (field text, before text, after text)) each
                    ORDER BY record_id, field, key, revision DESC),
                contact AS (SELECT * FROM contacts WHERE workspace_id = $1),
                company AS (SELECT * FROM companies WHERE workspace_id = $1),
                deal AS (SELECT * FROM deals WHERE workspace_id = $1),
                link AS (SELECT * FROM contact_companies WHERE workspace_id = $1),
                address AS (SELECT * FROM identities WHERE workspace_id = $1)
            SELECT (SELECT revision FROM record_revisions WHERE workspace_id = $1) AS "revision!",
                (SELECT count(*) FROM record_changes WHERE workspace_id = $1) AS "changes!",
                (SELECT max(revision) FROM record_changes WHERE workspace_id = $1) AS "last!",
                (SELECT count(*) FROM contact) + (SELECT count(*) FROM company)
                    + (SELECT count(*) FROM deal) AS "records!",
                (SELECT count(*) FROM told WHERE what = 'added') AS "added!",
                ARRAY(SELECT c.id FROM (SELECT id, version FROM contact
                        UNION ALL SELECT id, version FROM company
                        UNION ALL SELECT id, version FROM deal) c
                    JOIN told t ON t.record_id = c.id
                    GROUP BY c.id, c.version HAVING c.version <> count(*)) AS "versions!",
                ARRAY(SELECT concat_ws(' ', last.field, last.key, last.after)
                    FROM last LEFT JOIN contact c ON c.id = last.record_id
                    LEFT JOIN company o ON o.id = last.record_id
                    LEFT JOIN deal d ON d.id = last.record_id
                    WHERE last.after IS DISTINCT FROM CASE last.field
                        WHEN 'name' THEN o.name
                        WHEN 'stage' THEN d.stage::text
                        WHEN 'main_company' THEN c.main_company::text
                        WHEN 'companies' THEN (SELECT jsonb_build_object('id', l.company_id)::text
                            FROM link l WHERE l.contact_id = c.id AND l.company_id::text = last.key)
                        WHEN 'first_name' THEN c.first_name
                        WHEN 'last_name' THEN c.last_name
                        WHEN 'main_email' THEN c.main_email
                        ELSE (SELECT a.written FROM address a
                            WHERE a.key = last.key AND a.contact_id = c.id) END) AS "values!",
                -- The main address is one of those that the contact has.
                ARRAY(SELECT c.id FROM contact c WHERE c.main_email IS DISTINCT FROM
                    (SELECT max(a.key) FILTER (WHERE a.key = c.main_email OR c.main_email IS NULL)
                        FROM address a WHERE a.contact_id = c.id)) AS "main!",
                ARRAY(SELECT c.id FROM contact c WHERE c.main_company IS NULL
                    AND EXISTS (SELECT FROM link l WHERE l.contact_id = c.id)
                    OR c.main_company IS NOT NULL AND NOT EXISTS (SELECT FROM link l
                        WHERE l.contact_id = c.id AND l.company_id = c.main_company))
                    AS "main_company!",
                -- Whoever has an address at a new company is linked to the one that has its domain.
                ARRAY(SELECT c.id FROM contact c WHERE c.main_email LIKE '%@new-%' AND NOT EXISTS
                    (SELECT FROM link l JOIN address a ON a.company_id = l.company_id
                        WHERE l.contact_id = c.id AND a.type = 'domain'
                            AND a.key = split_part(c.main_email, '@', 2))) AS "strangers!",
                -- Whoever was added with the name of a company is there, and each name is there once.
                ARRAY(SELECT name FROM company WHERE name LIKE 'Firm %'
                    GROUP BY name HAVING count(*) > 1) AS "twins!",
                -- Each of them was brought along once, and nobody has a domain that no company got.
                (SELECT count(*) FROM company WHERE name NOT LIKE 'Firm %') - (SELECT count(*)
                    FROM address WHERE type = 'domain') AS "nameless!""#,
            office.business.workspace,
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap();
        let at = seen.revision;
        assert_eq!([seen.changes, seen.last], [at; 2], "History at {at}");
        assert_eq!(seen.records, seen.added, "Records at {at}");
        assert!(
            seen.versions.is_empty(),
            "Versions at {at}: {:?}",
            seen.versions
        );
        assert!(seen.values.is_empty(), "Values at {at}: {:?}", seen.values);
        assert!(
            seen.main.is_empty(),
            "Main addresses at {at}: {:?}",
            seen.main
        );
        assert!(seen.main_company.is_empty(), "Main companies at {at}");
        assert!(seen.strangers.is_empty(), "Without their company at {at}");
        assert!(seen.twins.is_empty(), "Twice at {at}: {:?}", seen.twins);
        assert_eq!(
            usize::try_from(seen.nameless).unwrap(),
            COMPANIES,
            "Companies at {at}"
        );
        deals_fit(&db, office.business.workspace).await;
        reads += 1;
        sleep(Duration::from_millis(1)).await;
    }
    reads
}

/// The saves that only put a column in order. They are in no history.
async fn only_arranged(db: &Database, workspace: Uuid) -> Vec<(String, i64)> {
    let all = sqlx::query!(
        "SELECT operation_id, revision FROM record_changes
        WHERE workspace_id = $1 AND only_arranged",
        workspace,
    );
    let all = all.fetch_all(db.pool().unwrap()).await.unwrap().into_iter();
    all.map(|one| (one.operation_id, one.revision)).collect()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_change_to_a_record_is_lost_or_saved_after_access_ended() {
    let (db, more, side) = tokio::join!(connect(), connect(), connect());
    let office = Arc::new(Office::open(&side).await);
    let stop = Arc::new(AtomicBool::new(false));
    let tally = Arc::new(Tally::default());
    let mut writers = JoinSet::new();
    for writer in 0..WRITERS {
        writers.spawn(write(
            writer,
            office.clone(),
            if writer.is_multiple_of(2) { &db } else { &more }.clone(),
            stop.clone(),
            tally.clone(),
        ));
    }
    let reader = tokio::spawn(read(side.clone(), office.clone(), stop.clone()));
    let mut late: HashMap<Ending, i64> = HashMap::new();
    for (round, how) in ENDINGS.into_iter().cycle().take(MOST_ROUNDS).enumerate() {
        if round >= ROUNDS && enough(&tally.saved.lock().unwrap()) {
            break;
        }
        sleep(Duration::from_millis(15)).await;
        end(&side, &office.business, how).await;
        let saved = office.saved_by_admin(&side).await;
        // Long enough for everything that was on its way.
        sleep(Duration::from_millis(12)).await;
        *late.entry(how).or_default() += office.saved_by_admin(&side).await - saved;
        let_back_in(&side, &office.business.admin).await;
    }
    stop.store(true, Relaxed);
    let wrote: Vec<Told> = writers.join_all().await.into_iter().flatten().collect();
    assert!(reader.await.unwrap() > ROUNDS);
    late.retain(|_, count| *count != 0);
    assert!(late.is_empty(), "Saved after access ended: {late:?}");

    // Each change was made from what the one before it left, and from what its writer saw.
    let orders: HashMap<_, _> = wrote.iter().map(|(order, _)| (&*order.id, order)).collect();
    let history = sqlx::query!(
        r#"SELECT c.operation_id, c.revision, r.place, r.record_id, r.fields
        FROM record_changes c JOIN changed_records r USING (workspace_id, revision)
        WHERE c.workspace_id = $1 ORDER BY c.revision, r.place"#,
        office.business.workspace,
    )
    .fetch_all(side.pool().unwrap())
    .await
    .unwrap();
    let mut saved: HashMap<String, i64> = HashMap::new();
    let mut now: HashMap<(Uuid, String), Value> = HashMap::new();
    for change in history {
        let asked = orders.get(&*change.operation_id).map(|order| {
            let place = usize::try_from(change.place).unwrap();
            // What a new contact brought along stands behind it.
            order.records.get(place)?["edit"].as_array().cloned()
        });
        let asked = asked.flatten().unwrap_or_default();
        for field in change.fields.iter().flat_map(|all| all.as_array().unwrap()) {
            let name = field["field"].as_str().unwrap();
            let single = !["emails", "companies"].contains(&name);
            if single {
                let before =
                    now.insert((change.record_id, name.to_owned()), field["after"].clone());
                let before = before.unwrap_or_else(|| field["before"].clone());
                assert_eq!(field["before"], before, "A change to {name} was lost");
            }
            let saw = asked.iter().find(|edit| single && edit["field"] == name);
            if let Some(edit) = saw {
                assert_eq!(
                    edit["saw"], field["before"],
                    "{name} was not what its writer saw"
                );
            }
        }
        saved.insert(change.operation_id, change.revision);
    }
    saved.extend(only_arranged(&side, office.business.workspace).await);
    let mut whats: HashMap<What, usize> = HashMap::new();
    let mut answers = 0;
    for (order, told) in &wrote {
        // A save that changed nothing left nothing, so its repeat is judged anew.
        let told: Vec<_> = told.iter().filter(|one| one.revision.is_some()).collect();
        assert!(
            told.windows(2).all(|two| two[0] == two[1]),
            "Two answers to {}",
            order.id
        );
        for one in &told {
            assert_eq!(one.revision.as_ref(), saved.get(&order.id), "{}", order.id);
        }
        answers += told.len();
        if order.what != What::Want {
            *whats.entry(order.what).or_default() += usize::from(saved.contains_key(&order.id));
        }
    }
    let cut_off = tally.cut_off.load(Relaxed);
    println!(
        "{} saved ({whats:?}), {answers} answers, {cut_off} cut off",
        saved.len()
    );
    // It was a race: a lot of each was saved, repeated and cut off.
    assert!(enough(&whats), "Too few of a kind: {whats:?}");
    assert!(answers > saved.len() && cut_off > WRITERS);
}
