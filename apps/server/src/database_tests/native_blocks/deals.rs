//! What a deal keeps to, as a program sends it to the routes.
mod around;
mod endings;
mod erased;
mod followed;
mod kept_rates;
mod options;
mod pipeline;
mod rates;
mod readers;
mod reminders;
mod renewals;
mod taken_back;
mod undone_options;
mod undone_parts;
mod undone_wins;

use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use super::super::accounts::until_waiting;
use super::super::actions::joins;
use super::super::records::{Office, saving};
use super::super::{Business, Person};

/// The options that a new workspace has in a list, by their name.
pub(in super::super) struct Options(Value);

impl Options {
    fn new(options: &Value) -> Self {
        Self(options.clone())
    }

    /// Those of a field, or of a part of one, such as `contacts.role`.
    pub(in super::super) async fn of(office: &Office, field: &str) -> Self {
        let asked = json!({ "kind": "deal" });
        let fields = office.ok(&office.business.owner, "records/fields", asked);
        let fields = fields.await["fields"].take();
        let mut fields = fields.as_array().unwrap().iter().flat_map(|one| {
            let parts = one["parts"].as_array().into_iter().flatten();
            parts.chain([one])
        });
        Self(fields.find(|one| one["field"] == field).unwrap()["options"].clone())
    }

    pub(in super::super) fn id(&self, name: &str) -> &Value {
        let mut all = self.0.as_array().unwrap().iter();
        &all.find(|one| one["name"] == name).unwrap()["id"]
    }

    fn name(&self, id: &str) -> String {
        let mut all = self.0.as_array().unwrap().iter();
        let one = all.find(|one| one["id"] == id).unwrap();
        one["name"].as_str().unwrap().to_owned()
    }
}

pub(super) fn deal(fields: impl Into<Value>) -> Value {
    json!({ "kind": "deal", "add": fields.into() })
}

pub(super) fn edit(kind: &str, id: &str, edits: impl Into<Value>) -> Value {
    json!([{ "kind": kind, "id": id, "edit": edits.into() }])
}

pub(in super::super) async fn add(office: &Office, fields: impl Into<Value>) -> String {
    let saved = office.save(&office.business.owner, json!([deal(fields)]));
    saved.await["records"][0]["id"].as_str().unwrap().to_owned()
}

async fn add_about(office: &Office, contact: &str) -> String {
    add(office, json!({ "contacts": [{ "id": contact }] })).await
}

async fn company(office: &Office, name: &str) -> String {
    let one = json!([{ "kind": "company", "add": { "name": name } }]);
    let saved = office.save(&office.business.owner, one).await;
    saved["records"][0]["id"].as_str().unwrap().to_owned()
}

pub(super) async fn trash(office: &Office, kind: &str, id: &str, trash: bool) {
    let one = json!([{ "kind": kind, "id": id, "trash": trash }]);
    office.save(&office.business.owner, one).await;
}

pub(super) async fn erase(office: &Office, id: &str) {
    let these = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
    let owner = &office.business.owner;
    office.ok(owner, "records/erase", these).await;
}

pub(super) async fn undo(office: &Office, id: &Value) -> Value {
    let asked = json!({ "operation_id": Uuid::new_v4(), "id": id });
    let owner = &office.business.owner;
    office.ok(owner, "records/undo", asked).await
}

/// The names of the deals that a search finds.
async fn found(office: &Office, search: &str) -> Vec<Value> {
    let asked = json!({ "kind": "deal", "search": search });
    let list = office.ok(&office.business.owner, "records/list", asked);
    let list = list.await["records"].take();
    let list = list.as_array().unwrap().iter();
    list.map(|one| one["name"].clone()).collect()
}

/// Every stay of this deal: its stage, and whether it counts. They are in the order in which they
/// began.
async fn stays(office: &Office, stages: &Options, id: &str) -> Vec<(String, bool)> {
    let id = id.parse::<Uuid>().unwrap();
    let rows = sqlx::query!(
        r#"SELECT s.stage::text AS "stage!", s.counts, c.at IS NOT DISTINCT FROM s.entered_at
            AND s.entered_at >= coalesce(max(s.entered_at) OVER earlier, s.entered_at)
            AND s.number = row_number() OVER (ORDER BY s.number) AS "fits!"
        FROM deal_stays s
        JOIN record_changes c ON c.workspace_id = s.workspace_id AND c.revision = s.revision
        WHERE s.workspace_id = $1 AND s.deal_id = $2
        WINDOW earlier AS (ORDER BY s.number ROWS UNBOUNDED PRECEDING EXCLUDE CURRENT ROW)
        ORDER BY s.number"#,
        office.business.workspace,
        id,
    )
    .fetch_all(office.db.pool().unwrap())
    .await
    .unwrap();
    assert!(rows.iter().all(|one| one.fits));
    // The stage of the deal is the last one that counts.
    let now = office.read(&office.business.owner, &id.to_string()).await;
    let last = rows.iter().rev().find(|one| one.counts).unwrap();
    assert_eq!(now["stage"], last.stage);
    let rows = rows.iter();
    rows.map(|one| (stages.name(&one.stage), one.counts))
        .collect()
}

