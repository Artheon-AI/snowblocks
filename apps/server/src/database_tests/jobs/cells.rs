use super::{Office, Uuid, Value, json, undo};

/// Compare the stored values, including what was hidden and what comes back with Undo.
async fn same_as_the_page(office: &Office, id: &str, column: &str, want: &str, trash: &[&str]) {
    let owner = &office.business.owner;
    let before = office.read(owner, id).await;
    let kind = &before["kind"];
    let fields = office
        .ok(owner, "records/fields", json!({"kind":kind}))
        .await;
    let input =
        json!({"row":before,"fields":fields["fields"],"column":column,"want":want,"trash":trash});
    let page = std::process::Command::new("bun")
        .args(["src/database_tests/jobs/cells.mjs", &input.to_string()])
        .output()
        .unwrap();
    assert!(
        page.status.success(),
        "{}",
        String::from_utf8_lossy(&page.stderr)
    );
    let edits: Value = serde_json::from_slice(&page.stdout).unwrap();
    let expected = if edits == "same" {
        before.clone()
    } else {
        let saved = office
            .save(owner, json!([{"id":id,"kind":kind,"edit":edits}]))
            .await;
        let expected = office.read(owner, id).await;
        undo(office, owner, &saved["mark"]).await;
        expected
    };
    let value = if column == "contacts" {
        json!(want.lines().collect::<Vec<_>>())
    } else if want.is_empty() {
        Value::Null
    } else {
        json!(want)
    };
    let job = office
        .ok(
            owner,
            "records/change",
            json!({"kind":kind,"ids":[id],"operation_id":Uuid::new_v4(),"set":{column:value}}),
        )
        .await;
    assert_eq!(job["skipped"], 0, "{column} {job}");
    let after = office.read(owner, id).await;
    if edits == "same" {
        assert_eq!(job["same"], 1);
    } else {
        undo(office, owner, &job["mark"]).await;
    }
    let back = office.read(owner, id).await;
    for key in [
        "companies",
        "emails",
        "phones",
        "main_company",
        "main_email",
        "main_phone",
        "contacts",
    ] {
        assert_eq!(after[key], expected[key], "{column} {key} {edits}");
        assert_eq!(back[key], before[key], "undo {column} {key} {edits}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_same_cell_in_one_save_and_in_a_job() {
    let o = Office::open().await;
    let owner = &o.business.owner;
    let companies=o.save(owner,json!([{"kind":"company","add":{"name":"Aster"}},{"kind":"company","add":{"name":"Blue"}},{"kind":"company","add":{"name":"Cedar"}}])).await;
    let company = |n: usize| companies["records"][n]["id"].as_str().unwrap();
    let ada=o.add(owner,json!({"first_name":"Ada","companies":[{"id":company(0),"job_title":"Writer"},{"id":company(1),"job_title":"Buyer"}],"emails":["a@example.com","b@example.com"],"phones":["+420123456789","+420987654321"]})).await;
    for (field, other, new) in [
        ("main_company", company(1), company(2)),
        ("main_email", "b@example.com", "c@example.com"),
        ("main_phone", "+420987654321", "+420111222333"),
    ] {
        for want in [other, new, ""] {
            same_as_the_page(&o, &ada, field, want, &[]).await;
        }
    }
    o.save(
        owner,
        json!([{"kind":"company","id":company(0),"trash":true}]),
    )
    .await;
    for want in [company(2), ""] {
        same_as_the_page(&o, &ada, "main_company", want, &[company(0)]).await;
    }
    let ben = o.add(owner, json!({"first_name":"Ben"})).await;
    let cy = o.add(owner, json!({"first_name":"Cy"})).await;
    let deal=o.save(owner,json!([{"kind":"deal","add":{"name":"Annual","contacts":[{"id":ada},{"id":ben}],"company":company(1)}}])).await;
    o.save(owner, json!([{"kind":"contact","id":ben,"trash":true}]))
        .await;
    for want in [cy.as_str(), ""] {
        same_as_the_page(
            &o,
            deal["records"][0]["id"].as_str().unwrap(),
            "contacts",
            want,
            &[&ben],
        )
        .await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_address_only_once_and_a_later_number_survives_undo() {
    let o = Office::open().await;
    let owner = &o.business.owner;
    let ids = super::contacts(&o).await;
    let start=o.ok(owner,"records/change",json!({"kind":"contact","where":[],"operation_id":Uuid::new_v4(),"set":{"main_email":"new@example.com","main_phone":"+420222333444"}})).await;
    while super::job_part(&o.db, super::KINDS, o.business.workspace)
        .await
        .unwrap()
    {}
    let job = super::show(&o, &start["id"]).await;
    assert_eq!(job["changed"], 1);
    assert_eq!(job["skipped"], 500);
    assert!(
        job["reasons"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["reason"] == "taken")
    );
    let changed = ids
        .iter()
        .find(|id| {
            !job["reasons"]
                .as_array()
                .unwrap()
                .iter()
                .any(|r| r["id"] == **id)
        })
        .unwrap();
    o.save(
        &o.business.admin,
        json!([{"id":changed,"kind":"contact","edit":[{"field":"phones","want":"+420888777666"}]}]),
    )
    .await;
    undo(&o, owner, &job["run"]).await;
    let after = o.read(owner, changed.as_str().unwrap()).await;
    assert_eq!(after["main_phone"], "+420888777666");
    assert!(after["main_email"].is_null());
    o.add(owner, json!({"emails":["new@example.com"]})).await;
}
