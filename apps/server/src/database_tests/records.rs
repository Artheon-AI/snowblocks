//! Saving, listing and following records, as a program sends it to the routes. `race` and `overlap`
//! are about many at once, and `agents/records.rs` about what people and agents make of it.
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode, header};
use axum::{Extension, Router};
use serde_json::{Value, json};
use tokio::time::{Duration, Instant, sleep};
use tower::Service;
use uuid::Uuid;

use super::actions::joins;
use super::startup::empty;
use super::{Business, Person, connect};
use crate::config::ServerConfig;
use crate::origin::Origins;
use crate::platform::{Database, MIGRATOR, Write, operator, secret};
use crate::records::{Kinds, person_routes, routes};
use crate::router::router;
use crate::versions::Versions;

/// One server and a business in it.
pub(super) struct Office {
    pub(super) db: Database,
    pub(super) router: Router,
    pub(super) business: Business,
}

impl Office {
    /// What the Owner does in the team. It waits for a save that gives this person something.
    pub(super) async fn becomes(&self, who: &Person, from: &str, to: &str) {
        let asked = json!({ "membership_id": who.membership, "from": from, "to": to });
        let (status, answer) = self.post(&self.business.owner, "members/role", asked).await;
        assert_eq!(status, 204, "{answer}");
    }

    pub(super) async fn open() -> Self {
        Self::at(connect().await).await
    }

    /// In a database that no other test has, for what belongs to the whole instance.
    pub(super) async fn alone() -> Self {
        let (place, _) = empty(&MIGRATOR).await;
        Self::at(operator(&place).await.unwrap()).await
    }

    pub(super) async fn at(db: Database) -> Self {
        Self::configured(db, ServerConfig::from_vars(|_| None).unwrap()).await
    }

    pub(super) async fn configured(db: Database, config: ServerConfig) -> Self {
        let origins = Origins::new(None, None);
        Self {
            router: router(&config, origins, Versions::new(&config), db.clone()),
            business: Business::start(&db).await,
            db,
        }
    }

    /// The same with other kinds of records, including in the news.
    pub(super) async fn with(kinds: Kinds) -> Self {
        // Creating foreign keys to the other kinds must not block concurrent writers.
        let office = Self::alone().await;
        let custom = routes()
            .merge(person_routes())
            .merge(crate::blocks::routes())
            .layer(Extension(kinds));
        let router: Router = custom.with_state(office.db.clone()).into();
        Self {
            router: router.fallback_service(office.router),
            ..office
        }
    }

