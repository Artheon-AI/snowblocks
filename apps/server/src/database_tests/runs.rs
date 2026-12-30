//! The lines about what an agent changed: over the pages of its person and on each record. Each
//! reason for which one goes has a test, seen by the person of the agent and by somebody else.
mod left;
mod parts;

use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::time::{Duration, Instant, sleep};
use uuid::Uuid;

use super::Person;
use super::actions::joins;
use super::native_blocks::deals::{Options, add as add_deal};
use super::records::Office;
use super::undo::{agent, at_a_terminal, contact, edit, undo};

/// So many minutes.
const DAY: i32 = 24 * 60;

/// An owner and an admin, each with an agent, and two contacts.
struct Lines {
    office: Office,
    nora: Value,
    omar: Value,
}

impl Lines {
    async fn open() -> Self {
        let office = Office::open().await;
        let (owner, admin) = (&office.business.owner, &office.business.admin);
        at_a_terminal(&office, owner).await;
        at_a_terminal(&office, admin).await;
        let add = |name: &str| {
            contact(json!({ "first_name": name, "last_name": "Lind",
            "location": "Oslo", "emails": [format!("{name}@lind.example")], "companies": [] }))
        };
        let saved = office.save(owner, json!([add("Nora"), add("Omar")])).await;
        let [nora, omar] = [0, 1].map(|at| saved["records"][at]["id"].clone());
        Self { office, nora, omar }
    }

    fn owner(&self) -> &Person {
        &self.office.business.owner
    }

    fn admin(&self) -> &Person {
        &self.office.business.admin
    }

    /// The agent of the owner moves Nora to Rome and calls her Berg.
    async fn moves(&self) -> Value {
        let both = json!([
            says("location", "Oslo", "Rome"),
            says("last_name", "Lind", "Berg")
        ]);
        let saved = agent(&self.office, self.owner(), json!([edit(&self.nora, both)])).await;
        self.run(&saved).await
    }

    async fn run(&self, saved: &Value) -> Value {
        let mark = json!({ "id": saved["mark"] });
        let told = self.office.ok(self.owner(), "records/history", mark).await;
        told["entries"][0]["run"].clone()
    }

    async fn news(&self, who: &Person, more: Value) -> Value {
        let list = self
            .office
            .ok(who, "records/list", json!({ "kind": "contact" }))
            .await;
        let start = json!({ "position": 0, "mark": self.office.business.workspace.to_string() });
        let mut records = json!({ "revision": list["revision"], "mark": list["mark"], "runs": "" });
        records
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        let asked = json!({ "after": 0, "seen": [start], "wait": false, "records": records });
        self.office.ok(who, "blocks/changes", asked).await["records"]["runs"].clone()
    }

    /// The line over the pages of somebody: the run and what it did.
    async fn own(&self, who: &Person) -> Value {
        self.news(who, json!({})).await["own"].clone()
    }

    /// The lines on a record, and that an open page may still show them.
    async fn on(&self, who: &Person, id: &Value) -> Vec<Value> {
        let read = self
            .office
            .ok(who, "records/read", json!({ "ids": [id], "runs": true }))
            .await;
        let all = read["runs"][id.as_str().unwrap()].as_array().cloned();
        let all: Vec<_> = all.unwrap_or_default();
        let all: Vec<_> = all
            .into_iter()
            .filter(|one| one["recent"] == true)
            .collect();
        let news = self.news(who, json!({})).await;
        let live = news["live"].as_array().cloned().unwrap_or_default();
        for one in &all {
            assert!(
                live.iter().any(|run| run["run"] == one["run"]),
                "{one} {news}"
            );
        }
        all
    }

    /// Nobody has a line about anything.
    async fn nothing(&self) {
        for who in [self.owner(), self.admin()] {
            assert_eq!(self.own(who).await, Value::Null);
            for id in [&self.nora, &self.omar] {
                assert_eq!(self.on(who, id).await, Vec::<Value>::new());
            }
        }
    }

    async fn keep(&self, who: &Person, run: &Value) -> StatusCode {
        self.office
            .post(who, "records/run/keep", json!({ "run": run }))
            .await
            .0
    }

    async fn takes_back(&self, who: &Person, run: &Value, part: Value) -> Value {
        let mut asked = json!({ "operation_id": Uuid::new_v4(), "id": run });
        asked
            .as_object_mut()
            .unwrap()
            .extend(part.as_object().unwrap().clone());
        self.office.ok(who, "records/undo", asked).await
    }

