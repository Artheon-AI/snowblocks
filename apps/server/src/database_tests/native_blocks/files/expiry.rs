use std::fs;
use uuid::Uuid;

use super::*;
use crate::platform::Write;
use crate::uploads::Store;

async fn trash(office: &Office, kind: &str, id: &str) {
    let one = json!([{ "kind": kind, "id": id, "trash": true }]);
    office.save(&office.business.owner, one).await;
}

async fn erase(office: &Office, id: &str) {
    let these = json!({ "operation_id": Uuid::new_v4(), "ids": [id] });
    office
        .ok(&office.business.owner, "records/erase", these)
        .await;
}

async fn unused(office: &Office, id: &Value) -> bool {
    sqlx::query_scalar!(
        r#"SELECT used_at IS NOT NULL AND unused_since IS NOT NULL AS "unused!"
           FROM file_contents WHERE workspace_id=$1 AND id=$2"#,
        office.business.workspace,
        Uuid::parse_str(id.as_str().unwrap()).unwrap()
    )
    .fetch_one(office.db.pool().unwrap())
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_last_record_takes_the_content_even_if_both_go_together() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let first = office.save(owner, addition(&token)).await;
    let id = first["records"][0]["id"].as_str().unwrap();
    // Several imported records can name the same bytes. An ordinary save
    // still cannot spend one person's upload twice.
    let mut others = Vec::new();
    for _ in 0..2 {
        let another = upload(&office, "details").await;
        let second = office.save(owner, addition(&another)).await;
        let other = second["records"][0]["id"].as_str().unwrap();
        sqlx::query!(
            "UPDATE files SET content_id=$1 WHERE workspace_id=$2 AND id=$3",
            Uuid::parse_str(token.as_str().unwrap()).unwrap(),
            office.business.workspace,
            Uuid::parse_str(other).unwrap()
        )
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
        trash(&office, "file", other).await;
        others.push(other.to_owned());
    }
    trash(&office, "file", id).await;
    assert!(!unused(&office, &token).await);
    erase(&office, id).await;
    assert!(!unused(&office, &token).await);
    tokio::join!(erase(&office, &others[0]), erase(&office, &others[1]));
    removed(&dir, &office, &token).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_file_lasts_thirty_days_in_the_trash_and_its_contents_fifteen_more() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let saved = office.save(owner, addition(&token)).await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    trash(&office, "file", id).await;
    let path = dir
        .path()
        .join(&owner.context.workspace_id)
        .join(token.as_str().unwrap());
    for days in [29, 31] {
        sqlx::query!(
            "UPDATE files SET trashed_at=now()-make_interval(days=>$2) WHERE workspace_id=$1",
            office.business.workspace,
            days
        )
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
        // A stopped server finishes just the current round.
        office.db.live.stop();
        crate::records::tidy(office.db.clone(), crate::native_blocks::crm::KINDS).await;
        if days == 29 {
            assert!(!unused(&office, &token).await);
            assert!(path.exists());
        }
    }
    assert!(unused(&office, &token).await);
    let store = Store::new(Some(dir.path().to_owned()));
    for hours in [359, 361] {
        sqlx::query!(
            "UPDATE file_contents SET unused_since=now()-make_interval(hours=>$2) WHERE workspace_id=$1",
            office.business.workspace,
            hours
        )
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
        store.expire(&office.db).await.unwrap();
        assert_eq!(path.exists(), hours == 359);
    }
    removed(&dir, &office, &token).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_contact_takes_only_its_own_files() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let a = office.add(owner, json!({"first_name":"Ada"})).await;
    let b = office.add(owner, json!({"first_name":"Bea"})).await;
    let only = upload(&office, "one").await;
    let both = upload(&office, "two").await;
    let link = |id: &str| json!({"kind":"contact","id":id});
    office
        .save(
            owner,
            json!([
                {"kind":"file","upload":only,"add":{"name":"one","about":[link(&a)]}},
                {"kind":"file","upload":both,"add":{"name":"two","about":[link(&a),link(&b)]}}
            ]),
        )
        .await;
    trash(&office, "contact", &a).await;
    erase(&office, &a).await;
    removed(&dir, &office, &only).await;
    assert!(!unused(&office, &both).await);
    let list = office
        .ok(owner, "records/list", json!({"kind":"file"}))
        .await;
    assert_eq!(list["count"], 1);
    assert_eq!(list["records"][0]["name"], "two");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_deleted_workspace_and_bytes_newer_than_a_backup_wait_from_first_sight() {
    let (dir, office) = opened().await;
    let workspace = office.business.workspace;
    let token = upload(&office, "details").await;
    office.save(&office.business.owner, addition(&token)).await;
    let pool = office.db.pool().unwrap();
    sqlx::query!("DELETE FROM workspaces WHERE id = $1", workspace)
        .execute(pool)
        .await
        .unwrap();
    let folder = dir.path().join(workspace.to_string());
    let path = folder.join(token.as_str().unwrap());
    let extra = folder.join(Uuid::new_v4().to_string());
    fs::write(&extra, "added since").unwrap();
    fs::File::open(&extra)
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH)
        .unwrap();
    let store = Store::new(Some(dir.path().to_owned()));
    store.expire(&office.db).await.unwrap();
    for hours in [359, 361] {
        sqlx::query!(
            "UPDATE unknown_files SET first_seen=now()-make_interval(hours=>$2)
            WHERE workspace_id=$1",
            workspace,
            hours
        )
        .execute(pool)
        .await
        .unwrap();
        store.expire(&office.db).await.unwrap();
        assert_eq!(path.exists(), hours == 359);
        assert_eq!(extra.exists(), hours == 359);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn immediate_removal_is_still_after_commit_and_waits_for_the_right_mount() {
    let (dir, office) = opened().await;
    let token = upload(&office, "details").await;
    let saved = office.save(&office.business.owner, addition(&token)).await;
    let workspace = office.business.workspace;
    let id = Uuid::parse_str(token.as_str().unwrap()).unwrap();
    let path = dir.path().join(workspace.to_string()).join(id.to_string());
    let store = Store::new(Some(dir.path().to_owned()));
    let record = saved["records"][0]["id"].as_str().unwrap();
    let mut turn = Write::begin(&office.db).await.unwrap();
    crate::uploads::release_contents(turn.db(), workspace, &[id], true)
        .await
        .unwrap();
    turn.finish().await.unwrap();
    assert!(!unused(&office, &token).await);
    trash(&office, "file", record).await;
    let mut turn = Write::begin(&office.db).await.unwrap();
    sqlx::query!(
        "DELETE FROM files WHERE workspace_id=$1 AND id=$2",
        workspace,
        Uuid::parse_str(record).unwrap()
    )
    .execute(turn.db())
    .await
    .unwrap();
    crate::uploads::release_contents(turn.db(), workspace, &[id], true)
        .await
        .unwrap();
    store.remove_pending(&office.db).await.unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"details");
    turn.finish().await.unwrap();
    let mark = dir.path().join(".snowblocks");
    let right = fs::read(&mark).unwrap();
    fs::write(&mark, "broken").unwrap();
    store.remove_pending(&office.db).await.unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"details");
    fs::write(&mark, right).unwrap();
    let mut full = store.clone();
    full.free = Some(0);
    full.expire(&office.db).await.unwrap();
    assert!(!path.exists());
}