/// Put it into this stage, and give what the save answered.
async fn moves(office: &Office, who: &Person, stages: &Options, id: &str, to: &str) -> Value {
    let now = office.read(who, id).await;
    let to = json!([{ "field": "stage", "saw": now["stage"], "want": stages.id(to) }]);
    office.save(who, edit("deal", id, to)).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_brings_whom_it_is_about_and_is_found_by_them() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let (stages, roles) = tokio::join!(
        Options::of(&office, "stage"),
        Options::of(&office, "contacts.role"),
    );
    let pilot = json!([deal(json!({
        "name": "Pilot", "company": { "new": "Northwind" },
        "contacts": [{ "new": "Nora Lind", "role": roles.id("Decides") }],
        "expected_close": "2031-05-20",
    }))]);
    let saved = office.save(owner, pilot).await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    let new = |kind: &str| {
        let mut also = saved["also"].as_array().unwrap().iter();
        also.find(|one| one["kind"] == kind).unwrap()["id"].clone()
    };
    let (northwind, nora) = (new("company"), new("contact"));
    let now = office.read(owner, id).await;
    let expected = json!({
        "kind": "deal", "id": id, "version": 1, "name": "Pilot", "stage": stages.id("New"),
        "company": { "id": northwind },
        "contacts": [{ "id": nora, "role": roles.id("Decides"), "place": now["contacts"][0]["place"] }],
        "expected_close": "2031-05-20", "owner": owner.account, "added_by": owner.account,
        "created_at": now["created_at"],
        "days_in_stage": { "since": now["days_in_stage"]["since"], "days": 0 },
    });
    assert_eq!(now, expected);

    for word in ["pilot", "northw", "nora li"] {
        assert_eq!(found(&office, word).await, ["Pilot"], "{word}");
    }
    assert_eq!(found(&office, "omar").await, [""; 0]);
    // Whoever is in the trash is nobody that anybody finds something by.
    let nora = nora.as_str().unwrap();
    trash(&office, "contact", nora, true).await;
    assert_eq!(found(&office, "nora").await, [""; 0]);
    trash(&office, "contact", nora, false).await;
    assert_eq!(found(&office, "nora").await, ["Pilot"]);
    assert_eq!(office.read(owner, id).await, now);
    trash(&office, "deal", id, true).await;
    assert_eq!(found(&office, "pilot").await, [""; 0]);
}