    async fn says(&self, id: &Value, field: &str) -> Value {
        self.office.read(self.owner(), id.as_str().unwrap()).await[field].clone()
    }
}

fn says(field: &str, saw: &str, want: &str) -> Value {
    json!({ "field": field, "saw": saw, "want": want })
}

/// The fields in a line, and whether each still says what the agent made of it.
fn fields(line: &Value) -> Vec<(String, bool)> {
    let mut all: Vec<_> = line["values"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| {
            (
                one["field"].as_str().unwrap().to_owned(),
                one["stands"] == true,
            )
        })
        .collect();
    all.sort();
    all
}

fn counted(kind: &str, values: i64, records: i64, added: i64) -> Value {
    json!([{ "kind": kind, "values": values, "records": records, "added": added,
        "deleted": 0, "restored": 0 }])
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn its_person_has_a_line_over_the_pages_and_everybody_one_on_the_record() {
    let lines = Lines::open().await;
    // What a person does themselves is no run.
    lines.nothing().await;
    let run = lines.moves().await;
    let own = lines.own(lines.owner()).await;
    assert_eq!((&own["run"], &own["agent"]), (&run, &"Helper".into()));
    assert_eq!(own["did"], counted("contact", 2, 1, 0));
    assert!(own["quiet"].as_i64().unwrap() < 20_000, "{own}");
    assert_eq!(lines.own(lines.admin()).await, Value::Null);
    let viewer = &joins(&lines.office.db, &lines.office.business, "viewer").await;
    for who in [lines.owner(), lines.admin(), viewer] {
        let [line] = &lines.on(who, &lines.nora).await[..] else {
            panic!("One line")
        };
        assert_eq!(line["run"], run);
        assert!(
            line["person"]["username"]
                .as_str()
                .unwrap()
                .starts_with("owner-")
        );
        assert_eq!(
            fields(line),
            [("last_name".into(), true), ("location".into(), true)]
        );
        let location = line["values"]
            .as_array()
            .unwrap()
            .iter()
            .find(|one| one["field"] == "location");
        assert_eq!(
            location.unwrap()["parts"],
            json!([{ "field": "location", "before": "Oslo", "after": "Rome" }])
        );
        assert_eq!(lines.on(who, &lines.omar).await.len(), 0);
    }
    // The same in a list, and nothing where nobody asked for it.
    let listed = json!({ "kind": "contact", "runs": true });
    let listed = lines.office.ok(viewer, "records/list", listed).await;
    assert_eq!(listed["runs"].as_object().unwrap().len(), 1);
    let plain = lines
        .office
        .ok(viewer, "records/list", json!({ "kind": "contact" }))
        .await;
    assert_eq!(plain["runs"], Value::Null);
    // The window has the same, record by record.
    let read = lines
        .office
        .ok(viewer, "records/run", json!({ "run": run }))
        .await;
    assert_eq!(read["did"], own["did"]);
    assert_eq!(read["records"][0]["id"], lines.nora);
    assert_eq!(read["records"][0]["values"].as_array().unwrap().len(), 2);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_goes_for_everybody_once_its_person_kept_the_changes() {
    let lines = Lines::open().await;
    let run = lines.moves().await;
    // Nobody decides that for somebody else, and an agent does not decide it at all.
    assert_eq!(lines.keep(lines.admin(), &run).await, StatusCode::NOT_FOUND);
    assert_eq!(
        lines
            .keep(lines.owner(), &Uuid::new_v4().to_string().into())
            .await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(lines.on(lines.admin(), &lines.nora).await.len(), 1);

    // An open page of somebody else hears of it, although no record changed.
    let known = lines.news(lines.admin(), json!({})).await["mark"].clone();
    let list = json!({ "kind": "contact" });
    let list = lines.office.ok(lines.admin(), "records/list", list).await;
    let start = json!({ "position": 0, "mark": lines.office.business.workspace.to_string() });
    let wait = json!({ "after": 0, "seen": [start], "wait": true, "records":
        { "revision": list["revision"], "mark": list["mark"], "runs": known } });
    let started = Instant::now();
    let (heard, kept) = tokio::join!(
        lines.office.ok(lines.admin(), "blocks/changes", wait),
        async {
            sleep(Duration::from_millis(300)).await;
            lines.keep(lines.owner(), &run).await
        }
    );
    assert_eq!(kept, StatusCode::NO_CONTENT);
    assert!(started.elapsed() < Duration::from_secs(4), "Nobody woke it");
    assert_eq!(heard["records"]["runs"]["live"], json!([]));
    assert_eq!(heard["records"]["revision"], list["revision"]);
    lines.nothing().await;
    assert_eq!(
        lines.keep(lines.owner(), &run).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(lines.says(&lines.nora, "location").await, "Rome");
}

/// What was kept is what the person saw. The agent may go on right after it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_an_agent_does_after_its_changes_were_kept_has_a_line_of_its_own() {
    let lines = Lines::open().await;
    let kept = lines.moves().await;
    lines.keep(lines.owner(), &kept).await;
    let more = json!([edit(
        &lines.nora,
        json!([says("first_name", "Nora", "Ina")])
    )]);
    let more = agent(&lines.office, lines.owner(), more).await;
    let more = lines.run(&more).await;
    assert_ne!(more, kept);
    assert_eq!(lines.own(lines.owner()).await["run"], more);
    let line = lines.on(lines.admin(), &lines.nora).await;
    assert_eq!(line[0]["run"], more);
    assert_eq!(fields(&line[0]), [("first_name".to_owned(), true)]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_goes_once_a_newer_run_of_its_person_began() {
    let lines = Lines::open().await;
    let older = lines.moves().await;
    // Ten minutes without a change end a run.
    lines.office.wait(DAY).await;
    let moved = json!([edit(
        &lines.omar,
        json!([says("location", "Oslo", "Bergen")])
    )]);
    let newer = agent(&lines.office, lines.owner(), moved).await;
    let newer = lines.run(&newer).await;
    assert_ne!(older, newer);
    assert_eq!(lines.own(lines.owner()).await["run"], newer);
    for who in [lines.owner(), lines.admin()] {
        assert_eq!(lines.on(who, &lines.nora).await.len(), 0);
        assert_eq!(lines.on(who, &lines.omar).await[0]["run"], newer);
    }
    // The older one stays away, also once the newer one is taken back.
    undo(&lines.office, lines.owner(), &newer).await;
    lines.nothing().await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_goes_once_nothing_that_it_is_about_still_stands() {
    let lines = Lines::open().await;
    let run = lines.moves().await;
    let office = &lines.office;
    // Somebody changes one of the two values, and then the other one.
    let later = json!([edit(&lines.nora, json!([says("location", "Rome", "Pisa")]))]);
    office.save(lines.admin(), later).await;
    for who in [lines.owner(), lines.admin()] {
        let line = &lines.on(who, &lines.nora).await[0];
        assert_eq!(
            fields(line),
            [("last_name".into(), true), ("location".into(), false)]
        );
    }
    let later = json!([edit(
        &lines.nora,
        json!([says("last_name", "Berg", "Holm")])
    )]);
    office.save(lines.admin(), later).await;
    for who in [lines.owner(), lines.admin()] {
        assert_eq!(lines.on(who, &lines.nora).await.len(), 0);
    }
    // Over the pages it stays, because its person has not seen that yet.
    let own = lines.own(lines.owner()).await;
    assert_eq!(
        (&own["run"], &own["did"]),
        (&run, &counted("contact", 2, 1, 0))
    );
    // Whoever types what was there before has taken it back.
    let back = json!([edit(
        &lines.nora,
        json!([
            says("location", "Pisa", "Oslo"),
            says("last_name", "Holm", "Lind")
        ])
    )]);
    office.save(lines.admin(), back).await;
    lines.nothing().await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_goes_once_all_of_it_was_taken_back() {
    let lines = Lines::open().await;
    let run = lines.moves().await;
    let undone = undo(&lines.office, lines.admin(), &run).await;
    lines.nothing().await;
    // Whoever undoes the undo has the changes again, and the line with them.
    undo(&lines.office, lines.admin(), &undone["undo"]).await;
    assert_eq!(lines.own(lines.owner()).await["run"], run);
    assert_eq!(lines.on(lines.admin(), &lines.nora).await.len(), 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_on_a_record_goes_after_seven_days() {
    let lines = Lines::open().await;
    let run = lines.moves().await;
    lines.office.wait(6 * DAY).await;
    assert_eq!(lines.on(lines.admin(), &lines.nora).await.len(), 1);
    let known = lines.news(lines.admin(), json!({})).await["mark"].clone();
    lines.office.wait(DAY).await;
    for who in [lines.owner(), lines.admin()] {
        assert_eq!(lines.on(who, &lines.nora).await.len(), 0);
    }
    // An open page hears it with the next answer.
    let news = lines.news(lines.admin(), json!({ "runs": known })).await;
    assert_eq!(news["live"], json!([]));
    // Over the pages it waits until its person was there, and so do their marks on the values.
    assert_eq!(lines.own(lines.owner()).await["run"], run);
    let marks = |who| {
        lines.office.ok(
            who,
            "records/read",
            json!({ "ids": [lines.nora], "runs": true }),
        )
    };
    let id = lines.nora.as_str().unwrap();
    assert_eq!(marks(lines.owner()).await["runs"][id][0]["recent"], false);
    assert_eq!(marks(lines.admin()).await["runs"], Value::Null);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_newest_of_two_agents_comes_first_on_a_record() {
    let lines = Lines::open().await;
    let first = lines.moves().await;
    let moved = json!([edit(&lines.nora, json!([says("location", "Rome", "Pisa")]))]);
    let second = agent(&lines.office, lines.admin(), moved).await;
    let second = lines.run(&second).await;
    for who in [lines.owner(), lines.admin()] {
        let all = lines.on(who, &lines.nora).await;
        let runs: Vec<_> = all.iter().map(|one| &one["run"]).collect();
        assert_eq!(runs, [&second, &first]);
        assert_eq!(
            fields(&all[1]),
            [("last_name".into(), true), ("location".into(), false)]
        );
    }
    // Each has only their own over the pages.
    assert_eq!(lines.own(lines.owner()).await["run"], first);
    assert_eq!(lines.own(lines.admin()).await["run"], second);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_value_goes_back_by_itself_and_so_does_a_record() {
    let lines = Lines::open().await;
    let office = &lines.office;
    // One change of the agent is about both contacts.
    let both = json!([
        edit(
            &lines.nora,
            json!([says("location", "Oslo", "Rome"), says("last_name", "Lind", "Berg"),
            { "field": "emails", "want": "nora@berg.example" },
            { "field": "main_email", "saw": "Nora@lind.example", "want": "nora@berg.example" }])
        ),
        edit(&lines.omar, json!([says("location", "Oslo", "Rome")])),
    ]);
    let run = agent(office, lines.owner(), both).await;
    let run = lines.run(&run).await;
    assert_eq!(
        lines.own(lines.owner()).await["did"],
        counted("contact", 4, 2, 0)
    );

    let asked = json!({ "operation_id": Uuid::new_v4(), "id": run, "record": lines.nora,
        "field": "emails" });
    let undone = office
        .ok(lines.admin(), "records/undo", asked.clone())
        .await;
    assert_eq!(
        [&undone["changes"], &undone["records"], &undone["left"]],
        [1, 1, 0]
    );
    assert_eq!(
        lines.says(&lines.nora, "emails").await,
        json!(["Nora@lind.example"])
    );
    assert_eq!(
        lines.says(&lines.nora, "main_email").await,
        "Nora@lind.example"
    );
    assert_eq!(lines.says(&lines.nora, "location").await, "Rome");
    let line = &lines.on(lines.admin(), &lines.nora).await[0];
    assert_eq!(
        fields(line),
        [("last_name".into(), true), ("location".into(), true)]
    );
    // The same request says the same, and another one with its ID is refused.
    assert_eq!(
        office
            .ok(lines.admin(), "records/undo", asked.clone())
            .await,
        undone
    );
    let mut other = asked;
    other["field"] = "location".into();
    assert_eq!(
        office.post(lines.admin(), "records/undo", other).await.0,
        StatusCode::CONFLICT
    );

    // What somebody changed since stays as it is.
    let later = json!([edit(&lines.nora, json!([says("location", "Rome", "Pisa")]))]);
    office.save(lines.admin(), later).await;
    let back = lines
        .takes_back(lines.owner(), &run, json!({ "record": lines.nora }))
        .await;
    assert_eq!(lines.says(&lines.nora, "location").await, "Pisa");
    assert_eq!(lines.says(&lines.nora, "last_name").await, "Lind");
    for who in [lines.owner(), lines.admin()] {
        assert_eq!(lines.on(who, &lines.nora).await.len(), 0);
        assert_eq!(lines.on(who, &lines.omar).await.len(), 1);
    }
    assert_eq!(lines.says(&lines.omar, "location").await, "Rome");
    // It is a change like any other, so it can be undone as well.
    let last = &office
        .history(lines.owner(), lines.nora.as_str().unwrap())
        .await[0];
    assert_eq!(
        (&last["undoes"], &last["run"]),
        (&Value::Null, &Value::Null)
    );
    undo(office, lines.owner(), &last["id"]).await;
    assert_eq!(back["change"], last["id"]);
    assert_eq!(lines.on(lines.owner(), &lines.nora).await.len(), 1);

    let viewer = &joins(&office.db, &office.business, "viewer").await;
    let asked = json!({ "operation_id": Uuid::new_v4(), "id": run, "record": lines.omar });
    assert_eq!(
        office.post(viewer, "records/undo", asked).await.0,
        StatusCode::FORBIDDEN
    );
    let wrong =
        json!({ "operation_id": Uuid::new_v4(), "id": Uuid::new_v4(), "record": lines.omar });
    assert_eq!(
        office.post(lines.owner(), "records/undo", wrong).await.0,
        StatusCode::NOT_FOUND
    );
    let wrong = json!({ "operation_id": Uuid::new_v4(), "id": run, "field": "location" });
    assert_eq!(
        office.post(lines.owner(), "records/undo", wrong).await.0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stage_that_goes_back_keeps_its_days_and_what_came_with_it_goes() {
    let lines = Lines::open().await;
    let office = &lines.office;
    let stages = Options::of(office, "stage").await;
    let id = add_deal(
        office,
        json!({ "name": "Pilot", "company": { "new": "Lind" },
        "stage": stages.id("Meeting") }),
    )
    .await;
    office.wait(3 * DAY).await;
    sqlx::query!(
        "UPDATE deal_stays SET entered_at = entered_at - interval '3 days'
        WHERE workspace_id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let won = json!([{ "kind": "deal", "id": id, "edit": [
        { "field": "stage", "saw": stages.id("Meeting"), "want": stages.id("Won") }] },
        contact(json!({ "first_name": "Ida" }))]);
    let run = agent(office, lines.owner(), won).await;
    let run = lines.run(&run).await;
    let id = &json!(id);
    // The day on which it closed is nothing that the agent decided. The company became a customer.
    assert_eq!(
        fields(&lines.on(lines.admin(), id).await[0]),
        [("stage".into(), true)]
    );
    let did = lines.own(lines.owner()).await["did"].clone();
    assert_eq!(
        did,
        json!([
            counted("company", 1, 1, 0)[0],
            counted("contact", 0, 0, 1)[0],
            counted("deal", 1, 1, 0)[0]
        ])
    );
    lines
        .takes_back(
            lines.owner(),
            &run,
            json!({ "record": id, "field": "stage" }),
        )
        .await;
    let now = office.read(lines.owner(), id.as_str().unwrap()).await;
    assert_eq!(
        (&now["stage"], &now["closed"]),
        (stages.id("Meeting"), &Value::Null)
    );
    assert_eq!(now["days_in_stage"]["days"], 3, "{now}");
}

/// Two agents of one person at once: the one that began last has the line, also when the other goes
/// on.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_older_run_that_goes_on_does_not_come_back() {
    let lines = Lines::open().await;
    let older = lines.moves().await;
    let mut other = super::records::saving(json!([edit(
        &lines.omar,
        json!([says("location", "Oslo", "Bergen")])
    )]));
    other["agent"] = "Other".into();
    let newer = lines.office.ok(lines.owner(), "records/save", other).await;
    let newer = lines.run(&newer).await;
    let more = json!([edit(
        &lines.nora,
        json!([says("first_name", "Nora", "Ina")])
    )]);
    let more = agent(&lines.office, lines.owner(), more).await;
    assert_eq!(lines.run(&more).await, older);
    assert_eq!(lines.own(lines.owner()).await["run"], newer);
    assert_eq!(lines.on(lines.admin(), &lines.nora).await.len(), 0);
}

/// To count a large run takes long, and somebody changes something all the time.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_run_is_counted_again_only_after_a_change_that_is_about_it() {
    let lines = Lines::open().await;
    let owner = lines.owner();
    lines.moves().await;
    let known = lines.news(owner, json!({})).await["mark"].clone();
    let list = json!({ "kind": "contact" });
    let list = lines.office.ok(owner, "records/list", list).await;
    let since = json!({ "revision": list["revision"], "mark": list["mark"], "runs": known });
    assert_eq!(lines.news(owner, since.clone()).await, Value::Null);

    // Nobody's agent touched Omar.
    let elsewhere = json!([edit(
        &lines.omar,
        json!([says("location", "Oslo", "Paris")])
    )]);
    lines.office.save(lines.admin(), elsewhere).await;
    assert_eq!(lines.news(owner, since.clone()).await, Value::Null);

    // The agent of somebody else is at work, which the lines on the records have to say.
    let other = json!([edit(
        &lines.omar,
        json!([says("location", "Paris", "Lima")])
    )]);
    agent(&lines.office, lines.admin(), other).await;
    let news = lines.news(owner, since.clone()).await;
    assert_eq!(news["live"].as_array().unwrap().len(), 2);
    let since = json!({ "revision": since["revision"], "mark": since["mark"],
        "runs": news["mark"] });
    let news = lines.news(owner, since.clone()).await;
    assert_eq!(news["own"]["agent"], "Helper");
    assert_eq!(news["own"]["did"], Value::Null);

    let back = json!([edit(&lines.nora, json!([says("location", "Rome", "Oslo")]))]);
    lines.office.save(lines.admin(), back).await;
    let own = lines.news(owner, since).await["own"].clone();
    assert_eq!(own["did"], counted("contact", 1, 1, 0));
}

/// So nothing moves under a person who takes back one after the other, or while the agent goes on.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_records_of_a_run_come_in_the_order_in_which_it_changed_them() {
    let lines = Lines::open().await;
    let mut all = Vec::new();
    let mut last = Value::Null;
    for part in 0..2 {
        let new = (0..40)
            .map(|at| contact(json!({ "first_name": format!("{part}-{at}"), "companies": [] })));
        last = agent(&lines.office, lines.owner(), new.collect()).await;
        let saved = last["records"].as_array().unwrap().iter();
        all.extend(saved.map(|one| one["id"].clone()));
    }
    let again = json!([edit(
        &all[0],
        json!([{ "field": "location", "want": "Rome" }])
    )]);
    agent(&lines.office, lines.owner(), again).await;
    let mut asked = json!({ "run": lines.run(&last).await });
    let mut read = Vec::new();
    loop {
        let page = lines.office.ok(lines.admin(), "records/run", asked.clone());
        let page = page.await;
        let records = page["records"].as_array().unwrap().iter();
        read.extend(records.map(|one| one["id"].clone()));
        if page["next"] == Value::Null {
            break;
        }
        asked["cursor"] = page["next"].clone();
    }
    assert_eq!(read, all);
}

/// The history has nothing about them, so a line that counts them would lead to nothing.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_line_leaves_out_who_was_erased_since() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    let ina = json!([
        contact(json!({ "first_name": "Ina", "location": "Oslo" })),
        edit(&lines.nora, json!([says("location", "Oslo", "Rome")])),
    ]);
    let saved = agent(office, owner, ina).await;
    let (run, ina) = (lines.run(&saved).await, &saved["records"][0]["id"]);
    assert_eq!(lines.own(owner).await["did"], counted("contact", 1, 1, 1));
    let erases = async |id: &Value| {
        let gone = json!([{ "kind": "contact", "id": id, "trash": true }]);
        office.save(owner, gone).await;
        let known = lines.news(owner, json!({})).await["mark"].clone();
        let list = json!({ "kind": "contact" });
        let list = office.ok(owner, "records/list", list).await;
        let gone = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
        office.ok(owner, "records/erase", gone).await;
        // An open page hears of it.
        let since = json!({ "revision": list["revision"], "mark": list["mark"], "runs": known });
        lines.news(owner, since).await["own"].clone()
    };
    let window = async || office.ok(owner, "records/run", json!({ "run": run })).await;

    assert_eq!(erases(ina).await["did"], counted("contact", 1, 1, 0));
    let left = window().await;
    assert_eq!(left["did"], counted("contact", 1, 1, 0));
    assert_eq!(left["records"].as_array().unwrap().len(), 1, "{left}");
    assert_eq!(left["records"][0]["id"], lines.nora);
    assert_eq!(lines.on(owner, &lines.nora).await.len(), 1);

    assert_eq!(erases(&lines.nora).await, Value::Null);
    let left = window().await;
    assert_eq!([&left["did"], &left["records"]], [&json!([]), &json!([])]);
    lines.nothing().await;
}
