//! What a company and a contact say of their deals: what happened to them, and what the open ones are
//! worth.
use std::collections::BTreeSet;

use serde_json::{Value, json};

use super::endings::Sales;
use super::{company, deal, trash};

impl Sales {
    /// Every entry in the timeline of a record: what it did, to which one and in which version.
    async fn timeline(&self, id: &str) -> Vec<(String, String, i64)> {
        let owner = &self.office.business.owner;
        let (mut all, mut left, mut cursor) = (Vec::new(), Vec::new(), Value::Null);
        loop {
            let asked = json!({ "id": id, "cursor": cursor });
            let mut told = self.office.ok(owner, "records/history", asked).await;
            for one in told["entries"].as_array().unwrap() {
                let text = |key: &str| one[key].as_str().unwrap().to_owned();
                let version = one["version"].as_i64().unwrap();
                all.push((text("what"), text("record_id"), version));
            }
            cursor = told["next"].take();
            left.push(told["older"].as_i64().unwrap() + i64::try_from(all.len()).unwrap());
            if cursor.is_null() {
                // Each answer knew how many there are altogether.
                let read = i64::try_from(all.len()).unwrap();
                assert!(left.iter().all(|known| *known == read));
                return all;
            }
        }
    }

    /// What its open deals are worth, as the record and as a list by it say.
    async fn open_deals(&self, kind: &str, id: &str) -> Value {
        let owner = &self.office.business.owner;
        let asked = json!({ "ids": [id], "worth": true });
        let read = self.office.ok(owner, "records/read", asked).await;
        let says = read["records"][0]["open_deals"].clone();
        let filled = json!([{ "field": "open_deals", "is": "filled" }]);
        let sort = json!([{ "field": "open_deals" }]);
        let asked = json!({ "kind": kind, "where": filled, "sort": sort, "worth": true });
        let list = self.office.ok(owner, "records/list", asked).await;
        let mut rows = list["records"].as_array().unwrap().iter();
        let row = rows.find(|one| one["id"] == id);
        assert_eq!(
            row.map_or(Value::Null, |one| one["open_deals"].clone()),
            says
        );
        assert_eq!(list["depends_on"], json!([kind, "deal"]));
        // Nobody else has any, so this is what the companies come to together. A deal with several
        // contacts would count more than once under theirs.
        let sums = match kind {
            "company" => json!({
                "currency": "EUR", "total": says["total"].as_str().unwrap_or("0"), "without_rate": 0
            }),
            _ => Value::Null,
        };
        assert_eq!(list["sums"], sums);
        // Its rows do not depend on a deal without that filter, and its sum still does.
        let asked = json!({ "kind": kind, "worth": true });
        let all = self.office.ok(owner, "records/list", asked).await;
        let on = if kind == "company" {
            json!([kind, "deal"])
        } else {
            json!([kind])
        };
        assert_eq!((&all["sums"], &all["depends_on"]), (&sums, &on));
        says["total"].clone()
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_and_a_contact_have_what_happened_to_their_deals() {
    let sales = Sales::open().await;
    let owner = &sales.office.business.owner;
    let (berg, holm) = (
        company(&sales.office, "Berg").await,
        company(&sales.office, "Holm").await,
    );
    let ines = sales
        .office
        .add(owner, json!({ "first_name": "Ines" }))
        .await;
    let new = |at: usize| {
        let at_berg = json!({ "company": { "id": berg }, "name": format!("Deal {at}") });
        let mut one = deal(at_berg);
        if at < 2 {
            one["add"]["contacts"] = json!([{ "id": ines }]);
        }
        if at == 50 {
            one["add"]["company"] = json!({ "id": holm });
        }
        one
    };
    let saved = sales.office.save(owner, (0..=50).map(new).collect()).await;
    let ids = saved["records"].as_array().unwrap().iter();
    let ids: Vec<_> = ids.map(|one| one["id"].as_str().unwrap()).collect();
    let (mine, other) = (&ids[..50], ids[50]);
    // Each of ten saves changes all of them.
    for round in 0..10 {
        let edit = |id: &&str| {
            let saw = (round > 0).then(|| format!("2031-01-{round:02}"));
            let want = format!("2031-01-{:02}", round + 1);
            let edit = json!([{ "field": "expected_close", "saw": saw, "want": want }]);
            json!({ "kind": "deal", "id": id, "edit": edit })
        };
        sales
            .office
            .save(owner, ids.iter().map(edit).collect())
            .await;
    }
    let every = |ids: &[&str], own: &str| {
        let all = ids
            .iter()
            .flat_map(|id| (1..=11).map(move |version| (*id, version)));
        let all = all.chain([(own, 1)]).map(|(id, version)| {
            let what = if version == 1 { "added" } else { "edited" };
            (what.to_owned(), id.to_owned(), version)
        });
        all.collect::<BTreeSet<_>>()
    };
    // Each stands there once, on however many pages, and nothing of a deal elsewhere.
    let told = sales.timeline(&berg).await;
    assert_eq!(told.len(), 551);
    assert_eq!(BTreeSet::from_iter(told), every(mine, &berg));
    let told = sales.timeline(&ines).await;
    assert_eq!(
        (told.len(), BTreeSet::from_iter(told)),
        (23, every(&mine[..2], &ines))
    );
    let told = sales.timeline(&holm).await;
    assert_eq!(BTreeSet::from_iter(told), every(&[other], &holm));

    // A deal takes what happened to it along to another company.
    let to = json!({ "company": { "id": holm } });
    sales.sets("deal", mine[0], to).await;
    let told = sales.timeline(&berg).await;
    assert!(told.iter().all(|(_, id, _)| id != mine[0]));
    let mut told = sales.timeline(&holm).await.into_iter();
    assert!(told.any(|one| one == ("added".to_owned(), mine[0].to_owned(), 1)));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_open_deals_of_a_company_and_a_contact_are_worth_their_sum() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let owner = &office.business.owner;
    let berg = company(office, "Berg").await;
    let ines = office.add(owner, json!({ "first_name": "Ines" })).await;
    let both = json!([{ "kind": "company", "id": berg }, { "kind": "contact", "id": ines }]);
    let says = async || {
        let of = both.as_array().unwrap();
        let of = |at: usize| {
            (
                of[at]["kind"].as_str().unwrap(),
                of[at]["id"].as_str().unwrap(),
            )
        };
        let ((company, berg), (contact, ines)) = (of(0), of(1));
        json!([
            sales.open_deals(company, berg).await,
            sales.open_deals(contact, ines).await
        ])
    };
    assert_eq!(says().await, json!([null, null]));
    let at = |once: Value, contacts: Value| {
        let value = json!({ "once": once });
        deal(json!({ "company": { "id": berg }, "contacts": contacts, "value": value }))
    };
    let with = json!([{ "id": ines }]);
    let saved = json!([
        at(json!("0.05"), json!([])),
        at(json!("1200.5"), with.clone()),
        deal(json!({ "company": { "id": berg } })),
    ]);
    let saved = office.save(owner, saved).await["records"].take();
    let id = |at: usize| saved[at]["id"].as_str().unwrap();
    assert_eq!(says().await, json!(["1200.55", "1200.50"]));
    // One that ended is open no more, and neither is one in the trash.
    sales.wins(id(1)).await;
    assert_eq!(says().await, json!(["0.05", null]));
    sales.moves(id(1), "Meeting").await;
    trash(office, "deal", id(0), true).await;
    assert_eq!(says().await, json!(["1200.50", "1200.50"]));
    // Of one without a value nobody can say more than that it is there.
    trash(office, "deal", id(1), true).await;
    assert_eq!(says().await, json!(["0", null]));
}
