//! How deals end and begin again: what a win and a loss bring along, what can be said when, and what
//! is kept of an earlier ending.
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::super::records::{Office, saving};
use super::{Options, add, company, deal, edit, erase, moves, stays, trash, undo};

/// A day so many years after the last leap year that is over. What is closed then is in the past, and
/// a contract of ten years ahead, in whatever year this runs.
pub(super) fn leap(years: u64, day: &str) -> String {
    let now = std::time::SystemTime::UNIX_EPOCH.elapsed().unwrap();
    let last = 1970 + now.as_secs() / 31_556_952 - 1;
    format!("{}-{day}", last - last % 4 + years)
}

/// An office in which somebody sells.
pub(super) struct Sales {
    pub(super) office: Office,
    pub(super) stages: Options,
    pub(super) reasons: Options,
    /// Of a company.
    pub(super) statuses: Options,
}

impl Sales {
    pub(super) async fn open() -> Self {
        Self::at(Office::open().await).await
    }

    pub(super) async fn at(office: Office) -> Self {
        let (stages, reasons) = tokio::join!(
            Options::of(&office, "stage"),
            Options::of(&office, "lost_because")
        );
        let asked = json!({ "kind": "company" });
        let fields = office.ok(&office.business.owner, "records/fields", asked);
        let fields = fields.await["fields"].take();
        let mut fields = fields.as_array().unwrap().iter();
        let statuses = fields.find(|one| one["field"] == "status").unwrap();
        Self {
            statuses: Options::new(&statuses["options"]),
            office,
            stages,
            reasons,
        }
    }

    pub(super) async fn read(&self, id: &str) -> Value {
        self.office.read(&self.office.business.owner, id).await
    }

    /// Change these fields from what they say now, and give the change.
    pub(super) async fn sets(&self, kind: &str, id: &str, fields: Value) -> Value {
        let edits = self.edits(id, &fields).await;
        let owner = &self.office.business.owner;
        self.office.save(owner, edit(kind, id, edits)).await
    }

    pub(super) async fn edits(&self, id: &str, fields: &Value) -> Value {
        let now = self.read(id).await;
        let fields = fields.as_object().unwrap().iter();
        fields
            .map(|(field, want)| json!({ "field": field, "saw": now[field], "want": want }))
            .collect()
    }

    /// The same for what does not fit. Gives the fields that are in the way.
    async fn refuses(&self, id: &str, fields: Value) -> Vec<String> {
        let edits = self.edits(id, &fields).await;
        self.wrong(edit("deal", id, edits)).await
    }

    async fn wrong(&self, records: Value) -> Vec<String> {
        let owner = &self.office.business.owner;
        let problems = self.office.refused(owner, records).await.into_iter();
        let fields = problems.map(|one| {
            assert_eq!(one["reason"], "invalid", "{one}");
            one["field"].as_str().unwrap().to_owned()
        });
        fields.collect()
    }

    pub(super) async fn wins(&self, id: &str) -> Value {
        self.sets("deal", id, json!({ "stage": self.stages.id("Won") }))
            .await
    }

    /// Lose it because of this.
    pub(super) async fn loses(&self, id: &str, why: &str) -> Value {
        let lost = json!({ "stage": self.stages.id("Lost"), "lost_because": self.reasons.id(why) });
        self.sets("deal", id, lost).await
    }

    pub(super) async fn moves(&self, id: &str, to: &str) -> Value {
        let owner = &self.office.business.owner;
        moves(&self.office, owner, &self.stages, id, to).await
    }

    /// A new deal at this company, in this stage.
    pub(super) async fn sells(&self, company: &str, stage: &str) -> String {
        let new = json!({ "company": { "id": company }, "stage": self.stages.id(stage) });
        add(&self.office, new).await
    }

    pub(super) async fn status(&self, company: &str) -> String {
        let now = self.read(company).await;
        self.statuses.name(now["status"].as_str().unwrap())
    }

    pub(super) async fn stage(&self, id: &str) -> String {
        let now = self.read(id).await;
        self.stages.name(now["stage"].as_str().unwrap())
    }

    /// So many days from today, where the workspace is.
    pub(super) async fn day(&self, from_now: i32) -> String {
        sqlx::query_scalar!(
            r#"SELECT day((now() AT TIME ZONE time_zone)::date + $2::integer) AS "day!"
            FROM workspaces WHERE id = $1"#,
            self.office.business.workspace,
            from_now,
        )
        .fetch_one(self.office.db.pool().unwrap())
        .await
        .unwrap()
    }

