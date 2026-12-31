//! What every kind gets from the description of its links, with a kind that only the tests have:
//! one link in a column, and several in an order, both with an option on them.
mod about;
mod visits;

use serde_json::{Value, json};
use uuid::Uuid;

use self::visits::{Visits, make};
use super::records::Office;
use crate::native_blocks::crm::KINDS as OURS;
use crate::records::Kinds;

const KINDS: Kinds = &[OURS[0], OURS[1], OURS[2], &Visits];

fn to(company: &Value, purpose: &Value) -> Value {
    json!({ "id": company, "purpose": purpose })
}

fn at(id: &Value, role: Option<&Value>, place: u64) -> Value {
    let mut guest = json!({ "id": id, "place": place });
    if let Some(role) = role {
        guest["role"] = role.clone();
    }
    guest
}

/// One field of a visit from one value to another.
fn edit(id: &Value, field: &str, saw: &Value, want: &Value) -> Value {
    let edit = json!([{ "field": field, "saw": saw, "want": want }]);
    json!([{ "kind": "visit", "id": id, "edit": edit }])
}

fn trash(kind: &str, id: &Value) -> Value {
    json!([{ "kind": kind, "id": id, "trash": true }])
}

fn company(name: &str) -> Value {
    json!({ "kind": "company", "add": { "name": name } })
}

