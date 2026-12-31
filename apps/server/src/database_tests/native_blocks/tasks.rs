//! Tasks and the copy of the day that an open deal reads.
use serde_json::json;
use uuid::Uuid;

use super::super::Business;
use super::super::records::Office;
use super::super::undo::undo;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_day_and_open_on_each_link_follow_every_save() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let deal = office
        .save(
            owner,
            json!([{"kind":"deal","add":{
                "name":"New office", "contacts":[contact]
            }}]),
        )
        .await;
    let about =
        json!([{"kind":"contact","id":contact},{"kind":"deal","id":deal["records"][0]["id"]}]);
    let add = json!({"kind":"task","add":{"title":"Call Ada","due":"2027-01-03","about":about}});
    let both = office.save(owner, json!([add, add])).await;
    copies(&office, 4).await;
    let id = both["records"][0]["id"].as_str().unwrap();
    let other = &both["records"][1]["id"];
    assert_ne!(other, id);
    let read = office.read(owner, id).await;
    assert_eq!(read["name"], "Call Ada");
    assert_eq!(read["owner"], owner.context.actor.account_id);
    assert_eq!(read["due"], "2027-01-03");
    let list = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"task","search":"office"}),
        )
        .await;
    assert_eq!(list["count"], 2);
    let similar = office
        .ok(owner, "records/similar", json!({"ids":[id,other]}))
        .await;
    assert_eq!(similar["similar"], json!([]));
    let edit =
        json!([{"kind":"task","id":id,"edit":[{"field":"due","saw":"2027-01-03","want":null}]}]);
    let changed = office.save(owner, edit).await;
    copies(&office, 4).await;
    assert!(office.read(owner, id).await["due"].is_null());
    undo(&office, owner, &changed["mark"]).await;
    copies(&office, 4).await;
    assert_eq!(office.read(owner, id).await["due"], "2027-01-03");
    let trash = |trash| json!([{"kind":"task","id":id,"trash":trash}]);
    office.save(owner, trash(true)).await;
    copies(&office, 4).await;
    assert!(office.read(owner, id).await["trashed_at"].is_string());
    office.save(owner, trash(false)).await;
    copies(&office, 4).await;
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    office
        .ok(
            owner,
            "records/erase",
            json!({"ids":[contact],"operation_id":Uuid::new_v4()}),
        )
        .await;
    copies(&office, 2).await;
    let left = &office.read(owner, id).await["about"];
    assert_eq!(
        (left.as_array().unwrap().len(), &left[0]["id"]),
        (1, &about[1]["id"])
    );
    assert_eq!(
        office.history(owner, id).await[0]["fields"][0]["field"],
        "about"
    );
}

/// A missing link must not make the comparison pass.
async fn copies(office: &Office, count: i64) {
    let checked = sqlx::query!(
        r#"SELECT count(*) AS "links!", count(*) FILTER (WHERE a.task_created_at IS DISTINCT FROM t.created_at OR a.due IS DISTINCT FROM t.due
            OR a.open IS DISTINCT FROM (t.finished_at IS NULL AND t.trashed_at IS NULL)) AS "wrong!"
        FROM tasks t JOIN entry_about a ON a.workspace_id = t.workspace_id AND a.task_id = t.id
        WHERE t.workspace_id = $1"#,
        office.business.workspace,
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    assert_eq!((checked.links, checked.wrong), (count, 0));
}