    /// The earlier endings of a deal that count: how it ended, when, and why it was lost.
    pub(super) async fn endings(&self, id: &str) -> Vec<(String, String, Option<String>)> {
        let rows = sqlx::query!(
            r#"SELECT day(e.closed) AS "closed!", e.ended AS "ended!", o.name AS "why?" FROM deal_endings e
            LEFT JOIN record_options o ON o.workspace_id = e.workspace_id AND o.id = e.lost_because
            WHERE e.workspace_id = $1 AND e.deal_id = $2 AND e.counts ORDER BY e.number"#,
            self.office.business.workspace,
            id.parse::<Uuid>().unwrap(),
        );
        let rows = rows.fetch_all(self.office.db.pool().unwrap()).await;
        let rows = rows.unwrap().into_iter();
        rows.map(|one| (one.ended, one.closed, one.why)).collect()
    }

    /// When a deal was lost before its present ending, and why, as every answer has it.
    pub(super) async fn lost_before(&self, id: &str) -> (Value, Value) {
        let now = self.read(id).await;
        let why = now["lost_before_because"].as_str();
        let why = why.map(|why| self.reasons.name(why));
        (now["lost_before"].clone(), json!(why))
    }

    pub(super) async fn setting(&self, wanted: bool) {
        let owner = &self.office.business.owner;
        let wish = json!({ "won_makes_customer": wanted });
        let (status, answer) = self.office.post(owner, "crm/settings/change", wish).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{answer}");
    }