/// Whoever remembers the person and not the company finds the deal, whichever columns are shown.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_table_finds_a_deal_by_whom_it_is_with() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let pilot = json!({ "name": "Pilot", "company": { "new": "Northwind" },
        "contacts": [{ "new": "Nora Lind" }] });
    add(&office, pilot).await;
    add(
        &office,
        json!({ "name": "Nora again", "company": { "new": "Berg" } }),
    )
    .await;
    let hits = async |search: &str, shown: Value| {
        let asked = json!({ "kind": "deal", "search": search, "shown": shown });
        let found = office.ok(owner, "records/hits", asked).await;
        let all = found["hits"].as_array().unwrap().iter();
        let at: Vec<_> = all.map(|one| one["fields"].clone()).collect();
        let rows = json!({ "kind": "deal", "search": search, "shown": shown });
        let rows = office.ok(owner, "records/list", rows).await;
        assert_eq!(rows["count"], at.len(), "{search}: {rows}");
        (found["count"].clone(), at)
    };
    let name = json!([0]);
    let few = || json!(["name", "stage"]);
    // One hides it, and then the search stands at the name, once for each deal.
    for (search, count) in [
        ("lind", 1),
        ("northw", 1),
        ("nora", 2),
        ("no", 2),
        ("omar", 0),
    ] {
        let found = (json!(count), vec![name.clone(); count]);
        assert_eq!(hits(search, few()).await, found, "{search}");
    }
    // What is shown has it in its own cell.
    let all = || json!(["name", "company", "contacts"]);
    assert_eq!(hits("lind", all()).await, (json!(1), vec![json!([2])]));
    assert_eq!(hits("northw", all()).await, (json!(1), vec![json!([1])]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_by_contacts_goes_by_the_first_one_who_is_not_in_the_trash() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let person = async |name: &str| office.add(owner, json!({ "first_name": name })).await;
    let (ada, bo, cy) = (person("Ada").await, person("Bo").await, person("Cy").await);
    let berg = company(&office, "Berg").await;
    for (name, all) in [
        ("One", vec![&cy, &ada]),
        ("Two", vec![&bo]),
        ("Three", vec![]),
    ] {
        let all: Vec<_> = all.into_iter().map(|id| json!({ "id": id })).collect();
        let deal = json!({ "name": name, "company": { "id": berg }, "contacts": all });
        add(&office, deal).await;
    }
    let names = async || {
        let by = json!([{ "field": "contacts", "descending": false }]);
        let asked = json!({ "kind": "deal", "sort": by });
        let list = office.ok(owner, "records/list", asked).await;
        let all = list["records"].as_array().unwrap().iter();
        all.map(|one| one["name"].clone()).collect::<Vec<_>>()
    };
    assert_eq!(names().await, ["Two", "One", "Three"]);
    trash(&office, "contact", &cy, true).await;
    assert_eq!(names().await, ["One", "Two", "Three"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_without_a_name_is_called_like_whom_it_is_about() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let berg = company(&office, "Berg").await;
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let mail = json!({ "emails": ["omar@gmail.com"] });
    let omar = office.add(owner, mail).await;
    for (about, name) in [
        (json!({ "company": { "id": berg } }), "Berg"),
        (
            json!({ "contacts": [{ "id": nora }, { "id": omar }] }),
            "Nora",
        ),
        (json!({ "contacts": [{ "id": omar }] }), "omar@gmail.com"),
        (
            json!({ "contacts": [{ "id": nora }], "company": { "new": "Lind" } }),
            "Lind",
        ),
    ] {
        let id = add(&office, about.clone()).await;
        assert_eq!(office.read(owner, &id).await["name"], name, "{about}");
    }
    // Whoever empties the name gets that again, and the history says so.
    let id = add(
        &office,
        json!({ "name": "Pilot", "company": { "id": berg } }),
    )
    .await;
    let empty = json!([{ "field": "name", "saw": "Pilot", "want": null }]);
    office.save(owner, edit("deal", &id, empty)).await;
    assert_eq!(office.read(owner, &id).await["name"], "Berg");
    let said = json!([{ "field": "name", "before": "Pilot", "after": "Berg" }]);
    assert_eq!(office.history(owner, &id).await[0]["fields"], said);
    // It is a name of its own from then on.
    let other = json!([{ "field": "name", "saw": "Berg", "want": "Bergen" }]);
    office.save(owner, edit("company", &berg, other)).await;
    assert_eq!(office.read(owner, &id).await["name"], "Berg");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_name_is_a_problem_only_where_somebody_can_give_one() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let wrong = async |about: Value| {
        let all = office.refused(owner, json!([deal(about)])).await;
        let all = all.iter().map(|one| {
            [&one["field"], &one["reason"]].map(|text| text.as_str().unwrap().to_owned())
        });
        all.collect::<Vec<_>>()
    };
    for (company, why) in [
        (json!({ "id": Uuid::new_v4() }), "missing"),
        (json!({ "new": "x".repeat(1000) }), "invalid"),
    ] {
        assert_eq!(
            wrong(json!({ "company": company })).await,
            [["company", why]]
        );
    }
    assert_eq!(wrong(json!({})).await, [["company", "invalid"]]);
    // Nobody can call a deal like somebody of whom only the number is known.
    let add = json!({ "emails": ["omar@gmail.com"], "phones": ["+420 601 000 001"] });
    let omar = office.add(owner, add).await;
    let gone = json!([{ "field": "emails", "saw": "omar@gmail.com", "want": null }]);
    office.save(owner, edit("contact", &omar, gone)).await;
    let about = json!({ "contacts": [{ "id": omar }] });
    assert_eq!(wrong(about).await, [["name", "invalid"]]);
}

/// Whoever has no name goes by one address everywhere, also where they stand in the way.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_has_no_name_goes_by_their_main_address() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let emails = ["a@one.example", "omar@two.example"];
    let add = json!({ "emails": emails, "main_email": emails[1] });
    let omar = office.add(owner, add).await;
    let id = add_about(&office, &omar).await;
    assert_eq!(office.read(owner, &id).await["name"], emails[1]);
    let twin = json!([{ "kind": "contact", "add": { "emails": [emails[0]] } }]);
    let refused = office.refused(owner, twin).await;
    assert_eq!(refused[0]["has"]["name"], emails[1]);
    let draft = json!({ "draft": { "kind": "contact", "add": { "emails": [emails[0]] } } });
    let similar = office.ok(owner, "records/similar", draft).await;
    assert_eq!(similar["similar"][0]["records"][0]["name"], emails[1]);
}

/// Nobody is shown who is in the trash, so their name comes from there neither.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_takes_no_name_from_the_trash() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let berg = company(&office, "Berg").await;
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let about = json!({ "name": "Pilot", "company": { "id": berg }, "contacts": [{ "id": nora }] });
    let id = add(&office, about).await;
    let emptied = async |now: &str| {
        let empty = json!([{ "field": "name", "saw": now, "want": null }]);
        office.save(owner, edit("deal", &id, empty)).await;
        office.read(owner, &id).await["name"].clone()
    };
    trash(&office, "company", &berg, true).await;
    assert_eq!(emptied("Pilot").await, "Nora");
    // Nobody is left who can give it one.
    trash(&office, "contact", &nora, true).await;
    assert_eq!(emptied("Nora").await, "Nora");
    trash(&office, "company", &berg, false).await;
    assert_eq!(emptied("Nora").await, "Berg");
    // Whoever goes there in the same change is not there either.
    trash(&office, "contact", &nora, false).await;
    let both = json!([
        edit("deal", &id, json!([{ "field": "name", "saw": "Berg", "want": null }]))[0],
        { "kind": "company", "id": berg, "trash": true },
    ]);
    office.save(owner, both).await;
    assert_eq!(office.read(owner, &id).await["name"], "Nora");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_is_about_somebody_until_they_are_erased() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = Options::of(&office, "stage").await;
    let nobody = office
        .refused(owner, json!([deal(json!({ "name": "Pilot" }))]))
        .await;
    let why = |all: &[Value]| all[0]["reason"].clone();
    assert_eq!(
        (why(&nobody), &nobody[0]["field"]),
        ("invalid".into(), &"company".into())
    );

    let berg = company(&office, "Berg").await;
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let link = |id: &str| json!({ "id": id });
    let id = add(
        &office,
        json!({ "company": link(&berg), "contacts": [link(&nora)] }),
    )
    .await;
    let contact = office.read(owner, &id).await["contacts"][0].clone();
    let alone = json!([{ "field": "company", "saw": link(&berg), "want": null }]);
    office.save(owner, edit("deal", &id, alone)).await;
    let last = json!([{ "field": "contacts", "saw": contact, "want": null }]);
    let refused = office.refused(owner, edit("deal", &id, last.clone())).await;
    assert_eq!(
        (why(&refused), &refused[0]["field"]),
        ("invalid".into(), &"contacts".into())
    );
    // Another one in the same change is as good.
    let other = json!([last[0], { "field": "company", "want": link(&berg) }]);
    office.save(owner, edit("deal", &id, other)).await;

    trash(&office, "company", &berg, true).await;
    erase(&office, &berg).await;
    let now = office.read(owner, &id).await;
    assert_eq!(
        (&now["company"], &now["name"]),
        (&Value::Null, &"Berg".into())
    );
    let gone = json!([{ "field": "company", "before": link(&berg), "after": null }]);
    assert_eq!(office.history(owner, &id).await[0]["fields"], gone);
    // It is about nobody now, and can still be changed.
    moves(&office, owner, &stages, &id, "Meeting").await;
    let name = json!([{ "field": "name", "saw": "Berg", "want": "Pilot" }]);
    office.save(owner, edit("deal", &id, name)).await;
    assert_eq!(office.read(owner, &id).await["name"], "Pilot");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_stage_begins_a_stay_and_an_undo_takes_it_out() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = &Options::of(&office, "stage").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    let stayed = async |expected: &[(&str, bool)]| {
        let stays = stays(&office, stages, id).await;
        let stays: Vec<_> = stays
            .iter()
            .map(|(stage, counts)| (&**stage, *counts))
            .collect();
        assert_eq!(stays, expected);
    };
    stayed(&[("New", true)]).await;
    let first = moves(&office, owner, stages, id, "Proposal").await["mark"].clone();
    stayed(&[("New", true), ("Proposal", true)]).await;
    // Something else about it, and the trash, are no stay.
    let name = json!([{ "field": "name", "saw": "Berg", "want": "Pilot" }]);
    office.save(owner, edit("deal", id, name)).await;
    trash(&office, "deal", id, true).await;
    trash(&office, "deal", id, false).await;
    stayed(&[("New", true), ("Proposal", true)]).await;

    let back = undo(&office, &first).await["undo"].clone();
    stayed(&[("New", true), ("Proposal", false)]).await;
    let again = undo(&office, &back).await["undo"].clone();
    stayed(&[("New", true), ("Proposal", true)]).await;
    undo(&office, &again).await;
    stayed(&[("New", true), ("Proposal", false)]).await;
    moves(&office, owner, stages, id, "Meeting").await;
    let proposal = moves(&office, owner, stages, id, "Proposal").await["mark"].clone();
    let all = [
        ("New", true),
        ("Proposal", false),
        ("Meeting", true),
        ("Proposal", true),
    ];
    stayed(&all).await;

    // Whoever moved it since keeps that, and it was in the stage before for as long as it was.
    moves(&office, owner, stages, id, "Negotiation").await;
    let undone = undo(&office, &proposal).await;
    assert_eq!(undone["stayed"][0]["because"], "changed", "{undone}");
    stayed(&[&all[..], &[("Negotiation", true)]].concat()).await;
}

/// It would count again until the next one began, also for the time that the deal was elsewhere.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_old_stay_comes_back_only_as_the_last_one() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = &Options::of(&office, "stage").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    let proposal = moves(&office, owner, stages, id, "Proposal").await["mark"].clone();
    let back = undo(&office, &proposal).await["undo"].clone();
    moves(&office, owner, stages, id, "Negotiation").await;
    moves(&office, owner, stages, id, "New").await;
    let counted = async || {
        let all = stays(&office, stages, id).await.into_iter();
        all.filter(|(_, counts)| *counts)
            .map(|(stage, _)| stage)
            .collect::<Vec<_>>()
    };
    let before = ["New", "Negotiation", "New"];
    assert_eq!(counted().await, before);
    let again = undo(&office, &back).await["undo"].clone();
    let after = ["New", "Negotiation", "New", "Proposal"];
    assert_eq!(counted().await, after);
    // Only the new one goes and comes from here on.
    let away = undo(&office, &again).await["undo"].clone();
    assert_eq!(counted().await, before);
    undo(&office, &away).await;
    assert_eq!(counted().await, after);
    assert_eq!(stays(&office, stages, id).await.len(), 5);
}

