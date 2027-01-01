//! Activity through the same saves, undo and history that a member uses.
use super::native_blocks::files::{opened, upload};
use super::{records::Office, undo::undo};
use serde_json::{Value, json};
use uuid::Uuid;

/// Build the set independently, including both reasons and the original time down to a microsecond.
/// Check both directions so an empty result never hides missing pointers.
async fn pointers(office: &Office) {
    let differences = sqlx::query_scalar!(
        r#"WITH entries AS (
            SELECT id, 'note' AS kind, created_at AS at FROM notes
                WHERE workspace_id = $1 AND trashed_at IS NULL
            UNION ALL SELECT id, 'file', created_at FROM files
                WHERE workspace_id = $1 AND trashed_at IS NULL
            UNION ALL SELECT id, 'task', finished_at FROM tasks
                WHERE workspace_id = $1 AND trashed_at IS NULL AND finished_at IS NOT NULL
        ), links AS (
            SELECT entry_id AS id, target, true AS direct FROM entry_about WHERE workspace_id = $1
            UNION ALL SELECT note_id, target, false FROM note_mentions
                WHERE workspace_id = $1 AND gone_at IS NULL AND member_id IS NULL
        ), expected AS (
            SELECT kind, id, target, bool_or(direct), bool_or(NOT direct), at
            FROM entries JOIN links USING (id) GROUP BY kind, id, target, at
        ), saved AS (
            SELECT kind, entry_id, target, about, mentioned, happened_at FROM timeline WHERE workspace_id = $1
        )
        SELECT row_to_json(d)::text AS "difference!" FROM (
            (TABLE expected EXCEPT TABLE saved) UNION ALL (TABLE saved EXCEPT TABLE expected)
        ) d"#,
        office.business.workspace,
    ).fetch_all(office.db.pool().unwrap()).await.unwrap();
    assert!(differences.is_empty(), "{differences:?}");
}

async fn save(office: &Office, records: Value) -> Value {
    let saved = office.save(&office.business.owner, records).await;
    pointers(office).await;
    saved
}

