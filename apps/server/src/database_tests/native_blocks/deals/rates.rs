//! Other currencies, what the bank and a person say that they are worth, and what becomes of both
//! when the workspace gets another one.
//!
//! The rates of the bank belong to the whole instance. So whatever asks it has a database of its
//! own, and no other test has a rate that nobody typed.
use std::sync::atomic::{AtomicU16, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::{HeaderName, StatusCode};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use super::super::super::actions::joins;
use super::super::super::names::mark;
use super::super::super::records::{Office, saving};
use super::super::super::settings::context;
use super::super::super::{Business, Person, connect};
use super::endings::Sales;
use super::{company, undo};
use crate::bank::Bank;
use crate::config::ServerConfig;
use crate::native_blocks::crm::{self, go_round};
use crate::platform::{Database, secret};

/// A bank that says what a test wants. It counts who asks.
pub(super) struct MadeUp {
    address: String,
    says: Arc<Mutex<String>>,
    status: Arc<AtomicU16>,
    asked: Arc<AtomicU32>,
}

impl MadeUp {
    pub(super) async fn open() -> Self {
        let this = Self {
            address: String::new(),
            says: Arc::default(),
            status: Arc::new(AtomicU16::new(200)),
            asked: Arc::default(),
        };
        let (says, status, asked) = (this.says.clone(), this.status.clone(), this.asked.clone());
        let app = axum::Router::new().fallback(move |request: axum::extract::Request| {
            // Nothing in it is about whoever asks.
            let mut said: Vec<_> = request.headers().keys().map(HeaderName::as_str).collect();
            said.sort_unstable();
            assert_eq!(said, ["accept", "host", "user-agent"]);
            assert_eq!(request.headers()["user-agent"], "snowblocks");
            assert_eq!(
                (request.method().as_str(), request.uri().path()),
                ("GET", "/rates.xml")
            );
            assert!(request.uri().query().is_none());
            asked.fetch_add(1, Ordering::Relaxed);
            let status = StatusCode::from_u16(status.load(Ordering::Relaxed)).unwrap();
            let says = says.lock().unwrap().clone();
            std::future::ready((status, says))
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}/rates.xml", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self { address, ..this }
    }

    pub(super) fn publishes(&self, day: &str, rates: &[(&str, &str)]) {
        let rates = rates.iter();
        let rates: Vec<_> = rates
            .map(|(currency, rate)| format!("<Cube currency='{currency}' rate='{rate}'/>"))
            .collect();
        let rates = rates.concat();
        self.says(&format!(
            "<Envelope><Cube><Cube time='{day}'>{rates}</Cube></Cube></Envelope>"
        ));
    }

    fn says(&self, text: &str) {
        text.clone_into(&mut self.says.lock().unwrap());
    }

    pub(super) fn asked(&self) -> u32 {
        self.asked.load(Ordering::Relaxed)
    }

    pub(super) fn bank(&self) -> Bank {
        at(&self.address)
    }
}

pub(super) fn at(address: &str) -> Bank {
    let config =
        ServerConfig::from_vars(|key| (key == "SNOWBLOCKS_RATES").then(|| address.to_owned()));
    Bank::new(&config.unwrap())
}

async fn settings(office: &Office, who: &Person) -> Value {
    let found = crm::settings(&office.db, &at("off"), context(who), &who.token).await;
    serde_json::to_value(found.unwrap()).unwrap()
}

/// The other currencies, each as its code, its rate and who says so.
async fn others(office: &Office) -> Value {
    let found = settings(office, &office.business.owner).await;
    let all = found["currencies"].as_array().unwrap().iter();
    all.map(|one| json!([one["currency"], one["rate"], one["typed"]]))
        .collect()
}

async fn set(
    office: &Office,
    who: &Person,
    currency: &str,
    from: &str,
    to: &str,
) -> (StatusCode, Value) {
    let wish = json!({ "currency": { "currency": currency, "from": from, "to": to } });
    office.post(who, "crm/settings/change", wish).await
}

pub(super) async fn sets(office: &Office, currency: &str, from: &str, to: &str) {
    let (status, answer) = set(office, &office.business.owner, currency, from, to).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{currency} {to}: {answer}");
}

/// The workspace gets another currency.
async fn moves(office: &Office, from: &str, to: &str) -> (StatusCode, Value) {
    let both = |currency: &str| json!({ "time_zone": "UTC", "currency": currency });
    let wish = json!({ "from": both(from), "to": both(to) });
    office.post(&office.business.owner, "settings", wish).await
}

pub(super) async fn moved(office: &Office, from: &str, to: &str) {
    let (status, answer) = moves(office, from, to).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{from} to {to}: {answer}");
}

fn deal(once: &str, currency: &str) -> Value {
    json!({ "kind": "deal", "add": { "company": { "new": "Berg" },
        "value": { "once": once, "currency": currency } } })
}

/// Save a deal and give its ID.
pub(super) async fn adds(office: &Office, once: &str, currency: &str) -> String {
    let saved = office.save(&office.business.owner, json!([deal(once, currency)]));
    saved.await["records"][0]["id"].as_str().unwrap().to_owned()
}

/// What all deals are worth together, and how many have no rate.
pub(super) async fn sums(office: &Office) -> (String, i64) {
    let sums = listed(office).await["sums"].take();
    (
        sums["total"].as_str().unwrap().to_owned(),
        sums["without_rate"].as_i64().unwrap(),
    )
}

pub(super) async fn listed(office: &Office) -> Value {
    let asked = json!({ "kind": "deal", "worth": true });
    office
        .ok(&office.business.owner, "records/list", asked)
        .await
}

/// Close a deal at this rate.
async fn close(office: &Office, id: &str, rate: &str, to: &str) {
    sqlx::query!(
        "UPDATE deals SET closed = '2026-11-20', rate = $2::text::numeric, rate_to = $3,
            rate_of = '2026-11-20', rate_by = CASE WHEN currency <> $3 THEN 'bank' END
        WHERE id = $1::text::uuid",
        id,
        rate,
        to,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

pub(super) async fn asks(db: &Database, bank: &Bank) {
    go_round(db, bank).await;
}

/// As if the server had asked and got its last answer so long ago.
pub(super) async fn wait(db: &Database, asked: &str, answered: &str) {
    sqlx::query!(
        "UPDATE installation SET rates_asked_at = clock_timestamp() - $1::text::interval,
            rates_answered_at = CASE WHEN rates_answered_at IS NOT NULL
                THEN clock_timestamp() - $2::text::interval END",
        asked,
        answered,
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

pub(super) async fn day(db: &Database, ago: i32) -> String {
    sqlx::query_scalar!(
        r#"SELECT day((now() AT TIME ZONE 'Europe/Berlin')::date - $1::integer) AS "day!""#,
        ago
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_bank_is_asked_once_it_published_and_each_hour_until_it_answers() {
    let office = Office::open().await;
    // In December Berlin is an hour before UTC, so the bank publishes at 15:15, and in July at 14:15.
    // Each line has now, the last ask, the last answer, and the last day that the bank gave.
    for (line, due) in [
        ("12-15 10:00 | | |", true),
        ("12-15 10:00 | 12-15 09:10 | |", false),
        ("12-15 10:00 | 12-15 08:50 | |", true),
        // On Tuesday it has Monday until the bank published again.
        ("12-15 15:00 | 12-14 15:20 | 12-14 15:20 | 12-14", false),
        ("12-15 15:20 | 12-14 15:20 | 12-14 15:20 | 12-14", true),
        // It was late, so it is asked again each hour of that day.
        ("12-15 16:00 | 12-15 15:20 | 12-15 15:20 | 12-14", false),
        ("12-15 16:30 | 12-15 15:20 | 12-15 15:20 | 12-14", true),
        ("12-15 16:30 | 12-15 15:20 | 12-15 15:20 | 12-15", false),
        // The day after a holiday nobody expects that day any more.
        ("12-16 10:00 | 12-15 22:50 | 12-15 22:50 | 12-14", false),
        // A failure is tried again each hour, also at night and on a Sunday.
        ("12-20 03:00 | 12-20 01:50 | 12-17 15:20 | 12-17", true),
        ("12-20 03:00 | 12-20 02:10 | 12-17 15:20 | 12-17", false),
        // Between Friday and Monday afternoon there is nothing new.
        ("12-19 18:00 | 12-18 15:20 | 12-18 15:20 | 12-18", false),
        ("12-21 15:00 | 12-18 15:20 | 12-18 15:20 | 12-18", false),
        ("12-21 15:20 | 12-18 15:20 | 12-18 15:20 | 12-18", true),
        ("07-14 14:10 | 07-13 14:20 | 07-13 14:20 | 07-13", false),
        ("07-14 14:20 | 07-13 14:20 | 07-13 14:20 | 07-13", true),
    ] {
        let times: Vec<_> = line.split('|').map(str::trim).collect();
        let time = |at: usize| (!times[at].is_empty()).then(|| format!("2026-{} UTC", times[at]));
        let day = (!times[3].is_empty()).then(|| format!("2026-{}", times[3]));
        let found = sqlx::query_scalar!(
            r#"SELECT rates_are_due($1::text::timestamptz, $2::text::timestamptz,
                $3::text::timestamptz, $4::text::date) AS "due!""#,
            time(0),
            time(1),
            time(2),
            day,
        )
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(found, due, "{line}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_bank_says_what_a_currency_is_worth_and_what_it_said_stays() {
    let office = Office::alone().await;
    let (db, made_up) = (&office.db, MadeUp::open().await);
    let bank = made_up.bank();
    let (before, friday) = (day(db, 6).await, day(db, 1).await);
    made_up.publishes(&before, &[("USD", "1.25"), ("GBP", "0.8"), ("XQQ", "3")]);

    // Nobody needs a rate, so nobody asks.
    asks(db, &bank).await;
    assert_eq!(made_up.asked(), 0);

    sets(&office, "GBP", "none", "daily").await;
    let id = adds(&office, "100", "GBP").await;
    adds(&office, "50", "EUR").await;
    assert_eq!(others(&office).await, json!([["GBP", null, false]]));
    assert_eq!(sums(&office).await, ("50".to_owned(), 1));
    // Two rounds at once are one.
    tokio::join!(asks(db, &bank), asks(db, &bank));
    assert_eq!(made_up.asked(), 1);
    let found = settings(&office, &office.business.owner).await;
    let expected =
        json!({ "currency": "GBP", "rate": "1.25", "typed": false, "day": before, "old": true });
    assert_eq!(found["currencies"], json!([expected]));
    assert_eq!(sums(&office).await, ("175".to_owned(), 0));
    assert_eq!(listed(&office).await["worth"][&id], "125");

    // A later day. The bank says something else about the first one, and that changes nothing.
    wait(db, "2 hours", "8 days").await;
    made_up.publishes(&before, &[("GBP", "0.1")]);
    asks(db, &bank).await;
    assert_eq!(sums(&office).await, ("175".to_owned(), 0));
    wait(db, "2 hours", "8 days").await;
    made_up.publishes(&friday, &[("USD", "1.2"), ("GBP", "0.5")]);
    asks(db, &bank).await;
    assert_eq!(made_up.asked(), 3);
    let found = settings(&office, &office.business.owner).await;
    assert_eq!(found["currencies"][0]["old"], false);
    assert_eq!(sums(&office).await, ("250".to_owned(), 0));
    let kept = sqlx::query_scalar!(r#"SELECT count(*) AS "count!" FROM bank_rates"#);
    // One that nobody can choose here is not kept.
    assert_eq!(kept.fetch_one(db.pool().unwrap()).await.unwrap(), 6);

    // Between two others it goes through the euro.
    moved(&office, "EUR", "USD").await;
    assert_eq!(
        others(&office).await,
        json!([["EUR", "1.2", false], ["GBP", "2.4", false]])
    );
    assert_eq!(sums(&office).await, ("300".to_owned(), 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_answer_that_is_none_leaves_the_last_rates() {
    let office = Office::alone().await;
    let (db, made_up) = (&office.db, MadeUp::open().await);
    let bank = made_up.bank();
    let (then, tomorrow) = (day(db, 3).await, day(db, -2).await);
    made_up.publishes(&then, &[("GBP", "0.8")]);
    sets(&office, "GBP", "none", "daily").await;
    asks(db, &bank).await;
    adds(&office, "100", "GBP").await;
    let mut asked = 1;
    let mut refuses = async |status: u16, says: String| {
        made_up.status.store(status, Ordering::Relaxed);
        made_up.says(&says);
        wait(db, "2 hours", "8 days").await;
        asks(db, &bank).await;
        // Within the hour it is left alone.
        asks(db, &bank).await;
        asked += 1;
        assert_eq!(made_up.asked(), asked, "{status}");
        assert_eq!(sums(&office).await, ("125".to_owned(), 0), "{status}");
    };
    let good = made_up.says.lock().unwrap().clone();
    refuses(503, good.replace("0.8", "0.4")).await;
    refuses(200, String::new()).await;
    refuses(200, "<html>Sign in".to_owned()).await;
    refuses(200, good.replace("0.8", "0")).await;
    refuses(200, good.replace(&then, &tomorrow)).await;
    refuses(200, format!("{good}{}", " ".repeat(70_000))).await;
    // It answers again, and the next hour finds it.
    made_up.publishes(&day(db, 0).await, &[("GBP", "0.5")]);
    wait(db, "2 hours", "8 days").await;
    asks(db, &bank).await;
    assert_eq!(sums(&office).await, ("200".to_owned(), 0));

    // The operator turned it off.
    wait(db, "2 hours", "8 days").await;
    let before = made_up.asked();
    asks(db, &at("off")).await;
    assert_eq!(made_up.asked(), before);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nobody_waits_for_a_bank_that_never_answers() {
    let office = Office::alone().await;
    // It takes the connection and says nothing.
    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let bank = at(&format!("http://{}", silent.local_addr().unwrap()));
    sets(&office, "GBP", "none", "daily").await;
    let db = office.db.clone();
    let asking = tokio::spawn(async move { go_round(&db, &bank).await });
    let connected = silent.accept().await.unwrap();
    let began = Instant::now();
    adds(&office, "100", "GBP").await;
    assert_eq!(sums(&office).await, ("0".to_owned(), 1));
    sets(&office, "GBP", "daily", "1.2").await;
    assert_eq!(sums(&office).await, ("120".to_owned(), 0));
    assert!(
        began.elapsed() < Duration::from_secs(5),
        "{:?}",
        began.elapsed()
    );
    assert!(!asking.is_finished());
    drop(connected);
    asking.await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_typed_rate_counts_until_somebody_goes_back() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let refused = |answer: (StatusCode, Value)| answer.1["error"].as_str().unwrap().to_owned();
    // Before anybody adds it, no deal can have it.
    let lone = office.refused(owner, json!([deal("5", "ISK")])).await;
    assert_eq!(
        (&lone[0]["field"], &lone[0]["reason"]),
        (&json!("value"), &json!("invalid"))
    );

    sets(&office, "ISK", "none", "0.0070").await;
    assert_eq!(others(&office).await, json!([["ISK", "0.007", true]]));
    let id = adds(&office, "10000", "ISK").await;
    assert_eq!(sums(&office).await, ("70".to_owned(), 0));
    // Again after a lost reply, and by somebody who still sees the first.
    sets(&office, "ISK", "none", "0.007").await;
    assert_eq!(
        refused(set(&office, admin, "ISK", "none", "0.008").await),
        "settings_changed"
    );
    assert_eq!(
        set(&office, admin, "ISK", "0.007", "0.008").await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(sums(&office).await, ("80".to_owned(), 0));

    for wrong in [
        "0",
        "-1",
        "1,2",
        "NaN",
        "Infinity",
        "1e5",
        "",
        "1.0000000000001",
    ] {
        assert_eq!(
            refused(set(&office, owner, "ISK", "0.008", wrong).await),
            "invalid_rate",
            "{wrong}"
        );
    }
    for wrong in ["EUR", "XQQ", "isk", ""] {
        assert_eq!(
            refused(set(&office, owner, wrong, "none", "daily").await),
            "invalid_currency",
            "{wrong}"
        );
    }

    // Without a rate the deal stays, and the sum says that it is left out.
    sets(&office, "ISK", "0.008", "daily").await;
    assert_eq!(sums(&office).await, ("0".to_owned(), 1));
    // Removing it would lose for good what the open deal is worth.
    assert_eq!(settings(&office, owner).await["currencies"][0]["used"], 1);
    let (status, answer) = set(&office, owner, "ISK", "daily", "none").await;
    assert_eq!(
        (status, answer),
        (
            StatusCode::CONFLICT,
            json!({ "error": "currency_used", "deals": 1 })
        )
    );
    office
        .ok(
            owner,
            "records/save",
            saving(json!([{ "kind": "deal", "id": id, "trash": true }])),
        )
        .await;
    sets(&office, "ISK", "daily", "none").await;
    assert_eq!(others(&office).await, json!([]));
    // It comes back as it was, and nobody can say what it is worth.
    office
        .ok(
            owner,
            "records/save",
            saving(json!([{ "kind": "deal", "id": id, "trash": false }])),
        )
        .await;
    assert_eq!(sums(&office).await, ("0".to_owned(), 1));
    assert_eq!(office.read(owner, &id).await["value"]["currency"], "ISK");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_brings_an_amount_back_in_a_currency_that_is_gone() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    sets(&office, "ISK", "none", "0.007").await;
    let id = adds(&office, "10000", "ISK").await;
    let saw = office.read(owner, &id).await["value"].clone();
    let want = json!({ "once": "70", "currency": "EUR" });
    let edit = json!([{ "kind": "deal", "id": id, "edit": [{ "field": "value", "saw": saw, "want": want }] }]);
    let saved = office.save(owner, edit).await;
    sets(&office, "ISK", "0.007", "none").await;
    let undo = json!({ "operation_id": secret().unwrap(), "id": saved["mark"] });
    office.ok(owner, "records/undo", undo).await;
    assert_eq!(office.read(owner, &id).await["value"], saw);
    assert_eq!(sums(&office).await, ("0".to_owned(), 1));
    sets(&office, "ISK", "none", "0.008").await;
    assert_eq!(sums(&office).await, ("80".to_owned(), 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_currency_for_the_workspace_changes_no_deal_and_the_way_back_gives_the_first_numbers()
 {
    let office = Office::open().await;
    // Rates that no division gives exactly, of currencies that no bank lists.
    sets(&office, "ISK", "none", "0.0069337").await;
    sets(&office, "KWD", "none", "2.789103").await;
    let own = adds(&office, "123456.78", "EUR").await;
    let closed = adds(&office, "98765432.19", "ISK").await;
    let last = adds(&office, "7777.77", "KWD").await;
    for (id, rate) in [(&own, "1"), (&closed, "0.0070001"), (&last, "2.7654321")] {
        close(&office, id, rate, "EUR").await;
    }
    adds(&office, "5000000", "ISK").await;
    adds(&office, "333.33", "KWD").await;
    adds(&office, "1000000", "EUR").await;
    let revision = async || {
        let all = sqlx::query_scalar!(
            r#"SELECT md5(string_agg(d::text, ',' ORDER BY d.id)) AS "all!" FROM deals d
            WHERE d.workspace_id = $1"#,
            office.business.workspace,
        );
        all.fetch_one(office.db.pool().unwrap()).await.unwrap()
    };
    let (first, deals) = (listed(&office).await, revision().await);
    assert_eq!(first["worth"][&closed], "691367.90");
    assert_eq!(first["sums"]["without_rate"], 0);

    moved(&office, "EUR", "ISK").await;
    let there = listed(&office).await;
    assert_eq!(there["sums"]["currency"], "ISK");
    assert_eq!(there["sums"]["without_rate"], 0);
    // 123,456.78 / 0.0069337
    assert_eq!(there["worth"][&own], "17805324.72");
    let expected = json!([
        ["EUR", "144.223142045373", true],
        ["KWD", "402.253198148175", true]
    ]);
    assert_eq!(others(&office).await, expected);
    // Through all three and back, in both directions, more than once.
    for path in [
        ["ISK", "KWD", "EUR"],
        ["EUR", "KWD", "EUR"],
        ["EUR", "ISK", "KWD"],
        ["KWD", "ISK", "EUR"],
    ] {
        for step in path.windows(2) {
            moved(&office, step[0], step[1]).await;
            assert_eq!(sums(&office).await.1, 0);
        }
        if path[2] == "EUR" {
            let again = listed(&office).await;
            assert_eq!(
                (&again["sums"], &again["worth"]),
                (&first["sums"], &first["worth"]),
                "{path:?}"
            );
            let expected = json!([["ISK", "0.0069337", true], ["KWD", "2.789103", true]]);
            assert_eq!(others(&office).await, expected);
        }
    }
    assert_eq!(revision().await, deals);

    // One more closes while the workspace has the second currency.
    moved(&office, "EUR", "ISK").await;
    let later = adds(&office, "4321.09", "KWD").await;
    close(&office, &later, "401.7654321", "ISK").await;
    let (deals, there) = (revision().await, listed(&office).await);
    moved(&office, "ISK", "EUR").await;
    let here = listed(&office).await;
    // Then somebody types another rate. What closed stays the same in both, and open ones follow.
    sets(&office, "ISK", "0.0069337", "0.01").await;
    for (from, to, first) in [("EUR", "ISK", &there), ("ISK", "EUR", &here)] {
        moved(&office, from, to).await;
        let again = listed(&office).await;
        for id in [&own, &closed, &last, &later] {
            assert_eq!(again["worth"][id], first["worth"][id], "{to}");
        }
        assert_ne!(again["sums"]["total"], first["sums"]["total"]);
    }
    assert_eq!(revision().await, deals);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_mistyped_rate_is_corrected_until_a_deal_closed_in_that_currency() {
    let office = Office::open().await;
    let own = adds(&office, "100", "EUR").await;
    close(&office, &own, "1", "EUR").await;
    let first = listed(&office).await;
    let last = async |typed: &str, to: &str| {
        sets(&office, "ISK", typed, to).await;
        moved(&office, "EUR", "ISK").await;
        // The old currency joins the others, also without an open deal in it.
        assert_eq!(others(&office).await[0][0], "EUR");
        let there = listed(&office).await["worth"][&own].clone();
        moved(&office, "ISK", "EUR").await;
        assert_eq!(listed(&office).await["worth"], first["worth"]);
        there
    };
    assert_eq!(last("none", "0.07").await, "1428.57");
    assert_eq!(last("0.07", "0.007").await, "14285.71");
    moved(&office, "EUR", "ISK").await;
    let other = adds(&office, "5000", "ISK").await;
    close(&office, &other, "1", "ISK").await;
    let first = listed(&office).await;
    moved(&office, "ISK", "EUR").await;
    sets(&office, "ISK", "0.007", "0.01").await;
    moved(&office, "EUR", "ISK").await;
    assert_eq!(listed(&office).await["worth"], first["worth"]);
}

/// An earlier ending has a rate too, and somebody can take back what ended it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_rate_also_stays_for_a_deal_that_is_open_again() {
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "0.007").await;
    sales.wins(&adds(office, "100", "EUR").await).await;
    moved(office, "EUR", "ISK").await;
    let id = adds(office, "5000", "ISK").await;
    sales.wins(&id).await;
    let back = sales.moves(&id, "Meeting").await;
    moved(office, "ISK", "EUR").await;
    sets(office, "ISK", "0.007", "0.01").await;
    moved(office, "EUR", "ISK").await;
    moved(office, "ISK", "EUR").await;
    undo(office, &back["mark"]).await;
    assert_eq!(listed(office).await["worth"][&id], "35");
}

/// The deal says no amount any more, and an undo can bring back the one that it closed with.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_earlier_ending_alone_needs_a_rate_to_another_currency() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let id = adds(office, "100", "EUR").await;
    sales.wins(&id).await;
    sales.moves(&id, "Meeting").await;
    sales.sets("deal", &id, json!({ "value": null })).await;
    let (status, answer) = moves(office, "EUR", "KWD").await;
    assert_eq!(
        (status, &answer["error"]),
        (StatusCode::CONFLICT, &json!("no_rate"))
    );
}

/// The first deal of a workspace closes while that gets another currency, to which no rate leads.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_first_deal_that_closes_and_another_currency_wait_for_each_other() {
    // One server for all rounds, because PostgreSQL has only so many connections for all tests.
    let db = connect().await;
    for _ in 0..12 {
        let sales = Sales::at(Office::at(db.clone()).await).await;
        let office = &sales.office;
        let berg = company(office, "Berg").await;
        let won = json!({ "company": { "id": berg }, "stage": sales.stages.id("Won"),
            "value": { "once": "100", "currency": "EUR" } });
        let won = saving(json!([{ "kind": "deal", "add": won }]));
        let closes = office.post(&office.business.owner, "records/save", won);
        let ((status, answer), _) = tokio::join!(closes, moves(office, "EUR", "KWD"));
        // The currency can be first. Then nobody has euros here any more.
        if status != StatusCode::OK {
            let problem = &answer["problems"][0];
            assert_eq!(
                (&problem["field"], &problem["reason"]),
                (&json!("value"), &json!("invalid")),
                "{status} {answer}"
            );
        }
        let nowhere = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM deals d WHERE d.workspace_id = $1
                AND (d.rate IS NULL OR d.rate_to NOT IN (SELECT f.currency FROM factors_of($1) f))"#,
            office.business.workspace,
        );
        let nowhere = nowhere.fetch_one(office.db.pool().unwrap()).await.unwrap();
        assert_eq!(nowhere, 0);
    }
}

/// An amount is right for the currencies that the workspace has. One of them goes at this moment.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_currency_that_goes_and_a_deal_in_it_wait_for_each_other() {
    let db = connect().await;
    for _ in 0..12 {
        let office = &Office::at(db.clone()).await;
        let owner = &office.business.owner;
        sets(office, "ISK", "none", "0.007").await;
        let berg = company(office, "Berg").await;
        let deal = json!({ "company": { "id": berg },
            "value": { "once": "100", "currency": "ISK" } });
        let deal = saving(json!([{ "kind": "deal", "add": deal }]));
        let adds = office.post(owner, "records/save", deal);
        let ((added, _), (gone, _)) =
            tokio::join!(adds, set(office, owner, "ISK", "0.007", "none"));
        // Only one of them can come first, and the other one hears of it.
        assert_ne!(added.is_success(), gone.is_success(), "{added} {gone}");
        assert_eq!(sums(office).await.1, 0);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_currency_needs_a_rate_once_something_is_worth_anything() {
    let office = Office::open().await;
    // Nothing is worth anything yet, so whoever sets up a workspace just chooses.
    moved(&office, "EUR", "ISK").await;
    assert_eq!(others(&office).await, json!([]));
    adds(&office, "10000", "ISK").await;
    let refused = moves(&office, "ISK", "KWD").await;
    assert_eq!(
        refused,
        (StatusCode::CONFLICT, json!({ "error": "no_rate" }))
    );
    let shown = settings(&office, &office.business.owner).await;
    assert_eq!(
        (&shown["currency"], &shown["currencies"]),
        (&json!("ISK"), &json!([]))
    );
    // One of the bank would do, and it has none.
    sets(&office, "KWD", "none", "daily").await;
    assert_eq!(moves(&office, "ISK", "KWD").await.0, StatusCode::CONFLICT);
    sets(&office, "KWD", "daily", "400").await;
    moved(&office, "ISK", "KWD").await;
    assert_eq!(others(&office).await, json!([["ISK", "0.0025", true]]));
    assert_eq!(sums(&office).await, ("25".to_owned(), 0));
    // What it was worth on an earlier way is no rate of today, so that is asked for again.
    sets(&office, "ISK", "0.0025", "daily").await;
    let refused = moves(&office, "KWD", "ISK").await;
    assert_eq!(
        refused,
        (StatusCode::CONFLICT, json!({ "error": "no_rate" }))
    );
    assert_eq!(others(&office).await, json!([["ISK", null, false]]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn currencies_are_for_managers_and_everyone_hears_of_them() {
    let office = Office::open().await;
    let business = &office.business;
    let editor = joins(&office.db, business, "editor").await;
    let viewer = joins(&office.db, business, "viewer").await;
    let elsewhere = Business::start(&office.db).await;
    for who in [&editor, &viewer] {
        // They hear that they may not, and not what is wrong with the value.
        for to in ["daily", "none", "zero"] {
            let (status, answer) = set(&office, who, "ISK", "none", to).await;
            assert_eq!(
                (status, &answer["error"]),
                (StatusCode::FORBIDDEN, &json!("forbidden"))
            );
        }
    }
    let mark = async |who: &Person| mark(&office.db, who).await;
    let mut last = mark(&viewer).await;
    let others = mark(&elsewhere.owner).await;
    for (from, to) in [
        ("none", "daily"),
        ("daily", "0.007"),
        ("0.007", "0.008"),
        ("0.008", "none"),
    ] {
        sets(&office, "ISK", from, to).await;
        let now = mark(&viewer).await;
        assert_ne!(now, last, "{to}");
        last = now;
    }
    assert_eq!(mark(&elsewhere.owner).await, others);
    sets(&office, "ISK", "none", "0.007").await;
    assert_eq!(
        settings(&office, &viewer).await["currencies"][0]["rate"],
        "0.007"
    );
    for at in 0..19 {
        let code = snowblocks_actions::amount::CURRENCIES
            .iter()
            .filter(|one| !["EUR", "ISK"].contains(one))
            .nth(at);
        sets(&office, code.unwrap(), "none", "daily").await;
    }
    let (status, answer) = set(&office, &business.owner, "ZMW", "none", "daily").await;
    assert_eq!(
        (status, &answer["error"]),
        (StatusCode::CONFLICT, &json!("currency_limit"))
    );
}
