//! No file can be added without its content.
mod expiry;
mod folder;

use axum::body::{Body, to_bytes};
use axum::response::Response;
use http::{Request, StatusCode, header};
use serde_json::{Value, json};
use tower::Service;
use uuid::Uuid;

use super::super::{
    Person, context,
    records::{Office, saving},
};
use crate::ServerConfig;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_are_known_but_adding_one_needs_an_upload() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let given = json!([{"kind":"file","add":{"name":"Offer.pdf"}}]);
    let wrong = office.refused(owner, given).await;
    assert_eq!(wrong[0]["reason"], "missing");
    let add = |n| json!([{"kind":"file","add":{"name":"ř".repeat(n)}}]);
    let fits = office.refused(owner, add(255)).await;
    assert_eq!(fits.len(), 1);
    let long = office.refused(owner, add(256)).await;
    assert!(long.iter().any(|issue| issue["field"] == "name"));
    let list = office
        .ok(owner, "records/list", json!({"kind":"file"}))
        .await;
    assert_eq!(list["count"], 0);
}

pub(in crate::database_tests) async fn opened() -> (tempfile::TempDir, Office) {
    let dir = tempfile::tempdir().unwrap();
    let config = ServerConfig::from_vars(|name| {
        (name == "SNOWBLOCKS_FILES").then(|| dir.path().to_str().unwrap().to_owned())
    })
    .unwrap();
    let db = Office::alone().await.db;
    crate::uploads::Store::new(config.files.clone())
        .start(db.pool().unwrap())
        .await
        .unwrap();
    (dir, Office::configured(db, config).await)
}

async fn transfer(
    office: &Office,
    who: &Person,
    action: &str,
    body: Body,
    length: Option<u64>,
) -> Response {
    let path = format!(
        "/api/workspaces/{}/files/{action}",
        who.context.workspace_id
    );
    let mut request = Request::post(path)
        .header(header::HOST, "127.0.0.1:4010")
        .header(header::AUTHORIZATION, format!("Bearer {}", who.token))
        .header(
            "snowblocks-workspace",
            serde_json::to_string(&who.context).unwrap(),
        )
        .header(
            header::CONTENT_TYPE,
            if action == "upload" {
                "application/octet-stream"
            } else {
                "application/json"
            },
        )
        .body(body)
        .unwrap();
    if let Some(length) = length {
        request
            .headers_mut()
            .insert(header::CONTENT_LENGTH, length.into());
    }
    office.router.clone().call(request).await.unwrap()
}

pub(in crate::database_tests) async fn upload(office: &Office, body: impl Into<Body>) -> Value {
    let reply = transfer(office, &office.business.owner, "upload", body.into(), None).await;
    assert_eq!(reply.status(), StatusCode::OK);
    let bytes = to_bytes(reply.into_body(), 8192).await.unwrap();
    let saved: Value = serde_json::from_slice(&bytes).unwrap();
    saved["upload"].clone()
}

async fn download(office: &Office, who: &Person, id: &Value) -> Response {
    let body: Value = who.asks(json!({"id":id}));
    transfer(office, who, "download", Body::from(body.to_string()), None).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_come_back_unchanged_after_a_lost_answer_and_a_rename() {
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let contact = office.add(owner, json!({"first_name":"Ada"})).await;
    let bytes = b"%PDF-1.6\n\xFF";
    let token = upload(&office, &bytes[..]).await;
    let records = json!([{"kind":"file","upload":token,"add":{"name":"offer.txt","about":[{"kind":"contact","id":contact}]}}]);
    let input = saving(records.clone());
    let saved = office.ok(owner, "records/save", input.clone()).await;
    assert_eq!(office.ok(owner, "records/save", input).await, saved);
    assert_eq!(office.refused(owner, records).await[0]["reason"], "missing");
    let id = &saved["records"][0]["id"];
    let edit = |field, saw: Value, want: Value| json!([{"kind":"file","id":id,"edit":[{"field":field,"saw":saw,"want":want}]}]);
    office
        .save(owner, edit("name", json!("offer.txt"), json!("new.pdf")))
        .await;
    office
        .refused(owner, edit("size", json!(10), json!(5)))
        .await;
    office
        .refused(
            owner,
            edit("media_type", json!("application/pdf"), json!("text/plain")),
        )
        .await;
    let list = office
        .ok(
            owner,
            "records/list",
            json!({"kind":"file","sort":[{"field":"size"}]}),
        )
        .await;
    let row = &list["records"][0];
    assert_eq!(row["name"], "new.pdf");
    assert_eq!(row["size"], bytes.len());
    assert_eq!(row["media_type"], "application/pdf");
    assert_eq!(row["about"][0]["id"], contact);
    let response = download(&office, &office.business.admin, id).await;
    assert_eq!(response.status(), StatusCode::OK);
    let headers = response.headers();
    assert_eq!(headers[header::CONTENT_TYPE], "application/octet-stream");
    assert_eq!(headers[header::CONTENT_DISPOSITION], "attachment");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers["x-content-type-options"], "nosniff");
    assert!(
        headers["content-security-policy"]
            .to_str()
            .unwrap()
            .contains("sandbox")
    );
    assert_eq!(
        to_bytes(response.into_body(), 100).await.unwrap(),
        &bytes[..]
    );
}