    /// The team removes this stage or reason.
    pub(super) async fn removes(&self, option: &Value) {
        let id = option.as_str().unwrap().parse::<Uuid>().unwrap();
        sqlx::query!(
            "UPDATE record_options SET removed_at = now() WHERE id = $1",
            id
        )
        .execute(self.office.db.pool().unwrap())
        .await
        .unwrap();
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_win_is_one_change_with_everything_that_follows_from_it() {
    let sales = Sales::open().await;
    let (office, today) = (&sales.office, sales.day(0).await);
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "Meeting").await;
    let pause = sales.day(9).await;
    sales
        .sets("deal", &id, json!({ "paused_until": pause }))
        .await;
    let saved = sales.wins(&id).await;
    assert_eq!(saved["also"][0]["id"], berg);
    assert_eq!(saved["also"].as_array().unwrap().len(), 1);
    let now = sales.read(&id).await;
    assert_eq!(now["closed"], today);
    assert_eq!(now["paused_until"], Value::Null);
    assert_eq!(sales.status(&berg).await, "Customer");
    let owner = &office.business.owner;
    let marks = [&id, &berg].map(async |id| office.history(owner, id).await[0]["change"].clone());
    let [deal_mark, company_mark] = marks;
    assert_eq!(deal_mark.await, company_mark.await);
    // Whoever is a customer already is not in the next one.
    let other = sales.sells(&berg, "New").await;
    assert_eq!(sales.wins(&other).await["also"], json!([]));
    assert_eq!(stays(office, &sales.stages, &id).await.len(), 2);

    // The same for a deal that is added as won, also with a company that nobody had.
    let lind = company(office, "Lind").await;
    sales.sells(&lind, "Won").await;
    assert_eq!(sales.status(&lind).await, "Customer");
    let new = json!({ "company": { "new": "Solund" }, "stage": sales.stages.id("Won") });
    let id = add(office, new).await;
    let solund = sales.read(&id).await["company"]["id"].clone();
    assert_eq!(sales.status(solund.as_str().unwrap()).await, "Customer");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_win_leaves_whom_it_should_not_change() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    // A contact without a company keeps their own status.
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let status = sales.read(&nora).await["status"].clone();
    let alone = add(office, json!({ "contacts": [{ "id": nora }] })).await;
    sales.wins(&alone).await;
    assert_eq!(sales.read(&nora).await["status"], status);
    // A company in the trash stays as it is.
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "New").await;
    trash(office, "company", &berg, true).await;
    sales.wins(&id).await;
    trash(office, "company", &berg, false).await;
    assert_eq!(sales.status(&berg).await, "Prospect");
    // A deal that comes back was not won again.
    trash(office, "deal", &id, true).await;
    trash(office, "deal", &id, false).await;
    assert_eq!(sales.status(&berg).await, "Prospect");
    // Whoever says the status in the same save is right.
    let id = sales.sells(&berg, "New").await;
    let partner = json!({ "status": sales.statuses.id("Partner") });
    let won = json!({ "stage": sales.stages.id("Won") });
    let (partner, won) = tokio::join!(sales.edits(&berg, &partner), sales.edits(&id, &won));
    let both = json!([
        edit("company", &berg, partner)[0],
        edit("deal", &id, won)[0]
    ]);
    office.save(owner, both).await;
    assert_eq!(sales.status(&berg).await, "Partner");
    // The team does not want it.
    sales.setting(false).await;
    let id = sales.sells(&berg, "New").await;
    assert_eq!(sales.wins(&id).await["also"], json!([]));
    assert_eq!(sales.status(&berg).await, "Partner");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_that_a_won_deal_gets_later_is_a_customer_too() {
    let sales = Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let id = &add(office, json!({ "contacts": [{ "id": nora }] })).await;
    sales.wins(id).await;
    let (berg, lind) = tokio::join!(company(office, "Berg"), company(office, "Lind"));
    let named = json!({ "company": { "id": berg } });
    let named = sales.sets("deal", id, named).await;
    assert_eq!(named["also"][0]["id"], berg);
    assert_eq!(sales.status(&berg).await, "Customer");
    // It was the wrong one.
    let other = json!({ "company": { "id": lind } });
    let corrected = sales.sets("deal", id, other).await;
    assert_eq!(sales.status(&lind).await, "Customer");
    undo(office, &corrected["mark"]).await;
    assert_eq!(sales.status(&lind).await, "Prospect");
    // Whoever changes something else about a won deal wins nothing.
    let partner = json!({ "status": sales.statuses.id("Partner") });
    sales.sets("company", &berg, partner).await;
    let won = sales.stages.id("Won");
    let again = json!([
        { "field": "stage", "saw": won, "want": won },
        { "field": "name", "saw": sales.read(id).await["name"], "want": "Pilot" },
    ]);
    office.save(owner, edit("deal", id, again)).await;
    assert_eq!(sales.status(&berg).await, "Partner");
    // One that is added with the deal says that it became one, for whoever tells of it.
    let news = async |name: &str| {
        let company = json!({ "company": { "new": name } });
        let saved = sales.sets("deal", id, company).await;
        saved["also"][0]["follows"].clone()
    };
    assert_eq!(news("Vik").await, json!(["status"]));
    sales.setting(false).await;
    assert_eq!(news("Dahl").await, Value::Null);
    sales.setting(true).await;
    // An open one makes nobody a customer.
    let open = &sales.sells(&lind, "New").await;
    let solund = company(office, "Solund").await;
    let moves = json!({ "company": { "id": solund } });
    sales.sets("deal", open, moves).await;
    assert_eq!(sales.status(&solund).await, "Prospect");
}

/// Somebody corrects how a deal of last month ended.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_says_how_a_deal_ended_after_all_can_keep_its_day() {
    let sales = Sales::open().await;
    let owner = &sales.office.business.owner;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Won").await;
    let (day, today) = tokio::join!(sales.day(-40), sales.day(0));
    sales.sets("deal", id, json!({ "closed": day })).await;
    let lost = json!({ "stage": sales.stages.id("Lost"), "lost_because": sales.reasons.id("Price"),
        "closed": day });
    let edits = sales.edits(id, &lost).await;
    sales.office.save(owner, edit("deal", id, edits)).await;
    assert_eq!(sales.read(id).await["closed"], day);
    // Whoever names no day means today.
    sales.wins(id).await;
    assert_eq!(sales.read(id).await["closed"], today);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nobody_loses_a_deal_without_a_reason() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let id = sales.sells(&berg, "Proposal").await;
    let lost = sales.stages.id("Lost");
    let new = deal(json!({ "company": { "id": berg }, "stage": lost }));
    assert_eq!(sales.wrong(json!([new])).await, ["lost_because"]);
    assert_eq!(
        sales.refuses(&id, json!({ "stage": lost })).await,
        ["lost_because"]
    );
    // What a contact does in a deal is no reason.
    let roles = Options::of(office, "contacts.role").await;
    let role = json!({ "stage": lost, "lost_because": roles.id("Signs") });
    assert_eq!(sales.refuses(&id, role).await[0], "lost_because");
    let again = sales.day(60).await;
    let all = json!({ "stage": lost, "lost_because": sales.reasons.id("Price"),
        "lost_note": "Too much\nfor a pilot", "try_again_on": again });
    sales.sets("deal", &id, all.clone()).await;
    let now = sales.read(&id).await;
    for field in ["stage", "lost_because", "lost_note", "try_again_on"] {
        assert_eq!(now[field], all[field], "{field}");
    }
    assert_eq!(&now["lost_in"], sales.stages.id("Proposal"));
    assert_eq!(now["closed"], sales.day(0).await);
    assert_eq!(sales.status(&berg).await, "Prospect");
    // The reason can be another one and not none, and the rest is free.
    assert_eq!(
        sales.refuses(&id, json!({ "lost_because": null })).await,
        ["lost_because"]
    );
    let timing = json!({ "lost_because": sales.reasons.id("Timing"), "lost_note": null,
        "try_again_on": null });
    sales.sets("deal", &id, timing).await;
    // An import can bring one without a reason. Whoever opens that again can take it back.
    sqlx::query!(
        "UPDATE deals SET lost_because = NULL WHERE id = $1",
        id.parse::<Uuid>().unwrap(),
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let opened = sales.moves(&id, "Meeting").await;
    let undone = undo(office, &opened["mark"]).await;
    assert_eq!(undone["stayed"], json!([]));
    assert_eq!(&sales.read(&id).await["stage"], lost);
    // One that was won needs a reason as well.
    let id = sales.sells(&berg, "Won").await;
    assert_eq!(
        sales.refuses(&id, json!({ "stage": lost })).await,
        ["lost_because"]
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_a_deal_can_say_depends_on_whether_it_is_open() {
    let sales = Sales::open().await;
    // It is still today there when it is tomorrow in most places.
    sqlx::query!(
        "UPDATE workspaces SET time_zone = 'Pacific/Pago_Pago' WHERE id = $1",
        sales.office.business.workspace,
    )
    .execute(sales.office.db.pool().unwrap())
    .await
    .unwrap();
    let berg = company(&sales.office, "Berg").await;
    let days = [sales.day(-1), sales.day(0), sales.day(1)];
    let [yesterday, today, tomorrow] = days;
    let (yesterday, today, tomorrow) = tokio::join!(yesterday, today, tomorrow);
    let price = sales.reasons.id("Price");
    let open = &sales.sells(&berg, "Meeting").await;
    let won = &sales.sells(&berg, "Won").await;
    let lost = &sales.sells(&berg, "New").await;
    sales.loses(lost, "Timing").await;
    for (id, field, value, fits) in [
        (open, "paused_until", json!(tomorrow), true),
        (open, "paused_until", json!(today), false),
        (won, "paused_until", json!(tomorrow), false),
        (lost, "paused_until", json!(tomorrow), false),
        (open, "lost_because", price.clone(), false),
        (won, "lost_because", price.clone(), false),
        (lost, "lost_because", price.clone(), true),
        (open, "lost_note", json!("Too much"), false),
        (won, "lost_note", json!("Too much"), false),
        (lost, "lost_note", json!("Too much"), true),
        (open, "try_again_on", json!(tomorrow), false),
        (won, "try_again_on", json!(tomorrow), false),
        (lost, "try_again_on", json!(tomorrow), true),
        (open, "closed", json!(yesterday), false),
        (won, "closed", json!(yesterday), true),
        (lost, "closed", json!(yesterday), true),
        (won, "closed", json!(today), true),
        (won, "closed", json!(tomorrow), false),
        (won, "closed", Value::Null, false),
        // Only the save says these.
        (lost, "lost_in", sales.stages.id("Meeting").clone(), false),
        (won, "runs_until", json!(tomorrow), false),
    ] {
        let wish = json!({ field: value });
        if fits {
            sales.sets("deal", id, wish).await;
            assert_eq!(sales.read(id).await[field], value, "{field}");
        } else {
            assert_eq!(sales.refuses(id, wish).await, [field], "{value}");
        }
    }
    // A deal that is added closed keeps to the same.
    let new = |more: Value| {
        let mut all = json!({ "company": { "id": berg }, "stage": sales.stages.id("Won") });
        all.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        json!([deal(all)])
    };
    for (more, field) in [
        (json!({ "lost_because": price }), "lost_because"),
        (json!({ "closed": tomorrow }), "closed"),
        (json!({ "paused_until": tomorrow }), "paused_until"),
    ] {
        assert_eq!(sales.wrong(new(more)).await, [field]);
    }
    let owner = &sales.office.business.owner;
    let saved = sales
        .office
        .save(owner, new(json!({ "closed": yesterday })));
    let id = saved.await["records"][0]["id"].clone();
    assert_eq!(sales.read(id.as_str().unwrap()).await["closed"], yesterday);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_opens_again_where_it_was_and_keeps_how_it_ended() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "Meeting").await;
    let today = sales.day(0).await;
    let (passed, ahead) = tokio::join!(sales.day(-3), sales.day(3));
    sales
        .sets("deal", id, json!({ "expected_close": passed }))
        .await;
    let nowhere = json!({ "stage": null });
    // An open deal has a stage.
    assert_eq!(sales.refuses(id, nowhere.clone()).await, ["stage"]);
    sales.loses(id, "Price").await;
    let note = json!({ "lost_note": "Too much" });
    sales.sets("deal", id, note).await;
    sales.sets("deal", id, nowhere.clone()).await;
    let now = sales.read(id).await;
    assert_eq!(&now["stage"], sales.stages.id("Meeting"));
    assert_eq!(now["lost_before_note"], "Too much");
    for field in ["closed", "lost_because", "lost_in", "expected_close"] {
        assert_eq!(now[field], Value::Null, "{field}");
    }
    let price = ("lost".to_owned(), today.clone(), Some("Price".to_owned()));
    assert_eq!(sales.endings(id).await, std::slice::from_ref(&price));
    assert_eq!(sales.lost_before(id).await, (json!(today), json!("Price")));

    // Straight from one to the other keeps the first one as well.
    sales
        .sets("deal", id, json!({ "expected_close": ahead }))
        .await;
    sales.loses(id, "Timing").await;
    sales.wins(id).await;
    let now = sales.read(id).await;
    assert_eq!(now["lost_because"], Value::Null);
    let timing = ("lost".to_owned(), today.clone(), Some("Timing".to_owned()));
    assert_eq!(sales.endings(id).await, [price.clone(), timing.clone()]);
    let back = sales.loses(id, "No answer").await;
    // It was lost in no open stage.
    assert_eq!(sales.read(id).await["lost_in"], Value::Null);
    let won = ("won".to_owned(), today, None);
    let all = [price, timing, won];
    assert_eq!(sales.endings(id).await, all);
    // An undo takes the ending away as if it had never been, and another one puts it back.
    let undone = undo(&sales.office, &back["mark"]).await;
    assert_eq!(sales.endings(id).await, all[..2]);
    assert_eq!(sales.lost_before(id).await.1, "Timing");
    assert_eq!(sales.stage(id).await, "Won");
    let again = undo(&sales.office, &undone["undo"]).await;
    assert_eq!(sales.endings(id).await, all);
    undo(&sales.office, &again["undo"]).await;
    assert_eq!(sales.endings(id).await, all[..2]);

    // One that was won goes to the last open stage, and keeps a day that is still to come.
    sales.sets("deal", id, nowhere.clone()).await;
    assert_eq!(sales.stage(id).await, "Negotiation");
    assert_eq!(sales.read(id).await["expected_close"], ahead);
    // Any other open stage opens it too.
    sales.loses(id, "Price").await;
    sales.moves(id, "Proposal").await;
    sales.loses(id, "Price").await;
    // The stage that it was lost in is gone.
    sales.removes(sales.stages.id("Proposal")).await;
    sales.sets("deal", id, nowhere).await;
    assert_eq!(sales.stage(id).await, "New");
    let gone = json!({ "stage": sales.stages.id("Proposal") });
    let gone = edit("deal", id, sales.edits(id, &gone).await);
    let problems = sales
        .office
        .refused(&sales.office.business.owner, gone)
        .await;
    assert_eq!(
        (&problems[0]["field"], &problems[0]["reason"]),
        (&"stage".into(), &"removed".into())
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_pause_ends_when_the_deal_moves() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let id = &sales.sells(&berg, "New").await;
    let (soon, later) = tokio::join!(sales.day(5), sales.day(9));
    sales
        .sets("deal", id, json!({ "paused_until": soon }))
        .await;
    let moved = sales.moves(id, "Meeting").await;
    assert_eq!(sales.read(id).await["paused_until"], Value::Null);
    undo(&sales.office, &moved["mark"]).await;
    assert_eq!(sales.read(id).await["paused_until"], soon);
    // Whoever moves and pauses it at once wants both.
    let both = json!({ "stage": sales.stages.id("Proposal"), "paused_until": later });
    sales.sets("deal", id, both).await;
    assert_eq!(sales.read(id).await["paused_until"], later);
    sales
        .sets("deal", id, json!({ "paused_until": null }))
        .await;
    assert_eq!(sales.read(id).await["paused_until"], Value::Null);
    // It is over by itself on its day, and everything else can still be changed.
    let today = sales.day(0).await;
    sqlx::query!(
        "UPDATE deals SET paused_until = $2::text::date WHERE id = $1",
        id.parse::<Uuid>().unwrap(),
        today,
    )
    .execute(sales.office.db.pool().unwrap())
    .await
    .unwrap();
    let paused = json!({ "kind": "deal", "where": [
        { "field": "paused_until", "is": "after", "value": today },
    ] });
    let owner = &sales.office.business.owner;
    let list = sales.office.ok(owner, "records/list", paused).await;
    assert_eq!(list["count"], 0);
    sales.sets("deal", id, json!({ "name": "Pilot" })).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_won_deal_with_an_amount_each_month_runs_until_a_day() {
    let sales = Sales::open().await;
    let berg = company(&sales.office, "Berg").await;
    let value = json!({ "monthly": "600", "months": 6, "currency": "EUR" });
    let new = json!({ "company": { "id": berg }, "stage": sales.stages.id("Won"), "value": value,
        "closed": "2025-08-31" });
    let id = &add(&sales.office, new).await;
    assert_eq!(sales.read(id).await["runs_until"], "2026-02-28");
    let edited = sales
        .sets("deal", id, json!({ "closed": "2025-07-01" }))
        .await;
    assert_eq!(sales.read(id).await["runs_until"], "2026-01-01");
    // It is worked out, so the history has only what somebody changed.
    let replaced = edited["records"][0]["replaced"].as_array().unwrap();
    assert_eq!(replaced.len(), 1);
    let asked = json!({ "kind": "deal", "where": [
        { "field": "runs_until", "is": "before", "value": "2026-01-02" },
    ] });
    let owner = &sales.office.business.owner;
    let list = sales.office.ok(owner, "records/list", asked).await;
    assert_eq!(list["count"], 1);
    sales.loses(id, "Price").await;
    assert_eq!(sales.read(id).await["runs_until"], Value::Null);
}

/// The database cannot tell a won deal from a lost one, so every way that writes one has to.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_way_leads_to_a_won_deal_with_a_reason_for_losing() {
    let sales = Sales::open().await;
    let office = &sales.office;
    let berg = company(office, "Berg").await;
    let fits = async || {
        let wrong = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM deals d
            JOIN record_options o ON o.workspace_id = d.workspace_id AND o.id = d.stage
            WHERE d.workspace_id = $1 AND NOT CASE
                WHEN o.means = 'won' THEN d.closed IS NOT NULL AND d.paused_until IS NULL AND
                    num_nonnulls(d.lost_in, d.lost_because, d.lost_note, d.try_again_on) = 0
                WHEN o.means = 'lost' THEN d.closed IS NOT NULL AND d.lost_because IS NOT NULL
                    AND d.paused_until IS NULL
                ELSE d.closed IS NULL END"#,
            office.business.workspace,
        );
        let wrong = wrong.fetch_one(office.db.pool().unwrap()).await.unwrap();
        assert_eq!(wrong, 0);
    };
    let id = &sales.sells(&berg, "Proposal").await;
    let mut marks = Vec::new();
    marks.push(sales.loses(id, "Price").await["mark"].clone());
    let more = json!({ "lost_note": "Too much", "lost_because": sales.reasons.id("Timing") });
    marks.push(sales.sets("deal", id, more).await["mark"].clone());
    marks.push(sales.wins(id).await["mark"].clone());
    marks.push(sales.moves(id, "Meeting").await["mark"].clone());
    marks.push(sales.loses(id, "No answer").await["mark"].clone());
    marks.push(sales.wins(id).await["mark"].clone());
    // In an order that nobody would choose, each taken back and put in force again, with the trash
    // between them.
    for step in [1, 4, 0, 3, 2, 5, 1, 3, 0] {
        let undone = undo(office, &marks[step]).await;
        fits().await;
        trash(office, "deal", id, true).await;
        let undone = undo(office, &undone["undo"]).await;
        fits().await;
        trash(office, "deal", id, false).await;
        fits().await;
        marks[step] = undone["undo"].clone();
    }

    // What somebody emptied looks the same once the deal is won, and an undo of that brings nothing
    // back that a won deal does not say.
    let id = &sales.sells(&berg, "Proposal").await;
    let day = sales.day(9).await;
    let mut emptied = Vec::new();
    let pause = json!({ "paused_until": day });
    sales.sets("deal", id, pause).await;
    let none = json!({ "paused_until": null });
    emptied.push(("paused_until", sales.sets("deal", id, none).await));
    sales.loses(id, "Price").await;
    for (field, says) in [("lost_note", "Too much"), ("try_again_on", &*day)] {
        sales.sets("deal", id, json!({ field: says })).await;
        let gone = sales.sets("deal", id, json!({ field: null })).await;
        emptied.push((field, gone));
    }
    sales.wins(id).await;
    for (field, gone) in emptied {
        let undone = undo(office, &gone["mark"]).await;
        fits().await;
        assert_eq!(sales.read(id).await[field], Value::Null);
        assert_eq!(undone["stayed"][0]["field"], field, "{undone}");
    }
}

/// Whoever looks at the company second finds the first one done.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_wins_of_one_company_at_once_make_one_customer() {
    let sales = &Sales::open().await;
    for round in 0..12 {
        let name = format!("Berg {round}");
        let berg = company(&sales.office, &name).await;
        let two = tokio::join!(sales.sells(&berg, "New"), sales.sells(&berg, "New"));
        let (first, second) = tokio::join!(sales.wins(&two.0), sales.wins(&two.1));
        let also = [&first, &second].map(|one| one["also"].as_array().unwrap().len());
        assert_eq!(also[0] + also[1], 1);
        // One of them is taken back, while somebody puts the company away or takes back the other.
        let (undone, other) = if round % 2 == 0 {
            (first, two.1)
        } else {
            (second, two.0)
        };
        undo(&sales.office, &undone["mark"]).await;
        assert_eq!(sales.status(&berg).await, "Customer", "{round}");
        assert_eq!(sales.stage(&other).await, "Won");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_that_goes_while_its_deal_is_won_is_in_nobodys_way() {
    let sales = &Sales::open().await;
    let (office, owner) = (&sales.office, &sales.office.business.owner);
    let won = sales.stages.id("Won");
    for round in 0..12 {
        let berg = &company(office, &format!("Berg {round}")).await;
        let id = &sales.sells(berg, "New").await;
        let edits = sales.edits(id, &json!({ "stage": won })).await;
        let win = office.post(owner, "records/save", saving(edit("deal", id, edits)));
        let goes = async {
            if round % 3 == 0 {
                trash(office, "company", berg, true).await;
            } else {
                // It leaves the deal, or another one takes its place while the deal is won.
                let to = if round % 3 == 1 {
                    json!({ "new": format!("Lind {round}") })
                } else {
                    let nora = json!({ "contacts": [{ "new": format!("Nora {round}") }] });
                    let edits = json!([{ "field": "contacts", "want": nora["contacts"][0] }]);
                    office.save(owner, edit("deal", id, edits)).await;
                    Value::Null
                };
                let now = json!([{ "field": "company", "saw": { "id": berg }, "want": to }]);
                office.save(owner, edit("deal", id, now)).await;
            }
        };
        let ((status, answer), ()) = tokio::join!(win, goes);
        assert_eq!(status, StatusCode::OK, "{answer}");
        assert_eq!(sales.stage(id).await, "Won");
        if round % 3 == 0 {
            erase(office, berg).await;
            assert_eq!(sales.read(id).await["company"], Value::Null);
            continue;
        }
        // Whoever was the company at the moment of the win is a customer, and so is the one that
        // takes its place.
        let of_deal = office.history(owner, id).await;
        let revision = |field: &str| {
            let mut all = of_deal.iter().rev();
            all.position(|one| one["fields"].to_string().contains(&format!("\"{field}\"")))
        };
        let had = revision("stage") < revision("company");
        let expected = if had { "Customer" } else { "Prospect" };
        assert_eq!(sales.status(berg).await, expected, "{round}");
        let now = sales.read(id).await["company"]["id"].clone();
        if let Some(lind) = now.as_str() {
            assert_eq!(sales.status(lind).await, "Customer", "{round}");
        }
    }
}
