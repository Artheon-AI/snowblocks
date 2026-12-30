//! The rate that a deal keeps from the day on which it closed: the four rules of
//! `docs/adr/0022-money-and-rates.md`, and that the past does not change afterwards.
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::super::names::mark;
use super::super::super::records::Office;
use super::endings::Sales;
use super::rates::{MadeUp, adds, asks, at, day, listed, moved, sets, sums, wait};
use super::{company, undo};

/// The rate of a closed deal: what it is, to which currency, of which day and by whom.
async fn kept(office: &Office, id: &str) -> [Option<String>; 4] {
    let row = sqlx::query!(
        "SELECT trim_scale(rate)::text AS rate, rate_to, rate_of::text AS rate_of, rate_by
        FROM deals WHERE id = $1",
        id.parse::<Uuid>().unwrap(),
    );
    let row = row.fetch_one(office.db.pool().unwrap()).await.unwrap();
    [row.rate, row.rate_to, row.rate_of, row.rate_by]
}

fn some(all: [&str; 4]) -> [Option<String>; 4] {
    all.map(|one| (!one.is_empty()).then(|| one.to_owned()))
}

async fn priced(sales: &Sales, id: &str, once: &str, currency: &str) {
    let value = json!({ "once": once, "currency": currency });
    sales.sets("deal", id, json!({ "value": value })).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_corrected_amount_keeps_the_rate() {
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "0.007").await;
    let id = &adds(office, "10000", "ISK").await;
    sales.wins(id).await;
    let today = sales.day(0).await;
    let first = some(["0.007", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, first);
    sets(office, "ISK", "0.007", "0.01").await;
    priced(&sales, id, "20000", "ISK").await;
    // Another day changes neither the rate nor the stay.
    let earlier = json!({ "closed": sales.day(-40).await });
    sales.sets("deal", id, earlier).await;
    assert_eq!(kept(office, id).await, first);
    assert_eq!(sums(office).await, ("140".to_owned(), 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn another_currency_takes_the_rate_of_today_and_keeps_it() {
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "0.007").await;
    sets(office, "KWD", "none", "2.5").await;
    let id = &adds(office, "10000", "ISK").await;
    sales.wins(id).await;
    let value = json!({ "value": { "once": "10", "currency": "KWD" } });
    let changed = sales.sets("deal", id, value).await;
    sets(office, "KWD", "2.5", "3").await;
    let today = sales.day(0).await;
    let second = some(["2.5", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, second);
    // Back in the first one by an undo it has the first rate, although that is another one by now.
    sets(office, "ISK", "0.007", "0.01").await;
    undo(office, &changed["mark"]).await;
    let first = some(["0.007", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, first);
    // The same by hand, and after somebody emptied the amount and typed it again.
    priced(&sales, id, "10", "KWD").await;
    assert_eq!(kept(office, id).await, second);
    priced(&sales, id, "10000", "ISK").await;
    assert_eq!(kept(office, id).await, first);
    sales.sets("deal", id, json!({ "value": null })).await;
    assert_eq!(kept(office, id).await, some([""; 4]));
    priced(&sales, id, "20000", "ISK").await;
    assert_eq!(kept(office, id).await, first);
    // The next ending has no earlier rate to go back to.
    sales.moves(id, "Meeting").await;
    sales.wins(id).await;
    sales.sets("deal", id, json!({ "value": null })).await;
    priced(&sales, id, "20000", "ISK").await;
    let now = some(["0.01", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, now);
    // Its own currency needs nobody who says a rate.
    priced(&sales, id, "10", "EUR").await;
    assert_eq!(kept(office, id).await, some(["1", "EUR", &today, ""]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_that_closed_without_a_rate_takes_the_first_that_arrives() {
    // Somebody types it.
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "daily").await;
    let (won, lost) = tokio::join!(adds(office, "10000", "ISK"), adds(office, "5000", "ISK"));
    sales.wins(&won).await;
    sales.loses(&lost, "Price").await;
    let (today, none) = (sales.day(0).await, some([""; 4]));
    assert_eq!(kept(office, &won).await, none);
    assert_eq!(sums(office).await, ("0".to_owned(), 2));
    sets(office, "ISK", "daily", "0.007").await;
    let first = some(["0.007", "EUR", &today, "person"]);
    for id in [&won, &lost] {
        assert_eq!(kept(office, id).await, first);
    }
    sets(office, "ISK", "0.007", "0.01").await;
    for id in [&won, &lost] {
        assert_eq!(kept(office, id).await, first);
    }

    // The bank says it, and open pages hear of it.
    let sales = Sales::at(Office::alone().await).await;
    let (office, made_up) = (&sales.office, MadeUp::open().await);
    let owner = &office.business.owner;
    let bank = made_up.bank();
    let (friday, today) = tokio::join!(day(&office.db, 1), day(&office.db, 0));
    sets(office, "GBP", "none", "daily").await;
    let id = &adds(office, "100", "GBP").await;
    sales.wins(id).await;
    assert_eq!(kept(office, id).await, none);
    let before = mark(&office.db, owner).await;
    made_up.publishes(&friday, &[("GBP", "0.8")]);
    asks(&office.db, &bank).await;
    let first = some(["1.25", "EUR", &friday, "bank"]);
    assert_eq!(kept(office, id).await, first);
    assert_ne!(mark(&office.db, owner).await, before);
    wait(&office.db, "2 hours", "8 days").await;
    made_up.publishes(&today, &[("GBP", "0.5")]);
    asks(&office.db, &bank).await;
    assert_eq!(kept(office, id).await, first);
    assert_eq!(sums(office).await, ("125".to_owned(), 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_that_is_open_again_follows_the_day() {
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "0.007").await;
    let id = &adds(office, "10000", "ISK").await;
    sales.loses(id, "Price").await;
    sales.moves(id, "Meeting").await;
    assert_eq!(kept(office, id).await, some([""; 4]));
    sets(office, "ISK", "0.007", "0.01").await;
    assert_eq!(sums(office).await, ("100".to_owned(), 0));
    // The next ending has a rate of its own, also straight from one to the other.
    sales.wins(id).await;
    let today = sales.day(0).await;
    let second = some(["0.01", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, second);
    sets(office, "ISK", "0.01", "0.02").await;
    let lost = sales.loses(id, "Price").await;
    assert_eq!(kept(office, id).await[0].as_deref(), Some("0.02"));
    undo(office, &lost["mark"]).await;
    assert_eq!(kept(office, id).await, second);
}

/// More of them than one save writes, as after an import. The rest get it in the next round, and open
/// pages hear of that.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn very_many_deals_get_their_first_rate_in_parts() {
    let sales = Sales::open().await;
    let (office, workspace) = (&sales.office, sales.office.business.workspace);
    sets(office, "ISK", "none", "daily").await;
    let id = &adds(office, "100", "ISK").await;
    sales.wins(id).await;
    sqlx::query!(
        "INSERT INTO deals (workspace_id, id, version, name, stage, closed, once, currency, search,
            added_by, added_with)
        SELECT workspace_id, gen_random_uuid(), 1, name, stage, closed, once, currency, search,
            added_by, added_with
        FROM deals CROSS JOIN generate_series(1, 2100) WHERE id = $1",
        id.parse::<Uuid>().unwrap(),
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    sets(office, "ISK", "daily", "0.01").await;
    let without = async || {
        let without = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM deals
            WHERE workspace_id = $1 AND closed IS NOT NULL AND rate IS NULL"#,
            workspace,
        );
        without.fetch_one(office.db.pool().unwrap()).await.unwrap()
    };
    assert_eq!(without().await, 1101);
    let before = mark(&office.db, &office.business.owner).await;
    asks(&office.db, &at("off")).await;
    assert_eq!(without().await, 0);
    assert_ne!(mark(&office.db, &office.business.owner).await, before);
    assert_eq!(sums(office).await, ("2101".to_owned(), 0));
}

/// Last month in the result: which deals were won in it, what each is worth, and all together.
async fn result(sales: &Sales) -> Value {
    let asked = json!({ "kind": "deal", "worth": true, "where": [
        { "field": "stage", "is": "is", "value": sales.stages.id("Won") },
        { "field": "closed", "is": "before", "value": sales.day(-20).await },
    ] });
    let owner = &sales.office.business.owner;
    let mut list = sales.office.ok(owner, "records/list", asked).await;
    let sums = list["sums"].take();
    json!([
        list["count"],
        list["worth"],
        sums["total"],
        sums["without_rate"]
    ])
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_result_of_last_month_stays_whatever_changes_afterwards() {
    let sales = Sales::at(Office::alone().await).await;
    let (office, made_up) = (&sales.office, MadeUp::open().await);
    let bank = made_up.bank();
    let days = tokio::join!(day(&office.db, 6), day(&office.db, 1), day(&office.db, 0));
    made_up.publishes(&days.0, &[("USD", "1.25"), ("GBP", "0.8")]);
    sets(office, "GBP", "none", "daily").await;
    sets(office, "ISK", "none", "0.0069337").await;
    asks(&office.db, &bank).await;
    let closed = sales.day(-30).await;
    for (once, currency) in [("100.10", "EUR"), ("333.33", "GBP"), ("98765432.19", "ISK")] {
        let id = adds(office, once, currency).await;
        sales.wins(&id).await;
        sales.sets("deal", &id, json!({ "closed": closed })).await;
    }
    let first = result(&sales).await;
    assert_eq!((&first[0], &first[3]), (&json!(3), &json!(0)));

    // Another rate of the bank, and one that somebody types.
    wait(&office.db, "2 hours", "8 days").await;
    made_up.publishes(&days.1, &[("USD", "1.5"), ("GBP", "0.5")]);
    asks(&office.db, &bank).await;
    sets(office, "ISK", "0.0069337", "0.02").await;
    assert_eq!(result(&sales).await, first);

    // Another currency for the workspace and back, with a rate of the bank between them.
    moved(office, "EUR", "USD").await;
    let there = result(&sales).await;
    assert_ne!(there, first);
    wait(&office.db, "2 hours", "8 days").await;
    made_up.publishes(&days.2, &[("USD", "2"), ("GBP", "0.4")]);
    asks(&office.db, &bank).await;
    assert_eq!(result(&sales).await, there);
    moved(office, "USD", "EUR").await;
    assert_eq!(result(&sales).await, first);

    // Other names, another order, and stages and reasons that are gone.
    sqlx::query!(
        "UPDATE record_options SET name = name || ' now', place = 100 - place
        WHERE workspace_id = $1 AND list IN ('stage', 'lost_because')",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    for gone in ["New", "Meeting"] {
        sales.removes(sales.stages.id(gone)).await;
    }
    assert_eq!(result(&sales).await, first);
}

/// A deal that closes while the bank answers, and one that somebody types a rate for.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_that_closes_while_a_rate_arrives_has_one_soon() {
    let sales = Sales::at(Office::alone().await).await;
    let (office, made_up) = (&sales.office, MadeUp::open().await);
    let bank = made_up.bank();
    let today = day(&office.db, 0).await;
    let berg = company(&sales.office, "Berg").await;
    let mut typed = "daily".to_owned();
    sets(office, "ISK", "none", "daily").await;
    sets(office, "GBP", "none", "daily").await;
    made_up.publishes(&today, &[("GBP", "0.8")]);
    let mut all = Vec::new();
    for round in 0..8 {
        let id = sales.sells(&berg, "New").await;
        let currency = if round % 2 == 0 { "ISK" } else { "GBP" };
        priced(&sales, &id, "100", currency).await;
        let next = format!("0.{}", round + 1);
        let arrives = async {
            if round % 2 == 0 {
                sets(office, "ISK", &typed, &next).await;
            } else {
                wait(&office.db, "2 hours", "8 days").await;
                asks(&office.db, &bank).await;
            }
        };
        tokio::join!(sales.wins(&id), arrives);
        if round % 2 == 0 {
            typed = next;
        }
        all.push(id);
    }
    // One can be closed by a save that saw no rate yet, after whoever brought the rate looked for
    // such deals. The next round finds it.
    let late = adds(office, "100", "GBP").await;
    sales.wins(&late).await;
    sqlx::query!(
        "UPDATE deals SET rate = NULL, rate_to = NULL, rate_of = NULL, rate_by = NULL WHERE id = $1",
        late.parse::<Uuid>().unwrap(),
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    all.push(late);
    asks(&office.db, &bank).await;
    for id in &all {
        assert_eq!(kept(office, id).await[1].as_deref(), Some("EUR"));
    }
    assert_eq!(listed(office).await["sums"]["without_rate"], 0);
}

/// It closed before anybody knew a rate, and is open when the first one arrives. An undo can bring that
/// ending back, and then the first rate counts and not the one of that day.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_earlier_ending_without_a_rate_takes_the_first_that_arrives_too() {
    let sales = Sales::open().await;
    let office = &sales.office;
    sets(office, "ISK", "none", "daily").await;
    let id = &adds(office, "10000", "ISK").await;
    sales.wins(id).await;
    let opened = sales.moves(id, "Meeting").await;
    sets(office, "ISK", "daily", "0.007").await;
    sets(office, "ISK", "0.007", "0.01").await;
    undo(office, &opened["mark"]).await;
    let today = sales.day(0).await;
    let first = some(["0.007", "EUR", &today, "person"]);
    assert_eq!(kept(office, id).await, first);

    // The same when the bank says it, and no closed deal waits for a rate.
    let sales = Sales::at(Office::alone().await).await;
    let (office, made_up) = (&sales.office, MadeUp::open().await);
    let bank = made_up.bank();
    let (friday, today) = tokio::join!(day(&office.db, 1), day(&office.db, 0));
    sets(office, "GBP", "none", "daily").await;
    let id = &adds(office, "100", "GBP").await;
    sales.wins(id).await;
    let opened = sales.moves(id, "Meeting").await;
    made_up.publishes(&friday, &[("GBP", "0.8")]);
    asks(&office.db, &bank).await;
    wait(&office.db, "2 hours", "8 days").await;
    made_up.publishes(&today, &[("GBP", "0.5")]);
    asks(&office.db, &bank).await;
    undo(office, &opened["mark"]).await;
    let first = some(["1.25", "EUR", &friday, "bank"]);
    assert_eq!(kept(office, id).await, first);
}