fn addition(upload: &Value) -> Value {
    json!([{"kind":"file","upload":upload,"add":{"name":"details.txt"}}])
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_only_the_sender_claims_an_upload_and_only_one_save_wins() {
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let another = super::super::Business::start(&office.db).await;
    let uploaded = upload(&office, "details").await;
    let add = addition(&uploaded);
    let denied = office.refused(&office.business.admin, add.clone()).await;
    assert_eq!(denied[0]["reason"], "missing");
    assert_eq!(office.refused(&another.owner, add.clone()).await, denied);
    office.refused(owner, json!([add[0], add[0]])).await;
    office
        .refused(owner, json!([add[0],{"kind":"company","add":{}}]))
        .await;
    let save = || office.post(owner, "records/save", saving(add.clone()));
    let (a, b) = tokio::join!(save(), save());
    let (won, lost) = if a.0 == StatusCode::OK {
        (a, b)
    } else {
        (b, a)
    };
    assert_eq!(won.0, StatusCode::OK, "{won:?}");
    assert_eq!(lost.0, StatusCode::CONFLICT, "{lost:?}");
    assert_eq!(lost.1["problems"][0]["reason"], "missing");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_sent_before_somebody_left_are_not_theirs_when_they_come_back() {
    let (_dir, office) = opened().await;
    let admin = &office.business.admin;
    let reply = transfer(&office, admin, "upload", "details".into(), None).await;
    let bytes = to_bytes(reply.into_body(), 8192).await.unwrap();
    let sent: Value = serde_json::from_slice(&bytes).unwrap();
    sqlx::query!("DELETE FROM memberships WHERE id = $1", admin.membership)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    let back = Uuid::new_v4();
    sqlx::query!(
        "INSERT INTO memberships (id, workspace_id, account_id, role) VALUES ($1, $2, $3, 'editor')",
        back,
        office.business.workspace,
        admin.account
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    let instance = office.db.id().unwrap();
    let again = Person {
        account: admin.account,
        membership: back,
        context: context(instance, admin.account, office.business.workspace, back),
        token: admin.token.clone(),
    };
    let refused = office.refused(&again, addition(&sent["upload"])).await;
    assert_eq!(refused[0]["reason"], "missing");
}

async fn refused_download(office: &Office, who: &Person, id: &Value) {
    let response = download(office, who, id).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        to_bytes(response.into_body(), 1024).await.unwrap(),
        r#"{"error":"file_unavailable"}"#
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_give_nothing_away_after_access_ends_or_in_another_workspace() {
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let admin = &office.business.admin;
    let other = super::super::Business::start(&office.db).await;
    let uploaded = upload(&office, "one").await;
    let saved = office.save(owner, addition(&uploaded)).await;
    let id = &saved["records"][0]["id"];
    refused_download(&office, owner, &uploaded).await;
    refused_download(&office, &other.owner, id).await;
    assert_eq!(download(&office, admin, id).await.status(), StatusCode::OK);
    for trashed in [true, false] {
        let change = json!([{"kind":"file","id":id,"trash":trashed}]);
        office.save(owner, change).await;
        if trashed {
            refused_download(&office, &other.owner, id).await;
            let response = download(&office, admin, id).await;
            assert_eq!(response.status(), StatusCode::NOT_FOUND);
            assert_eq!(
                to_bytes(response.into_body(), 1024).await.unwrap(),
                r#"{"error":"file_trashed"}"#
            );
        }
    }
    assert_eq!(download(&office, admin, id).await.status(), StatusCode::OK);
    let pool = office.db.pool().unwrap();
    sqlx::query!("DELETE FROM memberships WHERE id = $1", admin.membership)
        .execute(pool)
        .await
        .unwrap();
    refused_download(&office, admin, id).await;
    sqlx::query!("DELETE FROM sessions WHERE account_id = $1", owner.account)
        .execute(pool)
        .await
        .unwrap();
    refused_download(&office, owner, id).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_that_have_no_record_expire_and_a_failed_removal_is_retried() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let store = crate::uploads::Store::new(Some(dir.path().to_owned()));
    store.running_for_a_day();
    let expired = upload(&office, "old").await;
    let used = upload(&office, "used").await;
    let saved = office.save(owner, addition(&used)).await;
    sqlx::query!(
        "UPDATE file_contents SET sent_at = now() - interval '25 hours' WHERE workspace_id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    office.refused(owner, addition(&expired)).await;
    let recent = upload(&office, "recent").await;
    let path = dir
        .path()
        .join(owner.context.workspace_id.clone())
        .join(expired.as_str().unwrap());
    let moved = path.with_extension("moved");
    std::fs::rename(&path, &moved).unwrap();
    std::fs::create_dir(&path).unwrap();
    store.expire(&office.db).await.unwrap();
    std::fs::remove_dir(&path).unwrap();
    std::fs::rename(&moved, &path).unwrap();
    store.expire(&office.db).await.unwrap();
    assert!(!path.exists());
    office.save(owner, addition(&recent)).await;
    assert_eq!(
        download(&office, owner, &saved["records"][0]["id"])
            .await
            .status(),
        StatusCode::OK
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_are_counted_even_without_a_length_and_even_if_the_header_lies() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let too_much = Body::from(vec![0; snowblocks_actions::FILE_LIMIT + 1]);
    let response = transfer(&office, owner, "upload", too_much, Some(1)).await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        dir.path()
            .join(&owner.context.workspace_id)
            .read_dir()
            .unwrap()
            .count(),
        0
    );
    let sent = upload(&office, vec![42; snowblocks_actions::FILE_LIMIT]).await;
    let added = office.save(owner, addition(&sent)).await;
    let got = download(&office, owner, &added["records"][0]["id"]).await;
    assert_eq!(
        to_bytes(got.into_body(), snowblocks_actions::FILE_LIMIT)
            .await
            .unwrap(),
        vec![42; snowblocks_actions::FILE_LIMIT]
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_cannot_be_saved_after_the_bytes_disappear() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let path = dir
        .path()
        .join(&owner.context.workspace_id)
        .join(token.as_str().unwrap());
    let away = path.with_extension("away");
    std::fs::rename(&path, &away).unwrap();
    let reply = office
        .post(owner, "records/save", saving(addition(&token)))
        .await;
    assert_eq!(reply.0, StatusCode::NOT_FOUND);
    assert_eq!(reply.1["error"], "file_missing");
    std::fs::rename(&away, &path).unwrap();
    office.save(owner, addition(&token)).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn files_need_a_folder_but_other_records_do_not() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    office.add(owner, json!({"first_name":"Ada"})).await;
    let reply = transfer(&office, owner, "upload", Body::from("new"), None).await;
    assert_eq!(reply.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        to_bytes(reply.into_body(), 1024).await.unwrap(),
        r#"{"error":"no_file_folder"}"#
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_has_the_files_of_its_contacts_and_deals_once_each() {
    let (_dir, office) = opened().await;
    let owner = &office.business.owner;
    let made = office
        .save(
            owner,
            json!([{"kind":"company","add":{"name":"Lind"}},{"kind":"company","add":{"name":"Berg"}}]),
        )
        .await;
    let (company, other) = (&made["records"][0]["id"], &made["records"][1]["id"]);
    let stands = json!([{"id":company}]);
    let made = office
        .save(
            owner,
            json!([
                {"kind":"contact","add":{"first_name":"Nora","companies":stands}},
                {"kind":"deal","add":{"name":"Pilot","company":company}},
            ]),
        )
        .await;
    let (contact, deal) = (&made["records"][0]["id"], &made["records"][1]["id"]);
    let about = |all: &[(&str, &Value)]| {
        let all = all.iter().map(|(kind, id)| json!({"kind":kind,"id":id}));
        all.collect::<Value>()
    };
    for (name, about) in [
        ("a own", about(&[("company", company)])),
        ("b contact", about(&[("contact", contact)])),
        ("c both", about(&[("deal", deal), ("company", company)])),
        ("d other", about(&[("company", other)])),
    ] {
        let content = upload(&office, name).await;
        office
            .save(
                owner,
                json!([{"kind":"file","upload":content,"add":{"name":name,"about":about}}]),
            )
            .await;
    }
    let shown = async |id: &Value| {
        let list = json!({"kind":"file","sort":[{"field":"name"}],
            "where":[{"field":"around","is":"is","value":id}]});
        let list = office.ok(owner, "records/list", list).await;
        let records = list["records"].as_array().unwrap();
        assert_eq!(list["count"], records.len());
        let names = records.iter().map(|one| one["name"].as_str().unwrap());
        names.map(str::to_owned).collect::<Vec<_>>()
    };
    assert_eq!(shown(company).await, ["a own", "b contact", "c both"]);
    assert_eq!(shown(contact).await, ["b contact"]);
    assert_eq!(shown(deal).await, ["c both"]);
    assert_eq!(shown(other).await, ["d other"]);
    office
        .save(owner, json!([{"kind":"contact","id":contact,"trash":true}]))
        .await;
    assert_eq!(shown(company).await, ["a own", "c both"]);
}