/// The page of a deal says them, and the sum is that of the days as people count them.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_days_in_earlier_stages_add_up() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = &Options::of(&office, "stage").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    for stage in ["Meeting", "New", "Meeting", "Proposal"] {
        moves(&office, owner, stages, id, stage).await;
    }
    let undone = moves(&office, owner, stages, id, "Negotiation").await["mark"].clone();
    undo(&office, &undone).await;
    let deal: Uuid = id.parse().unwrap();
    let begins = async |days: &[Option<i32>]| {
        sqlx::query!(
            "UPDATE deal_stays s SET revision = NULL, entered_at =
                ((now() AT TIME ZONE w.time_zone)::date - ($2::integer[])[s.number] + time '23:30')
                    AT TIME ZONE w.time_zone
            FROM workspaces w WHERE w.id = s.workspace_id AND s.deal_id = $1",
            deal,
            days as &[Option<i32>],
        )
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
        office.read(owner, id).await["days_in_stage"].take()
    };
    let [new, meeting] = ["New", "Meeting"].map(|stage| stages.id(stage).as_str().unwrap());
    // In New for 10 and 5 days, in Meeting for 20 and none, and in Proposal since 4 days.
    let days = [39, 29, 9, 4, 4, 1].map(Some);
    let now = begins(&days).await;
    assert_eq!(now["days"], 4);
    assert_eq!(now["before"], json!({ new: 15, meeting: 20 }));
    // Nobody knows when it came to Meeting first, so nobody knows either how long New was.
    let now = begins(&[Some(39), None, Some(9), Some(4), Some(4), Some(1)]).await;
    assert_eq!(now["before"], Value::Null);
}