/// The options of a list that every test makes for itself.
async fn options(office: &Office, list: &str, names: [&str; 2]) -> [Value; 2] {
    let ids = names.map(|_| Uuid::new_v4());
    sqlx::query!(
        "INSERT INTO record_options (workspace_id, id, list, name, colour, place)
        SELECT $1, o.id, $2, o.name, 'blue', o.place
        FROM unnest($3::uuid[], $4::text[]) WITH ORDINALITY o (id, name, place)",
        office.business.workspace,
        list,
        &ids,
        &names.map(str::to_owned),
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    ids.map(|id| json!(id))
}

/// Three visits. `Fair` is to Lind for a sale, with a speaker and a second guest. `Call` is to Berg
/// for a repair, with the third guest. `Alone` has nothing.
struct Diary {
    office: Office,
    lind: Value,
    berg: Value,
    /// In the other order than their IDs.
    guests: [Value; 3],
    sale: Value,
    repair: Value,
    speaker: Value,
    helper: Value,
    fair: Value,
    call: Value,
    alone: Value,
}

impl Diary {
    async fn open() -> Self {
        let office = Office::with(KINDS).await;
        make(&office.db).await;
        let owner = &office.business.owner;
        // The first place of each list is not the first letter.
        let [sale, repair] = options(&office, "purpose", ["Sale", "Repair"]).await;
        let [speaker, helper] = options(&office, "guest_role", ["Speaker", "Helper"]).await;
        let contact = |name: &str| json!({ "kind": "contact", "add": { "first_name": name } });
        let people = ["Nora", "Omar", "Ada"].map(contact);
        let all = [vec![company("Lind"), company("Berg")], people.to_vec()].concat();
        let others = office.save(owner, all.into()).await;
        let id = |all: &Value, at: usize| all["records"][at]["id"].clone();
        let mut guests = [2, 3, 4].map(|at| id(&others, at));
        guests.sort_by_key(|id| std::cmp::Reverse(id.to_string()));
        let (lind, berg) = (id(&others, 0), id(&others, 1));
        let speaks = json!({ "id": guests[0], "role": speaker });
        let visits = json!([
            { "kind": "visit", "add": { "name": "Fair", "company": to(&lind, &sale),
                "guests": [speaks, guests[1]] } },
            { "kind": "visit", "add": { "name": "Call", "company": to(&berg, &repair),
                "guests": [guests[2]] } },
            { "kind": "visit", "add": { "name": "Alone" } },
        ]);
        let visits = office.save(owner, visits).await;
        let [fair, call, alone] = [0, 1, 2].map(|at| id(&visits, at));
        Self {
            office,
            lind,
            berg,
            guests,
            sale,
            repair,
            speaker,
            helper,
            fair,
            call,
            alone,
        }
    }

    async fn ok(&self, path: &str, asked: Value) -> Value {
        self.office
            .ok(&self.office.business.owner, path, asked)
            .await
    }

    async fn save(&self, changes: Value) -> Value {
        self.office.save(&self.office.business.owner, changes).await
    }

    async fn read(&self, id: &Value) -> Value {
        let id = id.as_str().unwrap();
        self.office.read(&self.office.business.owner, id).await
    }

    async fn undo(&self, change: &Value) -> Value {
        let asked = json!({ "operation_id": Uuid::new_v4(), "id": change["mark"] });
        self.ok("records/undo", asked).await
    }

    async fn erase(&self, ids: &[&Value]) {
        let erase = json!({ "operation_id": Uuid::new_v4(), "ids": ids });
        self.ok("records/erase", erase).await;
    }

    /// The list of visits, and their names.
    async fn list(&self, more: Value) -> (Vec<String>, Value) {
        let mut asked = json!({ "kind": "visit", "sort": [{ "field": "name" }] });
        let more = more.as_object().unwrap().clone();
        asked.as_object_mut().unwrap().extend(more);
        let list = self.ok("records/list", asked).await;
        let all = list["records"].as_array().unwrap().iter();
        let names = all.map(|one| one["name"].as_str().unwrap().to_owned());
        (names.collect(), list)
    }

    /// The first two guests of the fair, as they were added.
    fn both(&self) -> [Value; 2] {
        let [first, second, _] = &self.guests;
        [at(first, Some(&self.speaker), 1), at(second, None, 2)]
    }
}

fn only(field: &str, is: &str, value: &Value) -> Value {
    json!({ "where": [{ "field": field, "is": is, "value": value }] })
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_kind_says_what_its_links_carry() {
    let diary = Diary::open().await;
    let Diary { lind, sale, .. } = &diary;

    // A page learns from the description what each link says and how to call it.
    let told = diary.ok("records/fields", json!({ "kind": "visit" })).await;
    let fields = told["fields"].as_array().unwrap();
    let field = |name: &str| fields.iter().find(|one| one["field"] == name).unwrap();
    let (company, guests) = (field("company"), field("guests"));
    assert_eq!([&company["type"], &company["kind"]], ["link", "company"]);
    assert_eq!(
        [&company["most"], &guests["most"]],
        [&Value::Null, &json!(5)]
    );
    let ordered = [&company["ordered"], &guests["ordered"]];
    assert_eq!(ordered, [&Value::Null, &json!(true)]);
    let role = &guests["parts"][0];
    let words = ["field", "called", "name", "add", "type"].map(|word| &role[word]);
    assert_eq!(
        words,
        ["guests.role", "role", "Role", "Add a role", "choice"]
    );
    assert_eq!(role["options"][0]["id"], diary.speaker);

    // Saved and shown in the order in which they were given, which is not the one of their IDs.
    let fair = diary.read(&diary.fair).await;
    assert_eq!(fair["company"], to(lind, sale));
    assert_eq!(fair["guests"], json!(diary.both()));

    // An option that is not one of its list, and a record that is not there, are named.
    let third = &diary.guests[2];
    let nobody = json!(Uuid::new_v4());
    for (field, wrong, reason) in [
        ("company", to(lind, &diary.speaker), "invalid"),
        (
            "company",
            json!({ "id": lind, "role": diary.speaker }),
            "invalid",
        ),
        ("company", nobody.clone(), "missing"),
        ("guests", json!({ "id": third, "role": sale }), "invalid"),
        ("guests", nobody, "missing"),
    ] {
        let saw = if field == "company" {
            &fair[field]
        } else {
            &Value::Null
        };
        let change = edit(&diary.fair, field, saw, &wrong);
        let owner = &diary.office.business.owner;
        let problem = &diary.office.refused(owner, change).await[0];
        assert_eq!([&problem["reason"], &problem["field"]], [reason, field]);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn links_of_two_people_merge_and_are_taken_back() {
    let diary = Diary::open().await;
    let Diary {
        lind,
        berg,
        sale,
        repair,
        fair,
        ..
    } = &diary;
    let (office, admin) = (&diary.office, &diary.office.business.admin);
    let [_, second, third] = &diary.guests;
    let both = diary.both();
    let nothing = &Value::Null;

    // Two people add a guest each, and neither hears of the other.
    let came = diary.save(edit(fair, "guests", nothing, third)).await;
    office
        .save(admin, edit(fair, "guests", nothing, third))
        .await;
    let version = &diary.read(fair).await["version"];
    assert_eq!(version, 2, "The same guest twice is no change");
    // A guest gets a role and stays where they were. Nobody has to say the place.
    let role = json!({ "id": second, "role": diary.helper });
    let helped = diary.save(edit(fair, "guests", second, &role)).await;
    let helps = at(second, Some(&diary.helper), 2);
    let all = json!([both[0], helps, at(third, None, 3)]);
    assert_eq!(diary.read(fair).await["guests"], all);
    // Somebody else saw them without one, and gets both values.
    let late = edit(
        fair,
        "guests",
        &both[1],
        &at(second, Some(&diary.speaker), 2),
    );
    let problem = &office.refused(admin, late).await[0];
    assert_eq!(
        (&problem["reason"], &problem["saved"]),
        (&json!("changed"), &helps)
    );
    // One link is one field, whoever it leads to and whatever it says.
    let (was, is) = (to(lind, sale), to(berg, sale));
    let moved = diary.save(edit(fair, "company", &was, &is)).await;
    let late = edit(fair, "company", &was, &to(lind, repair));
    assert_eq!(office.refused(admin, late).await[0]["saved"], is);

    // The history has both values, and names the other record beside it.
    let history = diary.ok("records/history", json!({ "id": fair })).await;
    let change = json!([{ "field": "company", "before": was, "after": is }]);
    assert_eq!(history["entries"][0]["fields"], change);
    let change = json!([{ "field": "guests", "before": both[1], "after": helps }]);
    assert_eq!(history["entries"][1]["fields"], change);
    let mut beside = history["linked"].as_array().unwrap().iter();
    assert!(beside.any(|one| one["kind"] == "company" && one["id"] == *lind));

    // Taken back, each alone. A guest who left comes back where they were.
    for change in [&moved, &helped, &came] {
        diary.undo(change).await;
    }
    let now = diary.read(fair).await;
    assert_eq!((&now["company"], &now["guests"]), (&was, &json!(both)));
    let left = diary.save(edit(fair, "guests", &both[0], nothing)).await;
    diary.save(edit(fair, "guests", nothing, third)).await;
    diary.undo(&left).await;
    let all = json!([both[0], both[1], at(third, None, 3)]);
    assert_eq!(diary.read(fair).await["guests"], all);

    // A company that a visit needs since stays, whoever takes back that it was added.
    let bakery = diary.save(json!([company("Bakery")])).await;
    let needs = &bakery["records"][0]["id"];
    diary
        .save(edit(&diary.alone, "company", nothing, needs))
        .await;
    let stayed = &diary.undo(&bakery).await["stayed"][0]["because"];
    assert_eq!(stayed, "linked");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_goes_by_a_link_and_by_what_it_says() {
    let diary = Diary::open().await;
    let Diary {
        lind,
        sale,
        repair,
        speaker,
        ..
    } = &diary;
    let nothing = &Value::Null;
    let third = json!({ "kind": "visit", "add": { "name": "Tour", "guests": [diary.guests[2]] } });
    diary.save(json!([third])).await;
    for (asked, names) in [
        (only("company", "is", lind), &["Fair"][..]),
        (only("company.purpose", "is", repair), &["Call"]),
        (
            only("company.purpose", "is_not", repair),
            &["Alone", "Fair", "Tour"],
        ),
        (
            only("company.purpose", "empty", nothing),
            &["Alone", "Tour"],
        ),
        (only("guests", "is", &diary.guests[2]), &["Call", "Tour"]),
        (only("guests.role", "is", speaker), &["Fair"]),
        (only("guests.role", "filled", nothing), &["Fair"]),
        (
            json!({ "sort": [{ "field": "company" }] }),
            &["Call", "Fair", "Alone", "Tour"],
        ),
        (
            json!({ "sort": [{ "field": "company.purpose" }] }),
            &["Fair", "Call", "Alone", "Tour"],
        ),
        (
            json!({ "sort": [{ "field": "guests.role" }, { "field": "name" }] }),
            &["Fair", "Alone", "Call", "Tour"],
        ),
        (
            json!({ "search": "sale", "shown": ["company.purpose"] }),
            &["Fair"],
        ),
        (
            json!({ "search": "speak", "shown": ["guests.role"] }),
            &["Fair"],
        ),
    ] {
        let mut found = diary.list(asked.clone()).await.0;
        if asked["sort"].as_array().is_some_and(|by| by.len() == 1) {
            // Those without a link are last, in any order.
            found[2..].sort_unstable();
        }
        assert_eq!(found, names, "{asked}");
    }
    let list = diary.list(only("company.purpose", "is", sale)).await.1;
    assert_eq!(list["depends_on"], json!(["company", "visit"]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_outlives_the_trash_and_not_the_erasing() {
    let diary = Diary::open().await;
    let Diary {
        lind,
        sale,
        speaker,
        fair,
        call,
        ..
    } = &diary;
    let first = &diary.guests[0];
    let [speaks, stays] = diary.both();

    // One in the trash keeps its link, and nobody finds the visit by it. The answer says what it is.
    diary.save(trash("company", lind)).await;
    diary.save(trash("contact", first)).await;
    for gone in [
        only("company", "is", lind),
        only("guests.role", "is", speaker),
    ] {
        assert_eq!(diary.list(gone).await.0, [""; 0]);
    }
    let shown = diary.ok("records/read", json!({ "ids": [fair] })).await;
    assert_eq!(shown["records"][0]["company"], to(lind, sale));
    let beside = shown["linked"].as_array().unwrap().iter();
    let trashed = beside.filter(|one| one["trashed_at"].is_string());
    let mut trashed: Vec<_> = trashed.map(|one| one["kind"].as_str().unwrap()).collect();
    trashed.sort_unstable();
    assert_eq!(trashed, ["company", "contact"]);

    // Once they are erased the visit is without them, and its history says that they were there.
    diary.erase(&[lind, first]).await;
    let now = diary.read(fair).await;
    assert_eq!(
        (&now["company"], &now["guests"]),
        (&Value::Null, &json!([stays]))
    );
    let owner = &diary.office.business.owner;
    let history = diary.office.history(owner, fair.as_str().unwrap()).await;
    assert_eq!(history[0]["version"], now["version"]);
    let change = json!([
        { "field": "company", "before": to(lind, sale), "after": null },
        { "field": "guests", "before": speaks, "after": null },
    ]);
    assert_eq!(history[0]["fields"], change);

    // It can be edited without them, and one with links can be erased itself.
    diary
        .save(edit(fair, "name", &json!("Fair"), &json!("Old fair")))
        .await;
    diary.save(trash("visit", call)).await;
    diary.erase(&[call]).await;
    assert_eq!(diary.read(call).await, Value::Null);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_adds_whom_nobody_has_yet() {
    let diary = Diary::open().await;
    let Diary { fair, berg, .. } = &diary;
    let owner = &diary.office.business.owner;

    // The word of each link is in its description, and the others have none.
    let told = diary.ok("records/fields", json!({ "kind": "visit" })).await;
    let word = |at: usize| &told["fields"][at]["adds"];
    assert_eq!([word(1), word(2)], ["new_company", "new_contact"]);

    // Both are new. The one stands beside what the link says, and the other joins the first.
    let new = |name: &str| json!({ "new": name });
    let mill = json!({ "new": "Mill", "purpose": diary.sale });
    let guests = json!([
        new("Ines Moreau"),
        new("ines@mill.example"),
        diary.guests[0]
    ]);
    let tour = json!({ "name": "Tour", "company": mill, "guests": guests });
    let saved = diary.save(json!([{ "kind": "visit", "add": tour }])).await;
    let also = saved["also"].as_array().unwrap();
    let kinds: Vec<_> = also.iter().map(|one| &one["kind"]).collect();
    assert_eq!(kinds, ["company", "contact", "contact"]);
    let tour = diary.read(&saved["records"][0]["id"]).await;
    assert_eq!(tour["company"], to(&also[0]["id"], &diary.sale));
    let called = [("name", "Ines Moreau"), ("main_email", "ines@mill.example")];
    for (place, (field, called)) in called.into_iter().enumerate() {
        let guest = diary.read(&tour["guests"][place]["id"]).await;
        let says = [&guest[field], &guest["main_company"]];
        assert_eq!(says, [&json!(called), &also[0]["id"]], "{guest}");
    }
    let last = at(&diary.guests[0], None, 3);
    assert_eq!(tour["guests"][2], last);

    // One undo takes all of them back.
    diary.undo(&saved).await;
    for one in also.iter().chain([&saved["records"][0]]) {
        assert!(diary.read(&one["id"]).await["trashed_at"].is_string());
    }

    // Of a visit that is there the company counts that it has now.
    let call = &diary.call;
    let guest = diary
        .save(edit(call, "guests", &Value::Null, &new("Tom Reed")))
        .await;
    let tom = diary.read(&guest["also"][0]["id"]).await;
    assert_eq!(tom["main_company"], *berg);
    // Another company takes the place of the one that is there, and one undo brings that back.
    let was = diary.read(fair).await["company"].clone();
    let moved = diary
        .save(edit(fair, "company", &was, &new("Harbour")))
        .await;
    let harbour = &moved["also"][0]["id"];
    assert_eq!(diary.read(fair).await["company"], json!({ "id": harbour }));
    diary.undo(&moved).await;
    assert_eq!(diary.read(fair).await["company"], was);
    assert!(diary.read(harbour).await["trashed_at"].is_string());

    // Without a company here, a new guest brings the one of their address, as any new contact does.
    let visit = json!([{ "kind": "visit", "add": {
        "name": "Lunch", "guests": [new("tom@quay.example")] } }]);
    let lunch = diary.save(visit).await;
    let [tom, quay] = &lunch["also"].as_array().unwrap()[..] else {
        panic!("There are two new ones: {lunch}");
    };
    let tom = diary.read(&tom["id"]).await;
    assert_eq!(
        [&tom["main_company"], &quay["kind"]],
        [&quay["id"], &json!("company")]
    );
    diary.undo(&lunch).await;
    assert!(diary.read(&quay["id"]).await["trashed_at"].is_string());

    // A name that cannot be one is a problem of the field in which it was typed.
    let long = new(&"n".repeat(201));
    let wrong = edit(fair, "company", &was, &long);
    let problem = &diary.office.refused(owner, wrong).await[0];
    assert_eq!(
        [&problem["at"], &problem["kind"], &problem["reason"]],
        [&json!(0), &json!("visit"), &json!("invalid")]
    );
    assert_eq!(
        [&problem["field"], &problem["want"]],
        [&json!("company"), &long]
    );
}