    /// Run an action through this office's routes, also for a kind that only the tests have.
    pub(super) fn acting(&self, who: &Person) -> crate::actions::Inside {
        let mut headers = http::HeaderMap::new();
        headers.insert(header::HOST, "127.0.0.1:4010".parse().unwrap());
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", who.token).parse().unwrap(),
        );
        let document = serde_json::to_value(crate::router::openapi_document()).unwrap();
        let operations = snowblocks_actions::operations(&document);
        crate::actions::Inside::new(self.router.clone(), operations.into(), &headers)
    }

    /// `more` is what a request says beside who asks for which workspace.
    pub(super) async fn post(&self, who: &Person, path: &str, more: Value) -> (StatusCode, Value) {
        few_enough(&more["records"]);
        self.send(who, path, &who.asks(more)).await
    }

    /// Who asks for which workspace is all that this request says.
    pub(super) async fn plain(&self, who: &Person, path: &str) -> (StatusCode, Value) {
        let asks: Value = who.asks(json!({}));
        self.send(who, path, &asks["workspace"]).await
    }

    async fn send(&self, who: &Person, path: &str, body: &Value) -> (StatusCode, Value) {
        let path = format!("/api/workspaces/{}/{path}", who.context.workspace_id);
        let request = Request::post(path)
            .header(header::HOST, "127.0.0.1:4010")
            .header(header::AUTHORIZATION, format!("Bearer {}", who.token))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let answer = self.router.clone().call(request).await.unwrap();
        let status = answer.status();
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        // Some answers have nothing to say.
        let answer = (!body.is_empty()).then(|| serde_json::from_slice(&body).unwrap());
        (status, answer.unwrap_or_default())
    }

    pub(super) async fn ok(&self, who: &Person, path: &str, more: Value) -> Value {
        let (status, answer) = self.post(who, path, more).await;
        assert_eq!(status, StatusCode::OK, "{path}: {answer}");
        answer
    }

    /// Save these records with an operation of its own.
    pub(super) async fn save(&self, who: &Person, records: Value) -> Value {
        self.ok(who, "records/save", saving(records)).await
    }

    /// The same, for what is refused. Gives the problems.
    pub(super) async fn refused(&self, who: &Person, records: Value) -> Vec<Value> {
        let (status, answer) = self.post(who, "records/save", saving(records)).await;
        assert_eq!(status, StatusCode::CONFLICT, "{answer}");
        assert_eq!(answer["error"], "records_refused", "{answer}");
        answer["problems"].as_array().unwrap().clone()
    }

    pub(super) async fn add(&self, who: &Person, fields: Value) -> String {
        let saved = self.save(who, json!([{ "kind": "contact", "add": fields }]));
        saved.await["records"][0]["id"].as_str().unwrap().to_owned()
    }

    pub(super) async fn read(&self, who: &Person, id: &str) -> Value {
        let read = self.ok(who, "records/read", json!({ "ids": [id] })).await;
        read["records"][0].clone()
    }

    pub(super) async fn history(&self, who: &Person, id: &str) -> Vec<Value> {
        let told = self.ok(who, "records/history", json!({ "id": id })).await;
        told["entries"].as_array().unwrap().clone()
    }

    /// Supply the made fields of a task transition for a real undo.
    pub(super) async fn task_transition(&self, saved: &Value, before: Value, after: Value) {
        let changes = json!([
            {"field":"finished_at","before":before[0],"after":after[0]},
            {"field":"finished_by","before":before[1],"after":after[1]}
        ]);
        sqlx::query!(
            "UPDATE changed_records SET fields=fields || $3 WHERE workspace_id=$1 AND revision=$2",
            self.business.workspace,
            saved["revision"].as_i64().unwrap(),
            changes
        )
        .execute(self.db.pool().unwrap())
        .await
        .unwrap();
    }

    /// Everything that happened until now is so many minutes older.
    pub(super) async fn wait(&self, minutes: i32) {
        sqlx::query!(
            "UPDATE record_changes SET at = at - make_interval(mins => $2) WHERE workspace_id = $1",
            self.business.workspace,
            minutes,
        )
        .execute(self.db.pool().unwrap())
        .await
        .unwrap();
    }

    async fn list(&self, who: &Person) -> Value {
        self.ok(who, "records/list", json!({ "kind": "contact" }))
            .await
    }
}

/// A save may take two seconds. Here, where every test runs at once, 500 records often need longer.
pub(super) fn few_enough(records: &Value) {
    let many = records.as_array().map_or(0, Vec::len);
    assert!(
        many <= 250,
        "{many} records in one save can take longer than a write may. Save up to 250 at a time."
    );
}

pub(super) fn saving(records: impl Into<Value>) -> Value {
    json!({ "operation_id": secret().unwrap(), "records": records.into() })
}