async fn back(office: &Office, saved: &Value) {
    let answer = undo(office, &office.business.owner, &saved["mark"]).await;
    assert!(answer["records"].as_i64().unwrap() > 0, "{answer}");
    pointers(office).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_pointers_can_be_made_again_after_every_save() {
    let (_dir, office) = opened().await;
    let a = Uuid::new_v4();
    let b = Uuid::new_v4();
    let first = json!({"kind":"contact","id":a});
    let second = json!({"kind":"company","id":b});
    save(
        &office,
        json!([
            {"kind":"contact","id":a,"add":{"first_name":"Ada"}},
            {"kind":"company","id":b,"add":{"name":"Reed"}}
        ]),
    )
    .await;
    let token = upload(&office, "details").await;
    let about = json!([first, second]);
    let saved = save(
        &office,
        json!([
            {"kind":"note","add":{"title":"First","about":about}},
            {"kind":"file","upload":token,"add":{"name":"Offer","about":about}},
            {"kind":"task","add":{"title":"Reply","about":about}}
        ]),
    )
    .await;
    let file = office
        .ok(
            &office.business.owner,
            "records/history",
            json!({"id":b, "show":"file"}),
        )
        .await;
    assert_eq!(file["available"], json!(["change", "file", "note"]));
    assert_eq!(file["entries"].as_array().unwrap().len(), 1);
    assert_eq!(file["entries"][0]["kind"], "file");
    let all = office.history(&office.business.owner, &b.to_string()).await;
    assert_eq!(all.len(), 3); // Just the company itself, one note and one file.
    for one in saved["records"].as_array().unwrap() {
        let kind = &one["kind"];
        let id = &one["id"];
        let link = |saw: Value, want: Value| json!([{"kind":kind,"id":id,"edit":[{"field":"about","saw":saw,"want":want}]}]);
        let removed = save(&office, link(first.clone(), Value::Null)).await;
        back(&office, &removed).await;
        save(&office, link(first.clone(), Value::Null)).await;
        let added = save(&office, link(Value::Null, first.clone())).await;
        back(&office, &added).await;
        save(&office, link(Value::Null, first.clone())).await;
        let trash = |trash| json!([{"kind":kind,"id":id,"trash":trash}]);
        let deleted = save(&office, trash(true)).await;
        back(&office, &deleted).await;
        save(&office, trash(true)).await;
        let restored = save(&office, trash(false)).await;
        back(&office, &restored).await;
        save(&office, trash(false)).await;
    }
    let trash = json!([{"kind":"contact","id":a,"trash":true}]);
    let deleted = save(&office, trash.clone()).await;
    back(&office, &deleted).await;
    save(&office, trash).await;
    office
        .ok(
            &office.business.owner,
            "records/erase",
            json!({"ids":[a],"operation_id":Uuid::new_v4()}),
        )
        .await;
    pointers(&office).await;
}

async fn shown(office: &Office, id: Uuid, expected: &[Uuid]) {
    let page = office
        .ok(
            &office.business.owner,
            "records/history",
            json!({"id":id,"show":"note"}),
        )
        .await;
    assert_eq!(page["older"], 0);
    let mut ids = Vec::new();
    for one in page["entries"].as_array().unwrap() {
        assert_eq!(one["entry"], "pointer");
        assert_eq!(one["kind"], "note");
        ids.push(Uuid::parse_str(one["id"].as_str().unwrap()).unwrap());
        let linked = page["linked"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == one["id"])
            .unwrap();
        assert_eq!(linked["partial"], true);
        assert!(linked.get("text").is_none());
        assert_eq!(linked["created_at"], one["at"]);
    }
    ids.sort();
    let mut wanted = expected.to_vec();
    wanted.sort();
    assert_eq!(ids, wanted);
    assert_eq!(
        page["available"],
        if expected.is_empty() {
            json!(["change"])
        } else {
            json!(["change", "note"])
        }
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn companies_gather_current_links_once_and_only_outside_the_trash() {
    let office = Office::open().await;
    let [a, b, c, d, all, person, sale] = std::array::from_fn(|_| Uuid::new_v4());
    save(
        &office,
        json!([
            {"kind":"company","id":a,"add":{"name":"Reed"}},
            {"kind":"company","id":b,"add":{"name":"Green"}}
        ]),
    )
    .await;
    save(
        &office,
        json!([
            {"kind":"contact","id":c,"add":{"first_name":"Ada","companies":[{"id":a}]}},
            {"kind":"deal","id":d,"add":{"name":"Showroom","company":a,"contacts":[c]}}
        ]),
    )
    .await;
    let company = json!({"kind":"company","id":a});
    let contact = json!({"kind":"contact","id":c});
    let deal = json!({"kind":"deal","id":d});
    let add = |id: Uuid, about: Value| json!({"kind":"note","id":id,"add":{"text":"Hello","about":about}});
    save(
        &office,
        json!([
            add(all, json!([company, contact, deal])),
            add(person, json!([contact])),
            add(sale, json!([deal]))
        ]),
    )
    .await;
    shown(&office, a, &[all, person, sale]).await;
    shown(&office, c, &[person, all]).await;
    shown(&office, d, &[all, sale]).await;
    let moved = save(
        &office,
        json!([{"kind":"contact","id":c,"edit":[
            {"field":"companies","saw":{"id":a}},{"field":"companies","want":{"id":b}}
        ]}]),
    )
    .await;
    shown(&office, a, &[all, sale]).await;
    shown(&office, b, &[all, person]).await;
    back(&office, &moved).await;
    shown(&office, b, &[]).await;
    // Consolidate both links on one record in one save, then undo the whole change.
    let remove = json!({"field":"about","saw":contact});
    let combined = save(
        &office,
        json!([
            {"kind":"note","id":all,"edit":[remove]},
            {"kind":"note","id":person,"edit":[remove,{"field":"about","want":company}]},
            {"kind":"contact","id":c,"trash":true}
        ]),
    )
    .await;
    shown(&office, a, &[all, person, sale]).await;
    shown(&office, c, &[]).await;
    back(&office, &combined).await;
    shown(&office, c, &[all, person]).await;
    let deleted = save(
        &office,
        json!([{"kind":"contact","id":c,"trash":true},{"kind":"deal","id":d,"trash":true}]),
    )
    .await;
    shown(&office, a, &[all]).await;
    back(&office, &deleted).await;
    shown(&office, a, &[all, person, sale]).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_place_is_for_one_membership_record_and_selection() {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    use http::StatusCode;
    let office = Office::open().await;
    let owner = &office.business.owner;
    let a = office.add(owner, json!({"first_name":"Ada"})).await;
    let b = office.add(owner, json!({"first_name":"Bea"})).await;
    let note = json!({"kind":"note","add":{"title":"Same","about":[{"kind":"contact","id":a}]}});
    save(&office, json!([note, note, note])).await;
    let first = office
        .ok(owner, "records/history", json!({"id":a,"limit":1}))
        .await;
    assert_eq!(first["entries"].as_array().unwrap().len(), 1);
    // Two workspaces may choose the same record ID.
    let other = Office::at(office.db.clone()).await;
    save(
        &other,
        json!([{"id":a,"kind":"contact","add":{"first_name":"Ada"}}]),
    )
    .await;
    shown(&other, Uuid::parse_str(&a).unwrap(), &[]).await;
    let cursor = &first["next"];
    let mut bytes = URL_SAFE_NO_PAD.decode(cursor.as_str().unwrap()).unwrap();
    // The positions still parse. Only the authentication tag changes.
    bytes[0] ^= 1;
    let changed = URL_SAFE_NO_PAD.encode(bytes);
    let old = URL_SAFE_NO_PAD.encode(json!({"id":Uuid::nil(),"values":[1,2]}).to_string());
    for ask in [
        json!({"id":a,"cursor":changed}),
        json!({"id":a,"cursor":old}),
        json!({"id":a,"cursor":"oops"}),
        json!({"id":b,"cursor":cursor}),
        json!({"id":a,"show":"note","cursor":cursor}),
        json!({"id":a,"fields":["name"],"cursor":cursor}),
        json!({"id":a,"limit":0}),
        json!({"id":a,"show":"missing"}),
        json!({"show":"note"}),
    ] {
        let (code, _) = office.post(owner, "records/history", ask.clone()).await;
        assert_eq!(code, StatusCode::BAD_REQUEST, "{ask}");
    }
    let ask = json!({"id":a,"cursor":cursor});
    assert_eq!(
        office
            .post(&office.business.admin, "records/history", ask.clone())
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let (code, _) = other
        .post(&other.business.owner, "records/history", ask.clone())
        .await;
    assert_eq!(code, StatusCode::BAD_REQUEST);
    let remove = json!([{"kind":"note","id":first["entries"][0]["id"],"trash":true}]);
    save(&office, remove).await;
    let more = office.ok(owner, "records/history", ask).await;
    assert_eq!(more["entries"].as_array().unwrap().len(), 3);
}

/// Supply the made fields as a completion action would. Every write goes through the
/// ordinary task writer, which also handles undo and the trash.
async fn finish(
    office: &Office,
    task: Uuid,
    at: Option<&str>,
    by: Option<Uuid>,
    saw: &str,
    want: &str,
) -> Value {
    sqlx::query!(
        "UPDATE tasks SET finished_at = $3::text::timestamptz, finished_by = $4
            WHERE workspace_id = $1 AND id = $2",
        office.business.workspace,
        task,
        at,
        by
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let change = json!({"field":"title","saw":saw,"want":want});
    save(office, json!([{"kind":"task","id":task,"edit":[change]}])).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_finished_task_stays_with_its_time_and_the_person_who_finished_it() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let task = Uuid::new_v4();
    let subject = json!({"kind":"contact","id":contact});
    let add = |id, title| json!({"id":id,"kind":"task","add":{"title":title,"about":[subject]}});
    save(&office, json!([add(task, "First")])).await;
    let page = async |show: &str| {
        office
            .ok(owner, "records/history", json!({"id":contact,"show":show}))
            .await
    };
    let first = "2020-03-01T10:00:00.000Z";
    let exact = "2020-03-01T10:00:00.000123Z";
    let done = finish(
        &office,
        task,
        Some(exact),
        Some(admin.account),
        "First",
        "Second",
    )
    .await;
    let at = sqlx::query_scalar!(
        r#"SELECT happened_at = $3::text::timestamptz AS "precise!" FROM timeline
            WHERE workspace_id=$1 AND entry_id=$2"#,
        office.business.workspace,
        task,
        exact
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert!(at, "editing a finished task must preserve the exact moment");
    let result = page("task").await;
    assert_eq!(result["entries"][0]["id"], json!(task));
    assert_eq!(result["entries"][0]["at"], first);
    let finished = json!([first, admin.account]);
    office.task_transition(&done, Value::Null, finished).await;
    back(&office, &done).await;
    assert_eq!(page("task").await["entries"], json!([]));
    finish(
        &office,
        task,
        Some(first),
        Some(admin.account),
        "First",
        "Second",
    )
    .await;
    let editor = office
        .save(
            admin,
            json!([{"kind":"contact","id":contact,"edit":[{"field":"location","want":"Dover"}]}]),
        )
        .await;
    assert_eq!(
        result["entries"][0]["person"],
        page("change").await["entries"][0]["person"]
    );
    back(&office, &editor).await;
    let trash = save(&office, json!([{"kind":"task","id":task,"trash":true}])).await;
    assert_eq!(page("task").await["entries"], json!([]));
    back(&office, &trash).await;
    assert_eq!(page("task").await["entries"], result["entries"]);
    let unlink = json!({"field":"about","saw":subject});
    let detached = save(&office, json!([{"kind":"task","id":task,"edit":[unlink]}])).await;
    assert_eq!(page("task").await["entries"], json!([]));
    back(&office, &detached).await;
    assert_eq!(page("task").await["entries"], result["entries"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn finishing_again_moves_the_task_and_names_who_finished_it() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let task = Uuid::new_v4();
    let subject = json!({"kind":"contact","id":contact});
    let add = |id, title| json!({"id":id,"kind":"task","add":{"title":title,"about":[subject]}});
    save(&office, json!([add(task, "First")])).await;
    let page = async |show: &str| {
        office
            .ok(owner, "records/history", json!({"id":contact,"show":show}))
            .await
    };
    let first = "2020-03-01T10:00:00.000Z";
    let last = "2020-03-04T10:00:00.000Z";
    finish(
        &office,
        task,
        Some(first),
        Some(admin.account),
        "First",
        "Second",
    )
    .await;
    let finished = json!([first, admin.account]);
    let result = page("task").await;
    let other = Uuid::new_v4();
    save(&office, json!([add(other, "Before")])).await;
    finish(
        &office,
        other,
        Some("2019-01-01T10:00:00Z"),
        Some(owner.account),
        "Before",
        "Early",
    )
    .await;
    let first_page = office
        .ok(
            owner,
            "records/history",
            json!({"id":contact,"show":"task","limit":1}),
        )
        .await;
    assert_eq!(first_page["entries"][0]["id"], json!(task));
    let reopened = finish(&office, task, None, None, "Second", "Third").await;
    office
        .task_transition(&reopened, finished, Value::Null)
        .await;
    back(&office, &reopened).await;
    assert_eq!(page("task").await["entries"][0]["id"], json!(task));
    finish(&office, task, None, None, "Second", "Third").await;
    assert_eq!(page("task").await["entries"][0]["id"], json!(other));
    let redone = finish(
        &office,
        task,
        Some(last),
        Some(owner.account),
        "Third",
        "Fourth",
    )
    .await;
    let again = page("task").await;
    let second_page = office
        .ok(
            owner,
            "records/history",
            json!({"id":contact,"show":"task","cursor":first_page["next"]}),
        )
        .await;
    assert_eq!(second_page["entries"].as_array().unwrap().len(), 1);
    assert_eq!(second_page["entries"][0]["id"], json!(other));
    assert_eq!(again["entries"].as_array().unwrap().len(), 2);
    assert_eq!(again["entries"][0]["at"], last);
    assert_ne!(
        again["entries"][0]["person"],
        result["entries"][0]["person"]
    );
    office
        .task_transition(&redone, Value::Null, json!([last, owner.account]))
        .await;
    back(&office, &redone).await;
    assert_eq!(page("task").await["entries"][0]["id"], json!(other));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn about_and_mentions_leave_each_other_alone() {
    let office = Office::open().await;
    let contact = Uuid::new_v4();
    let note = Uuid::new_v4();
    let link = json!({"kind":"contact","id":contact});
    let text = format!("@[contact:{contact}]");
    save(
        &office,
        json!([
            {"kind":"contact","id":contact,"add":{"first_name":"Ada"}},
            {"kind":"note","id":note,"add":{"title":"Arrive","text":text,"about":[link]}}
        ]),
    )
    .await;
    let revise = async |saw: &str, want: &str| {
        let title = json!({"field":"title","saw":saw,"want":want});
        save(&office, json!([{"kind":"note","id":note,"edit":[title]}])).await
    };
    revise("Arrive", "Arrived").await;
    let removed = save(
        &office,
        json!([{"kind":"note","id":note,"edit":[{"field":"about","saw":link}]}]),
    )
    .await;
    shown(&office, contact, &[note]).await;
    back(&office, &removed).await;
    save(
        &office,
        json!([{"kind":"note","id":note,"edit":[{"field":"text","saw":text}]}]),
    )
    .await;
    revise("Arrived", "Left").await;
    shown(&office, contact, &[note]).await;
}

/// The company is the first target we look up, but comes last in this save.
/// Even a page of one has to compare places across all the records in the revision.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_save_can_fill_more_than_a_page_of_the_company() {
    let office = Office::open().await;
    let company = Uuid::new_v4();
    save(
        &office,
        json!([{"id":company,"kind":"company","add":{"name":"Reed"}}]),
    )
    .await;
    let mut ids = Vec::new();
    let mut batch = Vec::new();
    for _ in 0..26 {
        let id = Uuid::new_v4();
        ids.push(id);
        batch.push(json!({"id":id,"kind":"contact","add":{"first_name":"Ada","companies":[{"id":company}]}}));
    }
    batch.push(json!({"id":company,"kind":"company","edit":[{"field":"name","saw":"Reed","want":"Reed Hill"}]}));
    save(&office, json!(batch)).await;
    ids.extend([company, company]); // the rename and the original creation
    for limit in 1..=25 {
        let mut cursor = Value::Null;
        for expected in ids.chunks(limit) {
            let page = office
                .ok(
                    &office.business.owner,
                    "records/history",
                    json!({"id":company,"limit":limit,"cursor":cursor}),
                )
                .await;
            let got: Vec<_> = page["entries"]
                .as_array()
                .unwrap()
                .iter()
                .map(|entry| &entry["record_id"])
                .collect();
            assert_eq!(json!(got), json!(expected), "page size {limit}");
            cursor = page["next"].clone();
        }
        assert!(cursor.is_null());
    }
}

/// Late arrivals, equal moments (even across streams) and several places in one change.
/// The reference list uses only the inputs. No cursor, SQL order or server times in it.
async fn company_with_activity(office: &Office, company: Uuid) -> Vec<Uuid> {
    use std::cmp::Reverse;
    let mut expected = vec![(Reverse(1), 1, 0, company)];
    save(
        office,
        json!([{"id":company,"kind":"company","add":{"name":"Reed"}}]),
    )
    .await;
    let mut people = Vec::new();
    for revision in 2..=5 {
        let mut batch = Vec::new();
        for place in 0..4 {
            let id = Uuid::new_v4();
            people.push(id);
            let companies = if place == 3 {
                json!([])
            } else {
                expected.push((Reverse(revision), 1, place, id));
                json!([{"id":company}])
            };
            batch.push(
                json!({"id":id,"kind":"contact","add":{"first_name":"Ada","companies":companies}}),
            );
        }
        save(office, json!(batch)).await;
    }
    let mut seed = 471_u32;
    let mut random = || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        seed >> 12
    };
    let mut adds = Vec::new();
    let mut edits = Vec::new();
    let mut ids = Vec::new();
    let mut times = Vec::new();
    for _ in 0..55 {
        let id = Uuid::new_v4();
        let at = i64::from(random() % 6);
        let mut visible = false;
        let mut links = Vec::new();
        for (index, person) in people.iter().enumerate() {
            if random() % 6 == 0 {
                visible |= index % 4 != 3;
                links.push(json!({"field":"about","want":{"kind":"contact","id":person}}));
            }
        }
        if links.is_empty() {
            continue;
        }
        if visible {
            expected.push((Reverse(at), 0, 0, id));
        }
        ids.push(id);
        times.push(at);
        adds.push(json!({"kind":"note","id":id,"add":{"title":"Trip"}}));
        edits.push(json!({"kind":"note","id":id,"edit":links}));
    }
    save(office, json!(adds)).await;
    sqlx::query!(
        "UPDATE notes n SET created_at=coalesce(c.at,'2000-01-01'::timestamptz)
            FROM unnest($2::uuid[],$3::bigint[]) k(id,revision)
            LEFT JOIN record_changes c ON c.workspace_id=$1 AND c.revision=k.revision
            WHERE n.workspace_id=$1 AND n.id=k.id",
        office.business.workspace,
        &ids,
        &times
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    save(office, json!(edits)).await;
    expected.sort();
    expected.into_iter().map(|(.., id)| id).collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_page_size_walks_the_same_company_while_others_write() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = Uuid::new_v4();
    let mut expected = company_with_activity(&office, company).await;
    let ask = async |cursor: &Value, limit: u32| {
        office
            .ok(
                owner,
                "records/history",
                json!({"id":company,"cursor":cursor,"limit":limit}),
            )
            .await
    };
    for limit in [1, 2, 3, 7, 13, 25] {
        let mut page = ask(&Value::Null, limit).await;
        let mut got = Vec::new();
        let new = Uuid::new_v4();
        loop {
            let entries = page["entries"].as_array().unwrap();
            assert_ne!(entries.len(), 0);
            for one in entries {
                let key = if one["entry"] == "change" {
                    "record_id"
                } else {
                    "id"
                };
                got.push(serde_json::from_value::<Uuid>(one[key].clone()).unwrap());
            }
            assert_eq!(page["older"], expected.len() - got.len());
            if page["next"].is_null() {
                break;
            }
            assert_eq!(entries.len(), limit as usize);
            if got.len() == limit as usize {
                let link = json!({"kind":"company","id":company});
                let add = json!([{"id":new,"kind":"note","add":{"title":"Later","about":[link]}}]);
                let (next, _) = tokio::join!(
                    ask(&page["next"], limit),
                    office.save(&office.business.admin, add)
                );
                page = next;
                pointers(&office).await;
            } else {
                page = ask(&page["next"], limit).await;
            }
        }
        assert_eq!(got, expected);
        expected.insert(0, new);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn joined_revisions_leave_one_change_and_do_not_move_a_note() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = Uuid::new_v4();
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let link = json!({"kind":"contact","id":contact});
    save(
        &office,
        json!([{"id":id,"kind":"note","add":{"title":"First","about":[link]}}]),
    )
    .await;
    office.wait(10).await;
    let before = office.history(owner, &contact).await;
    let edit = async |saw: &str, want: &str| {
        save(
            &office,
            json!([{"kind":"note","id":id,"edit":[{"field":"title","saw":saw,"want":want}]}]),
        )
        .await
    };
    edit("First", "Second").await;
    let last = edit("Second", "Third").await;
    pointers(&office).await;
    assert_eq!(before, office.history(owner, &contact).await);
    let history = office.history(owner, &id.to_string()).await;
    assert_eq!(history.len(), 2);
    assert_eq!(history[0]["id"], last["mark"]);
    back(&office, &last).await;
    assert_eq!(before, office.history(owner, &contact).await);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_stretch_that_goes_on_stays_where_somebody_began_to_read() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let id = Uuid::new_v4();
    save(
        &office,
        json!([{"id":id,"kind":"note","add":{"title":"0"}}]),
    )
    .await;
    office.wait(11).await;
    let edit = async |field: &str, saw: Value, want: &str| {
        let edit = json!([{"field":field,"saw":saw,"want":want}]);
        save(&office, json!([{"kind":"note","id":id,"edit":edit}])).await
    };
    let first = edit("title", json!("0"), "1").await;
    // Something else above it, which is the first page.
    let about = office.add(owner, json!({"first_name":"Ada"})).await;
    let link = json!([{"field":"about","want":{"kind":"contact","id":about}}]);
    save(&office, json!([{"kind":"note","id":id,"edit":link}])).await;
    let ask = async |input: Value, cursor: &Value| {
        let mut input = input;
        input["cursor"] = cursor.clone();
        office.ok(owner, "records/history", input).await
    };
    let of_note = json!({"id":id,"limit":1});
    let page = ask(of_note.clone(), &Value::Null).await;
    assert_eq!(page["older"], 2, "{page}");
    // The same for all changes, of which a page has twenty-five.
    let people: Vec<_> = (0..25)
        .map(|_| json!({"kind":"contact","add":{"first_name":"Bo"}}))
        .collect();
    for one in people {
        save(&office, json!([one])).await;
    }
    let all = ask(json!({}), &Value::Null).await;
    let last = edit("title", json!("1"), "2").await;
    assert_eq!(last["joined"], first["mark"], "{last}");
    let older = ask(json!({}), &all["next"]).await;
    let older = older["entries"].as_array().unwrap();
    let of_title: Vec<_> = older
        .iter()
        .filter(|one| one["what"] == "edited" && one["fields"][0]["field"] == "title")
        .collect();
    assert_eq!(of_title.len(), 1, "{older:?}");
    assert_eq!(of_title[0]["id"], last["mark"]);
    assert_eq!(of_title[0]["fields"][0]["after"], "2");
    let next = ask(of_note, &page["next"]).await;
    assert_eq!(next["older"], 1, "{next}");
    let entry = &next["entries"][0];
    assert_eq!(entry["what"], "edited", "{next}");
    assert_eq!(entry["id"], last["mark"]);
    assert_eq!(entry["fields"][0]["after"], "2");
    let end = ask(json!({"id":id,"limit":1}), &next["next"]).await;
    assert_eq!(end["entries"][0]["what"], "added");
    assert!(end["next"].is_null());
}