async fn removed(dir: &tempfile::TempDir, office: &Office, id: &Value) {
    let path = dir
        .path()
        .join(office.business.workspace.to_string())
        .join(id.as_str().unwrap());
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while path.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("erased content is still on disk");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_name_of_an_upload_not_yet_sent_goes_with_its_subject() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let name = format!("Jo Z{}", Uuid::new_v4().simple());
    let contact = office.add(owner, json!({"first_name":name})).await;
    sqlx::query!(
        "WITH client AS (INSERT INTO agent_clients(address,name,redirects) VALUES ('here','Test','{}') RETURNING id),
        agent AS (INSERT INTO agents(account_id,client_id,code_hash,family_hash,renewal_hash)
            SELECT $2,id,uuid_send(id),uuid_send(id),uuid_send(id) FROM client RETURNING id),
        pass AS (INSERT INTO file_passes(workspace_id,membership_id,account_id,agent_id,direction,name,digest,target_count,expires_at)
            SELECT $1,$3,$2,id,'upload',$4,uuid_send(id)||uuid_send(id),1,now()+interval '1 minute' FROM agent RETURNING digest)
        INSERT INTO file_pass_about(workspace_id,digest,contact_id) SELECT $1,digest,$5 FROM pass",
        office.business.workspace,owner.account,owner.membership,name,contact.parse::<Uuid>().unwrap()
    ).execute(office.db.pool().unwrap()).await.unwrap();
    trash(&office, "contact", &contact).await;
    erase(&office, &contact).await;
    let found = crate::database_tests::trash::places_with(&office, &name).await;
    assert!(found.is_empty(), "{found:?}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_failed_erase_and_an_absent_disk_leave_the_right_bytes() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let saved = office.save(owner, addition(&token)).await;
    let id = saved["records"][0]["id"].as_str().unwrap();
    let path = dir
        .path()
        .join(&owner.context.workspace_id)
        .join(token.as_str().unwrap());
    let back = office
        .ok(
            owner,
            "records/undo",
            json!({"operation_id":Uuid::new_v4(),"id":saved["mark"]}),
        )
        .await;
    assert!(path.exists());
    assert!(!unused(&office, &token).await);
    office
        .ok(
            owner,
            "records/undo",
            json!({"operation_id":Uuid::new_v4(),"id":back["undo"]}),
        )
        .await;
    assert!(office.read(owner, id).await["trashed_at"].is_null());
    trash(&office, "file", id).await;
    let invalid = json!({"operation_id":Uuid::new_v4(),"ids":[id,Uuid::new_v4()]});
    assert_eq!(
        office.post(owner, "records/erase", invalid).await.0,
        StatusCode::CONFLICT
    );
    assert!(!unused(&office, &token).await);
    let mark = dir.path().join(".snowblocks");
    let right = fs::read(&mark).unwrap();
    fs::remove_file(&mark).unwrap();
    erase(&office, id).await;
    assert!(office.read(owner, id).await.is_null());
    assert_eq!(fs::read(&path).unwrap(), b"details");
    fs::write(&mark, right).unwrap();
    Store::new(Some(dir.path().to_owned()))
        .expire(&office.db)
        .await
        .unwrap();
    assert!(!path.exists());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undoing_an_addition_keeps_the_grace_period_after_the_last_reference() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let first = upload(&office, "details").await;
    let second = upload(&office, "with a person").await;
    let contact = Uuid::new_v4();
    let made=office.save(owner,json!([
        {"kind":"contact","id":contact,"add":{"first_name":"Ada"}},
        {"kind":"file","upload":first,"add":{"name":"Letter"}},
        {"kind":"file","upload":second,"add":{"name":"Report","about":[{"kind":"contact","id":contact}]}}
    ])).await;
    office
        .ok(
            owner,
            "records/undo",
            json!({"operation_id":Uuid::new_v4(),"id":made["mark"]}),
        )
        .await;
    let pool = office.db.pool().unwrap();
    let workspace = office.business.workspace;
    sqlx::query!(
        "UPDATE contacts SET trashed_at=now()-interval '31 days' WHERE workspace_id=$1",
        workspace
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        "UPDATE files SET trashed_at=now()-interval '31 days' WHERE workspace_id=$1",
        workspace
    )
    .execute(pool)
    .await
    .unwrap();
    office.db.live.stop();
    let store = Store::new(Some(dir.path().to_owned()));
    crate::records::tidy(office.db.clone(), crate::native_blocks::crm::KINDS).await;
    for upload in [&first, &second] {
        assert!(unused(&office, upload).await);
        assert!(
            dir.path()
                .join(workspace.to_string())
                .join(upload.as_str().unwrap())
                .exists()
        );
    }
    sqlx::query!(
        "UPDATE file_contents SET unused_since=now()-interval '361 hours' WHERE workspace_id=$1",
        workspace
    )
    .execute(pool)
    .await
    .unwrap();
    store.expire(&office.db).await.unwrap();
    removed(&dir, &office, &first).await;
    removed(&dir, &office, &second).await;
}