/// Whoever adds a deal says its next step with it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deal_and_its_next_step_are_one_change() {
    let office = Office::open().await;
    let Business { owner, admin, .. } = &office.business;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let [deal, task] = [Uuid::new_v4(), Uuid::new_v4()];
    let both = |title: String| {
        json!([
            {"kind":"task","id":task,"add":{"title":title,"due":"2027-01-08",
                "owner":admin.context.actor.account_id,"about":[{"kind":"deal","id":deal}]}},
            {"kind":"deal","id":deal,"add":{"name":"New office","contacts":[contact],
                "owner":admin.context.actor.account_id}},
        ])
    };
    let count = async |kind: &str| {
        let list = office.ok(owner, "records/list", json!({"kind":kind})).await;
        list["count"].as_i64().unwrap()
    };

    // The step cannot be saved, so the deal is not there either.
    let problems = office.refused(owner, both("x".repeat(401))).await;
    assert_eq!(
        (&problems[0]["at"], &problems[0]["field"]),
        (&json!(0), &json!("title"))
    );
    assert_eq!((count("deal").await, count("task").await), (0, 0));

    let saved = office.save(owner, both("Send the offer".into())).await;
    let step = office.read(owner, &task.to_string()).await;
    assert_eq!(step["owner"], admin.context.actor.account_id.clone());
    assert_eq!(step["about"][0]["id"], deal.to_string());
    let read = office.read(owner, &deal.to_string()).await;
    assert_eq!(read["next_step"]["id"], task.to_string(), "{read}");
    copies(&office, 1).await;
    // One entry has both, and one undo takes both back.
    let [of_deal, of_task] = [
        office.history(owner, &deal.to_string()).await,
        office.history(owner, &task.to_string()).await,
    ];
    assert_eq!(of_deal[0]["mark"], of_task[0]["mark"]);
    undo(&office, owner, &saved["mark"]).await;
    assert_eq!((count("deal").await, count("task").await), (0, 0));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_task_made_by_the_server_can_have_no_author() {
    let office = Office::open().await;
    let pool = office.db.pool().unwrap();
    let insert = async |server: bool| {
        sqlx::query!(
            "INSERT INTO tasks (workspace_id, id, version, title, search, by_server)
        VALUES ($1,gen_random_uuid(),1,'Renew','renew',$2)",
            office.business.workspace,
            server,
        )
        .execute(pool)
        .await
    };
    let refused = insert(false).await.unwrap_err();
    assert!(refused.as_database_error().unwrap().is_check_violation());
    insert(true).await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn somebody_can_change_a_task_that_the_server_added_alone() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let new = json!([{"kind":"task","add":{"title":"Renew"}}]);
    let made = office.save(owner, new).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    // Give it the same provenance as a task from the first pass.
    sqlx::query!(
        "UPDATE tasks SET added_by = NULL, by_server = true WHERE workspace_id = $1 AND id = $2",
        office.business.workspace,
        Uuid::parse_str(id).unwrap()
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let edit =
        json!([{"kind":"task","id":id,"edit":[{"field":"title","saw":"Renew","want":"Call"}]}]);
    office.save(owner, edit).await;
    let read = office.read(owner, id).await;
    assert!(read["added_by"].is_null());
    assert_eq!(read["title"], "Call");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_last_finish_leaves_a_deal_without_a_step() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let deal = office
        .save(owner, json!([{"kind":"deal","add":{"contacts":[contact]}}]))
        .await;
    let deal = &deal["records"][0]["id"];
    let add = json!({"kind":"task","add":{"title":"Call","about":[{"kind":"deal","id":deal}]}});
    let tasks = office.save(owner, json!([add, add])).await;
    let first = &tasks["records"][0]["id"];
    let second = &tasks["records"][1]["id"];
    let finish = |id: &serde_json::Value| json!({"operation_id":Uuid::new_v4(),"records":[{"kind":"task","id":id,"finish":true}]});
    let a = finish(first);
    let b = finish(second);
    let (one, two) = tokio::join!(
        office.ok(owner, "records/save", a.clone()),
        office.ok(admin, "records/save", b.clone())
    );
    let mut left = [&one, &two]
        .into_iter()
        .filter_map(|s| s["without_next_step"].as_array())
        .flatten();
    assert_eq!(left.next(), Some(deal));
    assert_eq!(left.next(), None);
    copies(&office, 2).await;
    let again = finish(first);
    let noop = office.ok(admin, "records/save", again.clone()).await;
    assert!(noop["revision"].is_null());
    let read = office.read(owner, first.as_str().unwrap()).await;
    assert_eq!(read["finished_by"], owner.context.actor.account_id);
    assert!(read["finished_at"].is_string());
    let back = office
        .save(owner, json!([{"kind":"task","id":first,"finish":false}]))
        .await;
    copies(&office, 2).await;
    assert_eq!(office.ok(admin, "records/save", again).await, noop);
    assert_eq!(office.ok(owner, "records/save", a).await, one);
    assert_eq!(office.ok(admin, "records/save", b).await, two);
    let open = office.read(owner, first.as_str().unwrap()).await;
    assert!(open["finished_at"].is_null() && open["finished_by"].is_null());
    undo(&office, owner, &back["mark"]).await;
    copies(&office, 2).await;
    assert_eq!(
        office.read(owner, first.as_str().unwrap()).await["finished_at"],
        read["finished_at"]
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_oldest_open_task_on_the_earliest_day_is_the_next_step() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let new = |name: &str| json!({"kind":"deal","add":{"name":name,"contacts":[contact]}});
    let deals = office
        .save(owner, json!([new("A"), new("B"), new("C")]))
        .await;
    let a = &deals["records"][0]["id"];
    let b = &deals["records"][1]["id"];
    let c = &deals["records"][2]["id"];
    let task = |deal: &serde_json::Value| json!({"kind":"task","add":{"title":"Call","about":[{"kind":"deal","id":deal}]}});
    let mut dated = task(a);
    dated["add"]["due"] = json!("2027-01-03");
    let made = office
        .save(owner, json!([task(a), task(b), dated, dated]))
        .await;
    let first = std::cmp::min(
        made["records"][2]["id"].as_str().unwrap(),
        made["records"][3]["id"].as_str().unwrap(),
    );
    let mut later = dated.clone();
    later["id"] = json!("00000000-0000-4000-8000-000000000001");
    office.save(owner, json!([later])).await;
    assert_eq!(
        office.read(owner, a.as_str().unwrap()).await["next_step"]["id"],
        first
    );
    for (descending, order) in [(false, json!([a, b, c])), (true, json!([b, a, c]))] {
        let list = office
            .ok(
                owner,
                "records/list",
                json!({"kind":"deal","sort":[{"field":"next_step","descending":descending}]}),
            )
            .await;
        assert_eq!(list["count"], 3);
        assert!(
            list["depends_on"]
                .as_array()
                .unwrap()
                .contains(&json!("task"))
        );
        for i in 0..3 {
            assert_eq!(list["records"][i]["id"], order[i]);
        }
    }
    for (is, count) in [("empty", 1), ("filled", 2)] {
        let list = office
            .ok(
                owner,
                "records/list",
                json!({"kind":"deal","where":[{"field":"next_step","is":is}]}),
            )
            .await;
        assert_eq!(list["count"], count);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_lists_that_depend_on_today_name_the_workspace_day() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let list = async |q| office.ok(owner, "records/list", q).await;
    for kind in ["deal", "task", "contact"] {
        let plain = list(json!({"kind":kind})).await;
        assert!(plain.get("for_day").is_none());
        let dated=list(json!({"kind":kind,"where":[{"field":"created_at","is":"before","value":"2027-01-03"}]})).await;
        assert!(dated.get("for_day").is_none());
        let relative =
            list(json!({"kind":kind,"any":[{"field":"created_at","is":"before","value":"today"}]}))
                .await;
        assert!(relative["for_day"].is_string(), "{relative}");
    }
    let shown = list(json!({"kind":"deal","shown":["days_in_stage"]})).await;
    let sorted = list(json!({"kind":"deal","sort":[{"field":"days_in_stage"}]})).await;
    assert!(shown["for_day"].is_string());
    assert_eq!(shown["for_day"], sorted["for_day"]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_search_reads_a_date_on_the_day_of_the_workspace_and_a_moment_on_that_of_the_reader() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    // Between these two it is another day at every hour.
    sqlx::query!(
        "UPDATE workspaces SET time_zone = 'Pacific/Kiritimati' WHERE id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let day = sqlx::query_scalar!(
        r#"SELECT (now() AT TIME ZONE 'Pacific/Kiritimati')::date::text AS "day!""#
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap();
    let made = json!([{"kind":"task","add":{"title":"Call","due":day}}]);
    office.save(owner, made).await;
    let asked = json!({"kind":"task","search":"today","shown":["due","created_at"],
        "time_zone":"Pacific/Pago_Pago"});
    let found = office.ok(owner, "records/hits", asked).await;
    assert_eq!(found["hits"][0]["fields"], json!([0, 1]), "{found}");
    assert_eq!(found["for_day"], json!(day));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_by_day_says_how_many_are_late_due_today_later_and_without_a_day() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    // Where it is another day than in most of the world for half of the day.
    sqlx::query!(
        "UPDATE workspaces SET time_zone = 'Pacific/Kiritimati' WHERE id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let days: Vec<String> = sqlx::query_scalar!(
        r#"SELECT to_char((now() AT TIME ZONE 'Pacific/Kiritimati')::date + d, 'YYYY-MM-DD') AS "day!"
        FROM unnest(ARRAY[-9, -1, 0, 1, 40]) d"#
    )
    .fetch_all(office.db.pool().unwrap())
    .await
    .unwrap();
    let task = |due: Option<&String>| json!({"kind":"task","add":{"title":"Call","due":due}});
    let mut all: Vec<_> = days.iter().rev().map(|day| task(Some(day))).collect();
    all.extend([task(None), task(None), task(None), task(Some(&days[0]))]);
    let made = office.save(owner, json!(all)).await;
    let id = |at: usize| made["records"][at]["id"].clone();
    let done = json!([{"kind":"task","id":id(8),"finish":true}]);
    office.save(owner, done).await;
    let open = json!({"kind":"task","by_day":true,
        "where":[{"field":"finished_at","is":"empty"}],
        "sort":[{"field":"due"},{"field":"created_at"}]});
    let list = office.ok(owner, "records/list", open.clone()).await;
    let expected = json!({"before":2,"today":1,"after":2,"without":3});
    assert_eq!((&list["count"], &list["days"]), (&json!(8), &expected));
    // The day decides where one part ends, so the page hears of the next one.
    assert_eq!(list["for_day"], json!(days[2]));
    for (at, record) in list["records"].as_array().unwrap()[..5].iter().enumerate() {
        assert_eq!(record["id"], id(4 - at));
    }

    // Only how many there are, for whoever shows nothing else.
    let mut few = open.clone();
    few["count_only"] = json!(true);
    let few = office.ok(owner, "records/list", few).await;
    assert_eq!((&few["count"], &few["records"]), (&json!(8), &json!([])));
    assert_eq!(few["days"], expected);
    assert!(few["next"].is_null());

    // By another order the parts would not stand one after the other.
    for sort in [
        json!([]),
        json!([{"field":"title"},{"field":"due"}]),
        json!([{"field":"due","descending":true}]),
        json!([{"field":"created_at"}]),
    ] {
        let mut other = open.clone();
        other["sort"] = sort;
        let (status, _) = office.post(owner, "records/list", other).await;
        assert_eq!(status, 400);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_a_task_is_about_stays_in_the_order_in_which_it_was_added() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let named = |name: &str| json!({"kind":"company","add":{"name":name}});
    let made = office
        .save(owner, json!([named("Ash"), named("Birch"), named("Cedar")]))
        .await;
    let mut links: Vec<_> = made["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| json!({"kind":"company","id":one["id"]}))
        .collect();
    // The ID may not decide it.
    links.sort_by_key(|one| std::cmp::Reverse(one["id"].to_string()));
    let task = |about| json!({"kind":"task","add":{"title":"Call","about":about}});
    let made = office
        .save(owner, json!([task(&links[..]), task(&links[1..])]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let order = async || {
        let task = office.read(owner, id).await;
        let about = task["about"].as_array().unwrap().iter();
        about.map(|one| one["id"].clone()).collect::<Vec<_>>()
    };
    let ids = |all: [usize; 3]| all.map(|at| links[at]["id"].clone()).to_vec();
    assert_eq!(order().await, ids([0, 1, 2]));

    let edit = |edit| json!([{"kind":"task","id":id,"edit":[edit]}]);
    let first = &links[0];
    let taken = office
        .save(owner, edit(json!({"field":"about","saw":first})))
        .await;
    assert_eq!(order().await, ids([0, 1, 2])[1..]);
    undo(&office, owner, &taken["mark"]).await;
    assert_eq!(order().await, ids([0, 1, 2]));
    office
        .save(owner, edit(json!({"field":"about","saw":first})))
        .await;
    office
        .save(owner, edit(json!({"field":"about","want":first})))
        .await;
    assert_eq!(order().await, ids([1, 2, 0]));

    // Erasing the first one leaves the others as they were.
    let gone = &links[1]["id"];
    office
        .save(owner, json!([{"kind":"company","id":gone,"trash":true}]))
        .await;
    erase(&office, gone.clone()).await;
    assert_eq!(order().await, ids([2, 0, 1])[..2]);
}

/// Both sides have exactly one counterpart in this fixture, including while the
/// other request is still in flight. A missing link is as bad as a stale one.
async fn paired(office: &Office) {
    let bad=sqlx::query_scalar!(
        r#"WITH links AS (SELECT task_id, due, open, task_created_at, count(*) OVER (PARTITION BY task_id) AS n
            FROM entry_about WHERE workspace_id=$1 AND task_id IS NOT NULL),
        here AS (SELECT * FROM tasks WHERE workspace_id=$1)
        SELECT count(*) AS "bad!" FROM here t FULL JOIN links l ON t.id=l.task_id
        WHERE l.n IS DISTINCT FROM 1 OR t.id IS NULL OR t.due IS DISTINCT FROM l.due
         OR l.task_created_at IS DISTINCT FROM t.created_at
         OR l.open IS DISTINCT FROM (t.finished_at IS NULL AND t.trashed_at IS NULL)"#,
        office.business.workspace
    ).fetch_one(office.db.pool().unwrap()).await.unwrap();
    assert_eq!(bad, 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn task_links_during_races_and_after_taking_changes_back() {
    use super::super::records::saving;
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let deal = json!({"kind":"deal","add":{"contacts":[contact]}});
    let deals = office.save(owner, json!([deal, deal])).await;
    let about = |at: usize| json!({"kind":"deal","id":deals["records"][at]["id"]});
    let add = json!({"kind":"task","add":{"title":"Call","about":[about(0)],"due":"2031-04-04"}});
    let task = office.save(owner, json!([add])).await;
    paired(&office).await;
    let id = task["records"][0]["id"].as_str().unwrap();
    let finish = |yes| json!({"kind":"task","id":id,"finish":yes});
    let trash = |yes| json!({"kind":"task","id":id,"trash":yes});
    let change = |field: &str, from: serde_json::Value, to: serde_json::Value| {
        let edit = if field == "about" {
            json!([{"field":field,"saw":from},{"field":field,"want":to}])
        } else {
            json!([{"field":field,"saw":from,"want":to}])
        };
        json!({"kind":"task","id":id,"edit":edit})
    };
    let move_to = |at: usize| change("about", about(1 - at), about(at));
    let save = async |one| {
        let saved = office.save(owner, json!([one])).await;
        paired(&office).await;
        saved["mark"].clone()
    };
    for one in [finish(true), move_to(1), trash(true)] {
        let mark = save(one).await;
        undo(&office, owner, &mark).await;
        paired(&office).await;
    }
    let removed = save(trash(true)).await;
    let restored = save(trash(false)).await;
    undo(&office, owner, &restored).await;
    paired(&office).await;
    undo(&office, owner, &removed).await;
    paired(&office).await;
    same_task_and_agent_run(&office, id, add).await;

    let race = async |who, op| {
        let (status, answer) = office.post(who, "records/save", saving(json!([op]))).await;
        assert!(
            status.is_success() || answer["error"] == "records_refused",
            "{answer}"
        );
        paired(&office).await;
        answer["mark"].clone()
    };
    for byte in (0..3).flat_map(|_| *Uuid::new_v4().as_bytes()) {
        let before = office.read(owner, id).await;
        let to = usize::from(before["about"][0]["id"] == about(0)["id"]);
        let due = &before["due"];
        let new = if due.is_null() {
            json!("2030-07-07")
        } else {
            json!(null)
        };
        let choose = |n: u8| match n % 6 {
            0 => move_to(to),
            1 => change("due", due.clone(), new.clone()),
            2 => trash(true),
            3 => trash(false),
            4 => finish(true),
            _ => finish(false),
        };
        let (left, right) = tokio::join!(race(owner, choose(byte)), race(admin, choose(byte >> 4)));
        if let Some(mark) = [left, right].iter().find(|m| m.is_string())
            && byte % 2 == 0
        {
            let undoing = async {
                undo(&office, owner, mark).await;
                paired(&office).await;
            };
            tokio::join!(undoing, race(admin, choose(byte >> 2)));
        }
    }
    save(trash(false)).await;
    if office.read(owner, id).await["about"][0]["id"] == about(0)["id"] {
        save(move_to(1)).await;
    }
    let target = office.read(owner, id).await["about"][0]["id"].clone();
    office
        .save(owner, json!([{"kind":"deal","id":target,"trash":true}]))
        .await;
    paired(&office).await;
    erase(&office, target).await;
    assert!(office.read(owner, id).await.is_null());
    paired(&office).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_move_reaches_both_deals_but_no_other_deal() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let add = json!({"kind":"deal","add":{"contacts":[contact]}});
    let deals = office.save(owner, json!([add, add, add])).await;
    let about = |at: usize| json!({"kind":"deal","id":deals["records"][at]["id"]});
    let task = office
        .save(
            owner,
            json!([{"kind":"task","add":{"title":"Call","about":[about(0)]}}]),
        )
        .await;
    let id = &task["records"][0]["id"];
    let news = async |save: &serde_json::Value| {
        let seen = json!([{"revision":save["revision"],"mark":save["mark"]}]);
        sqlx::query_scalar!(
            r#"SELECT to_jsonb(n) AS "news!" FROM record_news($1, $2, $3, ARRAY['deal']) n"#,
            office.business.workspace,
            save["revision"].as_i64(),
            seen
        )
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap()
    };
    let moved = office
        .save(
            owner,
            json!([{"kind":"task","id":id,"edit":[
        {"field":"about","saw":about(0)},{"field":"about","want":about(1)}]}]),
        )
        .await;
    let changed = news(&task).await;
    let steps = changed["steps"].as_array().unwrap();
    assert_eq!(steps.len(), 2);
    assert!(steps.contains(&about(0)["id"]) && steps.contains(&about(1)["id"]));
    office
        .save(owner, json!([{"kind":"task","id":id,"finish":true}]))
        .await;
    assert_eq!(news(&moved).await["steps"], json!([about(1)["id"]]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_next_page_keeps_undated_steps_before_missing_ones() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let deal = json!({"kind":"deal","add":{"contacts":[contact]}});
    let deals = office.save(owner, json!(vec![deal; 70])).await;
    let ids = deals["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| &one["id"]);
    let mut ids: Vec<_> = ids.collect();
    let tasks: Vec<_> = ids[..55]
        .iter()
        .map(|id| {
            json!({"kind":"task","add":{
                "title":"Call","about":[{"kind":"deal","id":id}]
            }})
        })
        .collect();
    office.save(owner, json!(tasks)).await;
    ids[..55].sort_by_key(|id| id.as_str());
    ids[55..].sort_by_key(|id| id.as_str());
    for descending in [true, false] {
        let mut query =
            json!({"kind":"deal","sort":[{"field":"next_step","descending":descending}]});
        let first = office.ok(owner, "records/list", query.clone()).await;
        assert_eq!(first["count"], 70);
        query["cursor"] = first["next"].clone();
        let rest = office.ok(owner, "records/list", query).await;
        assert!(rest["next"].is_null());
        let pages = [first, rest];
        let listed = pages
            .iter()
            .flat_map(|page| page["records"].as_array().unwrap());
        assert_eq!(listed.map(|r| &r["id"]).collect::<Vec<_>>(), ids);
    }
}

/// The first finish wins. Taking back an agent run restores that same task
/// and puts only the task it added in the trash.
async fn same_task_and_agent_run(office: &Office, id: &str, add: serde_json::Value) {
    use super::super::undo::{agent, at_a_terminal};
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let finish = |yes| json!({"kind":"task","id":id,"finish":yes});
    let (one, two) = tokio::join!(
        office.save(owner, json!([finish(true)])),
        office.save(admin, json!([finish(true)]))
    );
    assert_ne!(one["revision"].is_null(), two["revision"].is_null());
    let first = if one["revision"].is_null() {
        admin
    } else {
        owner
    };
    assert_eq!(
        office.read(owner, id).await["finished_by"],
        first.context.actor.account_id
    );
    office.save(owner, json!([finish(false)])).await;
    paired(office).await;
    at_a_terminal(office, owner).await;
    agent(office, owner, json!([add])).await;
    paired(office).await;
    agent(office, owner, json!([finish(true)])).await;
    paired(office).await;
    let run = office.history(owner, id).await[0]["run"].clone();
    undo(office, owner, &run).await;
    paired(office).await;
    assert!(office.read(owner, id).await["finished_at"].is_null());
    let tasks = office
        .ok(owner, "records/list", json!({"kind":"task"}))
        .await;
    assert_eq!(tasks["count"], 1);
}

async fn erase(office: &Office, id: serde_json::Value) {
    office
        .ok(
            &office.business.owner,
            "records/erase",
            json!({"ids":[id],"operation_id":Uuid::new_v4()}),
        )
        .await;
}

impl Office {
    /// Each generated record in these saves has exactly one link.
    pub(in crate::database_tests) async fn check_task_links(&self, count: i64) {
        copies(self, count).await;
        paired(self).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn history_names_who_assigned_a_task_to_whom_and_when() {
    let office = Office::open().await;
    let (owner, admin) = (&office.business.owner, &office.business.admin);
    let made = office
        .save(owner, json!([{"kind":"task","add":{"title":"Call"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let before = office.read(owner, id).await["owner"].clone();
    office.save(owner,json!([{"kind":"task","id":id,"edit":[{"field":"owner","saw":before,"want":admin.account}]}])).await;
    let entry = &office.history(owner, id).await[0];
    let username = sqlx::query_scalar!("SELECT username FROM accounts WHERE id=$1", owner.account)
        .fetch_one(office.db.pool().unwrap())
        .await
        .unwrap();
    assert_eq!(entry["person"]["username"], username, "{entry}");
    assert!(entry["at"].is_string());
    assert_eq!(entry["record_id"], id);
    assert_eq!(entry["fields"][0]["after"], json!(admin.account));
}

/// How many open tasks stand with a record and what they are called, the earliest day first.
async fn around(
    office: &Office,
    who: &super::super::Person,
    id: &serde_json::Value,
) -> (i64, Vec<String>) {
    let list = json!({"kind":"task","sort":[{"field":"due"}],"where":[
        {"field":"finished_at","is":"empty"},{"field":"around","is":"is","value":id}]});
    let list = office.ok(who, "records/list", list).await;
    let depends = list["depends_on"].as_array().unwrap();
    for kind in ["company", "contact", "deal", "task"] {
        assert!(depends.contains(&json!(kind)), "{depends:?}");
    }
    let names = list["records"].as_array().unwrap().iter();
    let names = names.map(|one| one["name"].as_str().unwrap().to_owned());
    (list["count"].as_i64().unwrap(), names.collect())
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_has_the_tasks_of_its_contacts_and_deals_once_each() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let viewer = &super::super::actions::joins(&office.db, &office.business, "viewer").await;
    let named = |name: &str| json!({"kind":"company","add":{"name":name}});
    let made = office
        .save(owner, json!([named("Lind"), named("Berg")]))
        .await;
    let [company, other] = [0, 1].map(|at| &made["records"][at]["id"]);
    let made = office
        .save(
            owner,
            json!([
                {"kind":"contact","add":{"first_name":"Nora","companies":[{"id":company}]}},
                {"kind":"contact","add":{"first_name":"Emil","companies":[{"id":other}]}},
                {"kind":"deal","add":{"name":"Harbour","company":company}},
            ]),
        )
        .await;
    let [nora, emil, deal] = [0, 1, 2].map(|at| &made["records"][at]["id"]);
    let link = |kind: &str, id: &serde_json::Value| json!({"kind":kind,"id":id});
    let task = |title: &str, day: i32, about: serde_json::Value| {
        let due = format!("2027-01-0{day}");
        json!({"kind":"task","add":{"title":title,"due":due,"about":about}})
    };
    let all = json!([
        link("company", company),
        link("contact", nora),
        link("deal", deal)
    ]);
    let made = office
        .save(
            owner,
            json!([
                task("all", 1, all),
                task("nora", 2, json!([link("contact", nora)])),
                task("deal", 3, json!([link("deal", deal)])),
                task("emil", 4, json!([link("contact", emil)])),
                task("nobody", 5, json!([])),
                task("done", 6, json!([link("contact", nora)])),
                task("gone", 7, json!([link("company", company)])),
            ]),
        )
        .await;
    office
        .save(
            owner,
            json!([
                {"kind":"task","id":made["records"][5]["id"],"finish":true},
            ]),
        )
        .await;
    let trash = |kind: &str, id: &serde_json::Value| json!([{"kind":kind,"id":id,"trash":true}]);
    office
        .save(owner, trash("task", &made["records"][6]["id"]))
        .await;
    let says = |names: &[&str]| {
        let count = i64::try_from(names.len()).unwrap();
        (count, names.iter().map(|&one| one.to_owned()).collect())
    };
    for who in [owner, viewer] {
        let its = around(&office, who, company).await;
        assert_eq!(its, says(&["all", "nora", "deal"]));
        assert_eq!(around(&office, who, nora).await, says(&["all", "nora"]));
        assert_eq!(around(&office, who, deal).await, says(&["all", "deal"]));
    }
    // What is reached only through a record in the trash goes along, and comes back with it. The
    // page of that record still has it.
    let deleted = office.save(owner, trash("contact", nora)).await;
    let its = around(&office, owner, company).await;
    assert_eq!(its, says(&["all", "deal"]));
    assert_eq!(around(&office, owner, nora).await, says(&["all", "nora"]));
    undo(&office, owner, &deleted["mark"]).await;
    // Whoever moves to another company takes theirs along, and so does a deal.
    let moves = json!([
        {"kind":"contact","id":nora,"edit":[
            {"field":"companies","saw":{"id":company}}, {"field":"companies","want":{"id":other}}]},
        {"kind":"deal","id":deal,"edit":[
            {"field":"company","saw":{"id":company},"want":{"id":other}}]},
    ]);
    office.save(owner, moves).await;
    assert_eq!(around(&office, owner, company).await, says(&["all"]));
    let its = around(&office, owner, other).await;
    assert_eq!(its, says(&["all", "nora", "deal", "emil"]));

    // A page that shows only a few asks for no more, and goes on where they end.
    let mut few = json!({"kind":"task","limit":2,"sort":[{"field":"due"}],
        "where":[{"field":"around","is":"is","value":other}]});
    let first = office.ok(owner, "records/list", few.clone()).await;
    let ids = |list: &serde_json::Value| list["records"].as_array().unwrap().len();
    assert_eq!((&first["count"], ids(&first)), (&json!(5), 2));
    few["cursor"] = first["next"].clone();
    let next = office.ok(owner, "records/list", few.clone()).await;
    assert_eq!(next["records"][0]["name"], "deal");
    few["cursor"] = json!(null);
    for limit in [0, 51] {
        few["limit"] = json!(limit);
        let (status, _) = office.post(owner, "records/list", few.clone()).await;
        assert_eq!(status, 400);
    }
}