fn edit(id: &str, field: &str, saw: impl Into<Value>, want: impl Into<Value>) -> Value {
    let (saw, want) = (saw.into(), want.into());
    json!({ "kind": "contact", "id": id, "edit": [{ "field": field, "saw": saw, "want": want }] })
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn different_fields_merge_and_the_same_field_gets_both_values() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let nora = json!({ "first_name": "Nora", "last_name": "Lind", "emails": ["Nora@Lind.example"],
            "companies": [] });
    let id = &office.add(owner, nora).await;

    // Both decided from the first version.
    office
        .save(owner, json!([edit(id, "last_name", "Lind", "Berg")]))
        .await;
    let own = json!(["n@berg.example"])[0].clone();
    office
        .save(admin, json!([edit(id, "emails", Value::Null, own)]))
        .await;
    let now = office.read(owner, id).await;
    let expected = json!({
        "kind": "contact", "id": id, "version": 3, "name": "Nora Berg",
        "first_name": "Nora", "last_name": "Berg",
        "emails": ["n@berg.example", "Nora@Lind.example"], "main_email": "Nora@Lind.example",
        "owner": owner.account, "added_by": owner.account,
        "status": now["status"], "created_at": now["created_at"],
    });
    assert_eq!(now, expected);

    // One field fits, and still nothing of the edit is saved.
    let late = json!([{ "kind": "contact", "id": id, "edit": [
        { "field": "first_name", "saw": "Nora", "want": "Eleonora" },
        { "field": "last_name", "saw": "Lind", "want": "Holm" },
    ] }]);
    let [problem] = &office.refused(admin, late).await[..] else {
        panic!("One field is in the way");
    };
    assert_eq!(problem["reason"], "changed");
    assert_eq!(problem["field"], "last_name");
    assert_eq!(
        [&problem["saw"], &problem["want"], &problem["saved"]],
        ["Lind", "Holm", "Berg"]
    );
    assert_eq!(office.read(owner, id).await, now);

    // Whoever removes the main address leaves the choice of the next one to the server.
    let gone = json!([edit(id, "emails", "Nora@Lind.example", Value::Null)]);
    let saved = office.save(admin, gone).await;
    assert_eq!(
        saved["records"][0]["replaced"],
        json!([
            { "field": "emails", "before": "Nora@Lind.example", "after": null },
            { "field": "main_email", "before": "Nora@Lind.example", "after": "n@berg.example" },
        ])
    );

    let history = office.history(owner, id).await;
    let told = |at: usize| (&history[at]["person"]["username"], &history[at]["fields"]);
    assert_eq!(history.len(), 4);
    assert_eq!(told(3).1, &json!([]), "A new record has its values itself");
    let renamed = json!([{ "field": "last_name", "before": "Lind", "after": "Berg" }]);
    assert_eq!(told(2).1, &renamed);
    assert!(told(2).0.as_str().unwrap().starts_with("owner-"));
    assert!(told(1).0.as_str().unwrap().starts_with("admin-"));
    assert!(
        history
            .iter()
            .all(|one| one["entry"] == "change" && one["agent"].is_null())
    );

    // An older version is what the history makes of the present one.
    for (version, name, emails) in [
        (1, "Nora Lind", 1),
        (2, "Nora Berg", 1),
        (3, "Nora Berg", 2),
    ] {
        let asked = json!({ "ids": [id], "version": version });
        let then = office.ok(owner, "records/read", asked).await["records"][0].clone();
        assert_eq!(
            (&then["name"], &then["version"]),
            (&name.into(), &version.into())
        );
        assert_eq!(then["emails"].as_array().unwrap().len(), emails);
        assert_eq!(then["main_email"], "Nora@Lind.example", "{version}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_refused_batch_names_everything_that_does_not_fit() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = &office
        .add(
            owner,
            json!({ "first_name": "Nora", "emails": ["nora@x.example"] }),
        )
        .await;
    let before = office.list(owner).await;
    let unknown = Uuid::from_u128(7).to_string();
    let batch = json!([
        { "kind": "contact", "add": { "first_name": "Ann", "emails": ["NORA@x.example"] } },
        edit(id, "first_name", "Nina", "Ina"),
        { "kind": "contact", "add": { "first_name": "Bo", "emails": ["bo@x.example"] } },
        { "kind": "contact", "add": { "first_name": "Cy", "emails": ["Bo@x.example"] } },
        edit(&unknown, "first_name", Value::Null, "Di"),
        { "kind": "contact", "id": id, "add": { "first_name": "Eve" } },
        { "kind": "contact", "add": { "first_name": "Di", "emails": ["nobody"], "shoe_size": "38" } },
        // A field that is not there is wrong with nothing in it too. An empty list is none.
        { "kind": "contact", "add": { "first_name": "Fay", "shoe_size": null, "phones": null } },
        // Neither is one that nobody writes, or an empty list of what there is one of.
        { "kind": "contact", "add": { "first_name": "Gia", "shoe_size": [], "added_by": [],
            "location": [], "phones": [] } },
    ]);
    // An ID stands for one record in a save, so the same one twice makes no sense.
    let (status, _) = office
        .post(owner, "records/save", saving(batch.clone()))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let mut batch = batch;
    batch.as_array_mut().unwrap().remove(1);
    let problems = office.refused(owner, batch).await;
    let told: Vec<_> = problems
        .iter()
        .map(|one| {
            let has = one["has"]["name"].as_str();
            (
                one["at"].as_u64().unwrap(),
                one["reason"].as_str().unwrap(),
                has,
            )
        })
        .collect();
    assert_eq!(
        told,
        [
            (0, "taken", Some("Nora")),
            (2, "taken", Some("Bo")),
            (3, "missing", None),
            (4, "used", None),
            (5, "invalid", None),
            (5, "invalid", None),
            (6, "invalid", None),
            (7, "invalid", None),
            (7, "invalid", None),
            (7, "invalid", None),
        ]
    );
    assert_eq!(problems[0]["has"]["id"], **id);
    assert_eq!(problems[0]["want"], "NORA@x.example");
    assert_eq!(
        office.list(owner).await,
        before,
        "Something of it was saved"
    );

    // In one save an address can go from one record to another.
    let ann =
        json!({ "kind": "contact", "add": { "first_name": "Ann", "emails": ["Nora@X.example"] } });
    let gone = edit(id, "emails", "nora@x.example", Value::Null);
    let saved = office.save(owner, json!([ann, gone])).await;
    let ann = saved["records"][0]["id"].as_str().unwrap();
    assert_eq!(
        office.read(owner, ann).await["emails"],
        json!(["Nora@X.example"])
    );
    assert_eq!(office.read(owner, id).await["emails"], Value::Null);
}

/// What was saved is gone in the table of its kind, as after erasing it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_id_is_never_used_again() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = Uuid::from_u128(99).to_string();
    let add = json!([{ "kind": "contact", "id": id, "add": { "first_name": "Nora" } }]);
    assert_eq!(
        office.save(owner, add.clone()).await["records"][0]["id"],
        id
    );
    sqlx::query!(
        "DELETE FROM contacts WHERE workspace_id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(office.refused(owner, add).await[0]["reason"], "used");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_repeated_operation_gets_the_first_answer() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let two = json!([
        { "kind": "contact", "add": { "first_name": "Nora", "emails": ["n@x.example"] } },
        { "kind": "contact", "add": { "first_name": "Omar" } },
    ]);
    let added = saving(two);
    let first = office.ok(owner, "records/save", added.clone()).await;
    let [nora, omar] = [0, 1].map(|at| first["records"][at]["id"].as_str().unwrap().to_owned());
    let edited = saving(json!([edit(&nora, "first_name", "Nora", "Nina")]));
    let second = office.ok(owner, "records/save", edited.clone()).await;
    // An add, an edit and one that changes nothing.
    let mixed = saving(json!([
        edit(&omar, "first_name", "Omar", "Omar"),
        { "kind": "contact", "add": { "first_name": "Pia" } },
        edit(&nora, "emails", "n@x.example", Value::Null),
    ]));
    let third = office.ok(owner, "records/save", mixed.clone()).await;
    assert_eq!(third["revision"], 3);
    assert_eq!(third["records"][0]["version"], 1);
    assert_eq!(third["records"][2]["replaced"].as_array().unwrap().len(), 2);
    // Both have changed since, which is no part of the answers.
    for (id, name) in [(&nora, "Nina"), (&omar, "Omar")] {
        office
            .save(admin, json!([edit(id, "last_name", Value::Null, name)]))
            .await;
    }
    for (request, answer) in [(&added, first), (&edited, second), (&mixed, third)] {
        let again = office.ok(owner, "records/save", request.clone()).await;
        assert_eq!(again, answer);
        let (status, theirs) = office.post(admin, "records/save", request.clone()).await;
        assert_eq!(
            (status, &theirs["error"]),
            (StatusCode::CONFLICT, &"operation_reused".into())
        );
    }
    let mut other = added;
    other["records"][0]["add"]["first_name"] = "Nadia".into();
    let (_, answer) = office.post(owner, "records/save", other).await;
    assert_eq!(answer["error"], "operation_reused");
    assert_eq!(office.list(owner).await["count"], 3);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_save_that_changes_nothing_takes_no_revision() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = office
        .add(
            owner,
            json!({ "first_name": "Nora", "emails": ["n@x.example"] }),
        )
        .await;
    let same = json!([{ "kind": "contact", "id": id, "edit": [
        // Somebody else was faster and wanted the same.
        { "field": "first_name", "saw": "Nina", "want": "Nora" },
        { "field": "last_name", "saw": null, "want": " " },
        // Such as an agent that empties a field without looking.
        { "field": "location", "saw": null, "want": null },
        { "field": "emails", "saw": "gone@x.example", "want": null },
    ] }]);
    let answer = office.save(owner, same).await;
    assert_eq!(
        answer,
        json!({ "revision": null, "mark": null, "records": [
            { "kind": "contact", "id": id, "version": 1, "replaced": [] },
        ], "also": [] })
    );
    assert_eq!(office.list(owner).await["revision"], 1);
    assert_eq!(office.history(owner, &id).await.len(), 1);
    // The address that was only named is free.
    office
        .add(owner, json!({ "emails": ["gone@x.example"] }))
        .await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_reads_and_changes_nothing() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let viewer = joins(&office.db, &office.business, "viewer").await;
    let editor = joins(&office.db, &office.business, "editor").await;
    let id = office.add(&editor, json!({ "first_name": "Nora" })).await;
    for records in [
        json!([{ "kind": "contact", "add": { "first_name": "Omar" } }]),
        json!([edit(&id, "first_name", "Nora", "Omar")]),
        json!([{ "kind": "contact", "id": id, "trash": true }]),
        // Whoever may not save does not hear either that this is no request.
        json!([]),
    ] {
        let (status, answer) = office.post(&viewer, "records/save", saving(records)).await;
        assert_eq!(
            (status, &answer["error"]),
            (StatusCode::FORBIDDEN, &"forbidden".into())
        );
    }
    assert_eq!(
        office.read(&viewer, &id).await,
        office.read(owner, &id).await
    );
    assert_eq!(office.list(&viewer).await["count"], 1);
    assert_eq!(office.history(&viewer, &id).await.len(), 1);

    let gone = [
        (
            "records/save",
            saving(json!([{ "kind": "contact", "add": {} }])),
        ),
        ("records/list", json!({ "kind": "contact" })),
        ("records/list", json!({ "kind": "unknown" })),
        ("records/ids", json!({ "kind": "contact" })),
        (
            "records/hits",
            json!({ "kind": "contact", "search": "a", "shown": ["name"] }),
        ),
        ("records/read", json!({ "ids": [id] })),
        ("records/history", json!({ "id": id })),
        // Whoever waits for changes learns in the same way that their access ended.
        (
            "blocks/changes",
            json!({ "after": 0, "seen": [], "wait": false,
                "records": { "revision": 1, "mark": id } }),
        ),
    ];
    sqlx::query!("DELETE FROM memberships WHERE id = $1", viewer.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    for (path, more) in &gone {
        let (status, _) = office.post(&viewer, path, more.clone()).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
    }
    sqlx::query!("DELETE FROM sessions WHERE account_id = $1", viewer.account)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    for (path, more) in &gone {
        let (status, _) = office.post(&viewer, path, more.clone()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{path}");
    }
}

/// The record of another business answers exactly like one that never was.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_same_id_in_two_workspaces_gives_nothing_away() {
    let office = Office::open().await;
    let (here, there) = (
        &office.business.owner,
        Business::start(&office.db).await.owner,
    );
    let id = office
        .add(
            &there,
            json!({ "first_name": "Nora", "emails": ["n@x.example"] }),
        )
        .await;
    let never = Uuid::from_u128(42).to_string();
    for (path, about) in [
        (
            "records/read",
            (|id| json!({ "ids": [id] })) as fn(&str) -> Value,
        ),
        ("records/read", |id| json!({ "ids": [id], "version": 1 })),
        ("records/history", |id| json!({ "id": id })),
    ] {
        let answer = office.ok(here, path, about(&id)).await;
        assert_eq!(answer, office.ok(here, path, about(&never)).await, "{path}");
    }
    let rename = |id: &str| json!([edit(id, "first_name", "Nora", "Nina")]);
    let [mut theirs, unknown] = [
        office.refused(here, rename(&id)).await,
        office.refused(here, rename(&never)).await,
    ];
    theirs[0]["id"] = never.clone().into();
    assert_eq!(theirs, unknown);

    // Both the ID and the address are free here, and each business keeps its own.
    let own = json!([{ "kind": "contact", "id": id,
        "add": { "first_name": "Olga", "emails": ["n@x.example"] } }]);
    office.save(here, own).await;
    office
        .save(here, json!([edit(&id, "first_name", "Olga", "Ola")]))
        .await;
    assert_eq!(office.read(here, &id).await["name"], "Ola");
    assert_eq!(office.read(&there, &id).await["name"], "Nora");
    assert_eq!(office.history(&there, &id).await.len(), 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_is_in_one_order_and_goes_on_where_it_was() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let named = [
        "Čapek",
        "Zoë",
        "capek",
        "",
        "Carter",
        "Capek",
        "Ångström",
        "Bo",
    ];
    let first = named.map(|name| {
        let nameless = json!({ "emails": ["nobody@x.example"], "companies": [] });
        let one = if name.is_empty() {
            nameless
        } else {
            json!({ "first_name": name })
        };
        json!({ "kind": "contact", "add": one })
    });
    office.save(owner, json!(first)).await;
    let called = |list: &Value| {
        let records = list["records"].as_array().unwrap().iter();
        records
            .map(|one| one["name"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let list = office.list(owner).await;
    let expected = [
        "Ångström",
        "Bo",
        "capek",
        "Capek",
        "Čapek",
        "Carter",
        "Zoë",
        "",
    ];
    assert_eq!(called(&list), expected);
    assert_eq!((&list["count"], &list["next"]), (&8.into(), &Value::Null));

    // Three pages, and one begins among those without a name. Between them somebody adds one at the
    // beginning, which moves nothing.
    let named = |at: i32| json!({ "first_name": format!("Mo {:03}", at / 2) });
    let unnamed = |at: i32| json!({ "emails": [format!("{at}@many.example")], "companies": [] });
    let more = (0..60).map(named).chain((60..120).map(unnamed));
    let more: Vec<_> = more
        .map(|fields| json!({ "kind": "contact", "add": fields }))
        .collect();
    office.save(owner, json!(more)).await;
    let all = office
        .ok(owner, "records/ids", json!({ "kind": "contact" }))
        .await;
    assert_eq!(all["ids"].as_array().unwrap().len(), 128);
    assert_eq!((&all["next"], &all["revision"]), (&Value::Null, &2.into()));
    let (mut seen, mut cursor) = (Vec::new(), Value::Null);
    loop {
        let asked = json!({ "kind": "contact", "cursor": cursor });
        let mut page = office.ok(owner, "records/list", asked).await;
        let rows = page["records"].as_array().unwrap().iter();
        seen.extend(rows.map(|one| one["id"].clone()));
        office.add(owner, json!({ "first_name": "Aaron" })).await;
        cursor = page["next"].take();
        if cursor.is_null() {
            break;
        }
    }
    assert_eq!(json!(seen), all["ids"]);

    // The one without a name is the last, and a cursor on it leads to nothing.
    for cursor in ["", "e30", "nonsense!"] {
        let asked = json!({ "kind": "contact", "cursor": cursor });
        let (status, _) = office.post(owner, "records/list", asked).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{cursor}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_waits_hears_which_records_changed() {
    let office = Office::open().await;
    let Business {
        owner,
        admin,
        workspace,
    } = &office.business;
    let start = json!({ "position": 0, "mark": workspace.to_string() });
    let follow = |records: Value, wait: bool| {
        let asked = json!({ "after": 0, "seen": [start], "wait": wait, "records": records });
        office.ok(owner, "blocks/changes", asked)
    };
    let at = |answer: &Value| json!({ "revision": answer["revision"], "mark": answer["mark"] });
    let empty = office.list(owner).await;
    assert_eq!(
        at(&empty),
        json!({ "revision": 0, "mark": workspace.to_string() })
    );

    let started = Instant::now();
    let (heard, id) = tokio::join!(follow(at(&empty), true), async {
        sleep(Duration::from_millis(300)).await;
        office.add(admin, json!({ "first_name": "Nora" })).await
    });
    assert!(started.elapsed() < Duration::from_secs(4), "Nobody woke it");
    let news = &heard["records"];
    assert_eq!(news["changed"], json!([{ "kind": "contact", "id": id }]));
    assert_eq!((&news["known"], &news["many"]), (&true.into(), &json!([])));
    assert_eq!(at(news), at(&office.list(owner).await));
    assert!(
        !heard.to_string().contains("Nora"),
        "It says what is in the record"
    );

    // Nothing new, and a page that has no records hears nothing of them.
    let quiet = follow(at(news), false).await;
    assert_eq!(quiet["records"]["changed"], json!([]));
    assert_eq!(follow(Value::Null, false).await["records"], Value::Null);

    // Another history has the same revision with another mark, or none.
    for revision in [1, 0, 7, -1] {
        let mark = Uuid::from_u128(1).to_string();
        let back = follow(json!({ "revision": revision, "mark": mark }), true).await;
        assert_eq!(back["records"]["known"], false, "{revision}");
        assert_eq!(back["records"]["changed"], json!([]));
        assert_eq!(at(&back["records"]), at(news));
        // The same if only something that came since is from another history.
        let mut point = at(&empty);
        point["seen"] = json!([at(news), { "revision": revision, "mark": mark }]);
        assert_eq!(follow(point, true).await["records"]["known"], false);
    }
    let mut point = at(&empty);
    point["seen"] = json!([at(news)]);
    let known = follow(point, true).await;
    assert_eq!(known["records"]["known"], true);
    assert_eq!(known["records"]["changed"], news["changed"]);

    let two_hundred = |more: usize| {
        let add = json!({ "kind": "contact", "add": { "first_name": "Mo" } });
        json!(vec![add; 200 + more])
    };
    office.save(admin, two_hundred(0)).await;
    let told = follow(at(news), true).await;
    assert_eq!(told["records"]["changed"].as_array().unwrap().len(), 200);
    office.save(admin, two_hundred(1)).await;
    let many = follow(at(&told["records"]), true).await;
    assert_eq!(many["records"]["many"], json!(["contact"]));
    assert_eq!(many["records"]["changed"], json!([]));
}

/// The kind of session says where something was done, and only a terminal says which agent it was.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_in_a_terminal_is_named_with_its_run() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let pool = office.db.pool().unwrap();
    let add = |agent: &str| {
        let mut add = saving(json!([{ "kind": "contact", "add": { "first_name": "Nora" } }]));
        add["agent"] = agent.into();
        office.post(owner, "records/save", add)
    };
    let (status, _) = add("Codex").await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "A browser is no agent");
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1",
        owner.account
    )
    .execute(pool)
    .await
    .unwrap();
    let mut runs = Vec::new();
    for (agent, later) in [
        ("Codex", 0),
        ("Codex", 9),
        ("Cursor", 0),
        ("Codex", 9),
        ("Codex", 11),
    ] {
        office.wait(later).await;
        let (status, saved) = add(agent).await;
        assert_eq!(status, StatusCode::OK, "{saved}");
        let id = saved["records"][0]["id"].as_str().unwrap();
        let [entry] = &office.history(owner, id).await[..] else {
            panic!("It was only added");
        };
        assert_eq!(
            (&entry["agent"], &entry["source"]),
            (&agent.into(), &"terminal".into())
        );
        runs.push(entry["run"].as_str().unwrap().to_owned());
    }
    assert_eq!(runs[0], runs[1]);
    assert_ne!(runs[1], runs[2]);
    assert_eq!(
        runs[1], runs[3],
        "Nine minutes after its last change it goes on"
    );
    assert_ne!(runs[3], runs[4]);
    // The person themselves has no run.
    let id = office.add(owner, json!({ "first_name": "Omar" })).await;
    assert_eq!(office.history(owner, &id).await[0]["run"], Value::Null);
}

/// A turn that takes longer than two seconds is ended, and then nobody could delete the workspace.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_workspace_with_many_contacts_is_deleted_in_time() {
    let office = Office::open().await;
    let workspace = office.business.workspace;
    // Through the tables, because 40 saves would take most of the time of this test.
    let mut write = Write::begin(&office.db).await.unwrap();
    // Only the deletion has to be quick, also while the computer is busy.
    sqlx::query!("SET LOCAL statement_timeout = 0")
        .execute(write.db())
        .await
        .unwrap();
    sqlx::query!(
        "WITH status AS (SELECT id FROM record_options WHERE workspace_id = $1 AND means = 'prospect'),
        places AS (INSERT INTO companies (workspace_id, id, version, name, status, added_by, search)
            SELECT $1, gen_random_uuid(), 1, n::text, status.id, $2, n::text
            FROM generate_series(1, 5000) n, status RETURNING id, name::int AS n),
        new AS (INSERT INTO contacts
                (workspace_id, id, version, first_name, last_name, status, added_by, search)
            SELECT $1, gen_random_uuid(), 1, 'Nora', n::text, status.id, $2, 'nora ' || n
            FROM generate_series(1, 20000) n, status RETURNING id, last_name::int AS n),
        change AS (INSERT INTO record_changes
            (workspace_id, revision, operation_id, request, account_id, source)
            VALUES ($1, 1, 'many', '', $2, 'browser')),
        counts AS (INSERT INTO record_counts (workspace_id, kind, count)
            VALUES ($1, 'contact', 20000), ($1, 'company', 5000)),
        told AS (INSERT INTO changed_records
                (workspace_id, revision, place, kind, record_id, version, what)
            SELECT $1, 1, row_number() OVER (), kind, id, 1, 'added'
            FROM (SELECT 'contact' AS kind, id FROM new UNION ALL SELECT 'company', id FROM places)),
        work AS (INSERT INTO contact_companies (workspace_id, contact_id, company_id)
            SELECT $1, new.id, places.id FROM new JOIN places ON places.n = 1 + new.n % 5000),
        called AS (INSERT INTO phones (workspace_id, kind, record_id, key, written)
            SELECT $1, 'contact', id, 777000000 + n, '' FROM new)
        INSERT INTO identities (workspace_id, type, key, written, kind, record_id)
        SELECT $1, 'email', id || '@x.example', '', 'contact', id FROM new
        UNION ALL SELECT $1, 'domain', id || '.example', '', 'company', id FROM places",
        workspace,
        office.business.owner.account,
    )
    .execute(write.db())
    .await
    .unwrap();
    write.commit().await.unwrap();
    let owner = &office.business.owner;
    let started = Instant::now();
    let request = owner.asks(json!({ "operation_id": "delete" }));
    crate::workspaces::delete(&office.db, request, &owner.token, &workspace.to_string())
        .await
        .unwrap();
    println!(
        "20,000 contacts and 5,000 companies went in {:?}",
        started.elapsed()
    );
    let left = sqlx::query_scalar!(
        r#"SELECT (SELECT count(*) FROM contacts WHERE workspace_id = $1)
            + (SELECT count(*) FROM companies WHERE workspace_id = $1)
            + (SELECT count(*) FROM contact_companies WHERE workspace_id = $1)
            + (SELECT count(*) FROM phones WHERE workspace_id = $1)
            + (SELECT count(*) FROM record_options WHERE workspace_id = $1)
            + (SELECT count(*) FROM record_counts WHERE workspace_id = $1)
            + (SELECT count(*) FROM identities WHERE workspace_id = $1)
            + (SELECT count(*) FROM changed_records WHERE workspace_id = $1) AS "left!""#,
        workspace,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(left, 0);
}

/// Colleagues still see who did what, and nothing else of somebody who is not there any more.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_history_names_somebody_who_left() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let editor = joins(&office.db, &office.business, "editor").await;
    let id = office.add(&editor, json!({ "first_name": "Nora" })).await;
    let there = office.history(owner, &id).await;
    sqlx::query!("DELETE FROM memberships WHERE id = $1", editor.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    assert_eq!(office.history(owner, &id).await, there);
    let account = sqlx::query!(
        "SELECT username, name FROM accounts WHERE id = $1",
        editor.account
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!(
        there[0]["person"],
        json!({ "username": account.username, "name": account.name })
    );
}