/// Two servers can have different clocks.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_stay_begins_before_the_one_that_it_ends() {
    let office = Office::open().await;
    let stages = &Options::of(&office, "stage").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    let deal: Uuid = id.parse().unwrap();
    let pool = office.db.pool().unwrap();
    sqlx::query!(
        "UPDATE deal_stays SET entered_at = entered_at + interval '1 hour' WHERE deal_id = $1",
        deal,
    )
    .execute(pool)
    .await
    .unwrap();
    moves(&office, &office.business.owner, stages, id, "Meeting").await;
    let began = sqlx::query_scalar!(
        r#"SELECT moment(entered_at) AS "at!" FROM deal_stays WHERE deal_id = $1 ORDER BY number"#,
        deal,
    );
    let began = began.fetch_all(pool).await.unwrap();
    assert_eq!(began.len(), 2);
    assert_eq!(began[0], began[1]);
}

/// One that closed in the currency of the workspace is not taken for one that closed without a
/// rate, which gets the first that arrives.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_kept_rate_is_whole_and_says_who_gave_it() {
    let office = Office::open().await;
    let id = add(&office, json!({ "company": { "new": "Berg" } })).await;
    let id: Uuid = id.parse().unwrap();
    let day = Some("2026-12-01");
    for (currency, rate, to, of, by, fits) in [
        (Some("EUR"), None, None, None, None, true),
        (
            Some("USD"),
            Some("0.9"),
            Some("EUR"),
            day,
            Some("bank"),
            true,
        ),
        (
            Some("USD"),
            Some("0.9"),
            Some("EUR"),
            day,
            Some("person"),
            true,
        ),
        (Some("EUR"), Some("1"), Some("EUR"), day, None, true),
        (None, None, None, None, None, true),
        // Nobody gave it, or somebody gave none.
        (Some("USD"), Some("0.9"), Some("EUR"), day, None, false),
        (
            Some("EUR"),
            Some("1"),
            Some("EUR"),
            day,
            Some("bank"),
            false,
        ),
        (Some("EUR"), None, None, None, Some("bank"), false),
        (Some("EUR"), Some("0.9"), Some("EUR"), day, None, false),
        // A part of it is missing, or the amount.
        (Some("EUR"), Some("1"), None, day, None, false),
        (Some("USD"), Some("0.9"), None, day, Some("bank"), false),
        (
            Some("USD"),
            Some("0.9"),
            Some("EUR"),
            None,
            Some("bank"),
            false,
        ),
        (Some("EUR"), None, Some("EUR"), day, None, false),
        (None, Some("0.9"), Some("EUR"), day, Some("bank"), false),
        (None, Some("1"), Some("EUR"), day, None, false),
        // No amount can be worked out with these.
        (
            Some("USD"),
            Some("NaN"),
            Some("EUR"),
            day,
            Some("bank"),
            false,
        ),
        (
            Some("USD"),
            Some("Infinity"),
            Some("EUR"),
            day,
            Some("bank"),
            false,
        ),
    ] {
        let now = sqlx::query!(
            "UPDATE deals SET closed = '2026-12-01', once = CASE WHEN $2::text IS NOT NULL THEN 5 END,
                currency = $2, rate = $3::text::numeric, rate_to = $4, rate_of = $5::text::date,
                rate_by = $6 WHERE id = $1",
            id, currency, rate, to, of, by,
        );
        let earlier = sqlx::query!(
            "INSERT INTO deal_endings (workspace_id, deal_id, number, ended, closed, once, currency,
                rate, rate_to, rate_of, rate_by)
            SELECT workspace_id, id, 1 + (SELECT count(*) FROM deal_endings), 'won', '2026-12-01',
                CASE WHEN $2::text IS NOT NULL THEN 5 END, $2, $3::text::numeric, $4,
                $5::text::date, $6 FROM deals WHERE id = $1",
            id, currency, rate, to, of, by,
        );
        for (table, query) in [("deals", now), ("deal_endings", earlier)] {
            let done = query.execute(office.db.pool().unwrap()).await;
            let refused = done
                .as_ref()
                .err()
                .and_then(|error| error.as_database_error());
            assert_eq!(
                done.is_ok(),
                fits,
                "{table} {currency:?} {rate:?} {to:?} {of:?} {by:?}"
            );
            assert!(fits || refused.unwrap().is_check_violation(), "{done:?}");
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_rate_is_a_number_above_nothing() {
    let office = Office::open().await;
    let workspace = office.business.workspace;
    for (rate, fits) in [
        ("0.000001", true),
        ("0", false),
        ("-1", false),
        ("Infinity", false),
        ("NaN", false),
    ] {
        let typed = sqlx::query!(
            "INSERT INTO workspace_currencies (workspace_id, currency, rate)
            VALUES ($1, 'USD', $2::text::numeric)",
            workspace,
            rate,
        );
        let factor = sqlx::query!(
            "INSERT INTO currency_factors (workspace_id, currency, factor)
            VALUES ($1, 'USD', $2::text::numeric)",
            workspace,
            rate,
        );
        let bank = sqlx::query!(
            "INSERT INTO bank_rates (currency, day, rate)
            VALUES ('USD', '2026-12-01', $1::text::numeric)",
            rate,
        );
        for (table, query) in [("typed", typed), ("factor", factor), ("bank", bank)] {
            let done = query.execute(office.db.pool().unwrap()).await;
            assert_eq!(done.is_ok(), fits, "{table} {rate}");
            let refused = done.err();
            let refused = refused.as_ref().and_then(|error| error.as_database_error());
            assert!(
                fits || refused.unwrap().is_check_violation(),
                "{table} {rate}"
            );
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_moves_a_deal_second_hears_who_moved_it_where() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let stages = &Options::of(&office, "stage").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    let to = |from: &str, to: &str| json!([{ "field": "stage", "saw": stages.id(from), "want": stages.id(to) }]);
    office
        .save(admin, edit("deal", id, to("New", "Meeting")))
        .await;
    let [problem] = &office
        .refused(owner, edit("deal", id, to("New", "Proposal")))
        .await[..]
    else {
        panic!("One of the two came first");
    };
    assert_eq!(problem["reason"], "changed");
    assert_eq!(&problem["saved"], stages.id("Meeting"));
    let entry = &office.history(owner, id).await[0];
    assert_eq!(problem["changed"]["person"], entry["person"]);
    assert_eq!(problem["changed"]["at"], entry["at"]);
    assert_eq!(problem["changed"]["agent"], Value::Null);
    assert_eq!(stays(&office, stages, id).await.len(), 2);
    // Whoever wants what it says already has it.
    let same = office
        .save(owner, edit("deal", id, to("New", "Meeting")))
        .await;
    assert_eq!(same["revision"], Value::Null);

    // An agent works in a terminal and has a name of its own.
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1",
        admin.account,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let mut asked = saving(edit("deal", id, to("Meeting", "Negotiation")));
    asked["agent"] = "Helper".into();
    office.ok(admin, "records/save", asked).await;
    let problems = office
        .refused(owner, edit("deal", id, to("Meeting", "New")))
        .await;
    assert_eq!(problems[0]["changed"]["agent"], "Helper");
    assert_eq!(problems[0]["changed"]["person"], entry["person"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_role_is_a_value_with_a_history() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let roles = Options::of(&office, "contacts.role").await;
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let omar = office.add(owner, json!({ "first_name": "Omar" })).await;
    let both = json!({ "contacts": [{ "id": nora }, { "id": omar }] });
    let id = add(&office, both).await;
    let before = office.read(owner, &id).await["contacts"].clone();
    let mut signs = before[0].clone();
    signs["role"] = roles.id("Signs").clone();
    let role = json!([{ "field": "contacts", "saw": before[0], "want": signs }]);
    let saved = office.save(owner, edit("deal", &id, role)).await;
    let now = json!([signs, before[1]]);
    assert_eq!(
        office.read(owner, &id).await["contacts"],
        now,
        "In the same order"
    );
    let entry = office.history(owner, &id).await[0]["fields"].clone();
    assert_eq!(entry[0]["after"]["role"], *roles.id("Signs"));
    undo(&office, &saved["mark"]).await;
    assert_eq!(office.read(owner, &id).await["contacts"], before);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_only_reads_changes_no_deal() {
    let office = Office::open().await;
    let viewer = &joins(&office.db, &office.business, "viewer").await;
    let id = &add(&office, json!({ "company": { "new": "Berg" } })).await;
    let now = office.read(viewer, id).await;
    assert_eq!(now["name"], "Berg");
    let name = json!([{ "field": "name", "saw": "Berg", "want": "Pilot" }]);
    for asked in [
        json!([deal(json!({ "company": now["company"] }))]),
        edit("deal", id, name),
        json!([{ "kind": "deal", "id": id, "trash": true }]),
    ] {
        let (status, _) = office.post(viewer, "records/save", saving(asked)).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }
    assert_eq!(office.read(viewer, id).await, now);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_deals_with_one_name_are_alike_only_at_one_company() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let [berg, lind] = [
        company(&office, "Berg").await,
        company(&office, "Lind").await,
    ];
    let pilot = |at: &str| json!({ "name": "Pilot", "company": { "id": at } });
    let id = add(&office, pilot(&berg)).await;
    for (at, expected) in [(&berg, true), (&lind, false)] {
        let draft = json!({ "draft": deal(pilot(at)) });
        let said = office.ok(owner, "records/similar", draft).await;
        assert_eq!(said.to_string().contains(&id), expected, "{said}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_erased_deal_leaves_its_place_in_the_order() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let stages = Options::of(&office, "stage").await;
    let mut ids = Vec::new();
    for name in ["One", "Two", "Three"] {
        ids.push(
            add(
                &office,
                json!({ "name": name, "company": { "new": "Berg" } }),
            )
            .await,
        );
    }
    let pool = office.db.pool().unwrap();
    let order: Vec<Uuid> = ids.iter().rev().map(|id| id.parse().unwrap()).collect();
    let stage: Uuid = stages.id("New").as_str().unwrap().parse().unwrap();
    sqlx::query!(
        "INSERT INTO deal_orders (workspace_id, stage, deals) VALUES ($1, $2, $3)",
        office.business.workspace,
        stage,
        &order,
    )
    .execute(pool)
    .await
    .unwrap();
    trash(&office, "deal", &ids[1], true).await;
    erase(&office, &ids[1]).await;
    let left = sqlx::query_scalar!(
        "SELECT deals FROM deal_orders WHERE workspace_id = $1",
        office.business.workspace,
    );
    let left = left.fetch_one(pool).await.unwrap();
    assert_eq!(left, [order[0], order[2]]);
    let what = office.history(owner, &ids[1]).await;
    let what: Vec<_> = what.iter().map(|one| &one["what"]).collect();
    assert_eq!(what, ["erased", "deleted", "added"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_undo_leaves_whom_a_deal_still_needs() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let add_one = async |kind: &str, fields: Value| {
        let one = json!([{ "kind": kind, "add": fields }]);
        let saved = office.save(owner, one).await;
        (saved["records"][0]["id"].clone(), saved["mark"].clone())
    };
    let berg = add_one("company", json!({ "name": "Berg" })).await;
    let nora = add_one("contact", json!({ "first_name": "Nora" })).await;
    let about = json!({ "company": { "id": berg.0 }, "contacts": [{ "id": nora.0 }] });
    let (deal, added) = add_one("deal", about).await;
    for (id, mark) in [&berg, &nora] {
        let undone = undo(&office, mark).await;
        assert_eq!(undone["stayed"][0]["because"], "linked", "{undone}");
        let there = office.read(owner, id.as_str().unwrap()).await;
        assert_eq!(there["trashed_at"], Value::Null);
    }
    // Once the deal is gone, nobody needs them.
    undo(&office, &added).await;
    assert!(office.read(owner, deal.as_str().unwrap()).await["trashed_at"].is_string());
}

/// Another server can save a deal with somebody while they are erased.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
#[expect(
    clippy::disallowed_methods,
    reason = "the other server holds its transaction until somebody waits"
)]
async fn whoever_erases_somebody_waits_for_a_deal_that_gets_them() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let berg = company(&office, "Berg").await;
    let nora = office.add(owner, json!({ "first_name": "Nora" })).await;
    let id = add(&office, json!({ "company": { "new": "Lind" } })).await;
    let deal: Uuid = id.parse().unwrap();
    for (kind, who) in [("company", &berg), ("contact", &nora)] {
        trash(&office, kind, who, true).await;
        let mut held = office.db.pool().unwrap().begin().await.unwrap();
        let to: Uuid = who.parse().unwrap();
        let link = if kind == "company" {
            sqlx::query!("UPDATE deals SET company = $2 WHERE id = $1", deal, to)
        } else {
            sqlx::query!(
                "INSERT INTO deal_contacts (workspace_id, deal_id, contact_id, place)
                SELECT workspace_id, id, $2, 1 FROM deals WHERE id = $1",
                deal,
                to,
            )
        };
        link.execute(&mut *held).await.unwrap();
        tokio::join!(erase(&office, who), async {
            until_waiting(&mut held, 1).await;
            held.commit().await.unwrap();
        });
        let entry = &office.history(owner, &id).await[0]["fields"][0];
        assert_eq!(entry["before"]["id"], **who, "{kind}");
    }
}
