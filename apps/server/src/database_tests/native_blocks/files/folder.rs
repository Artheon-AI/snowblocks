use std::fs;

use anyhow::bail;
use std::os::unix::fs::{PermissionsExt, symlink};
use uuid::Uuid;

use super::*;
use crate::uploads::{Store, choose};

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn losing_the_disk_does_not_turn_the_mount_point_into_a_store() {
    let (dir, office) = opened().await;
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let saved = office.save(owner, addition(&token)).await;
    let away = tempfile::tempdir().unwrap();
    let disk = away.path().join("disk");
    fs::rename(dir.path(), &disk).unwrap();
    let missing = readiness(&office).await;
    assert_eq!(missing["files"], "missing");
    assert_eq!(
        transfer(&office, owner, "upload", Body::from("new"), None)
            .await
            .status(),
        StatusCode::SERVICE_UNAVAILABLE
    );
    office.add(owner, json!({"first_name":"Bea"})).await;
    assert!(!dir.path().exists());
    fs::create_dir(dir.path()).unwrap();
    let reply = transfer(&office, owner, "upload", Body::from("new"), None).await;
    assert_eq!(reply.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(dir.path().read_dir().unwrap().count(), 0);
    office.add(owner, json!({"first_name":"Ada"})).await;
    fs::rename(disk, dir.path()).unwrap();
    let got = download(&office, owner, &saved["records"][0]["id"]).await;
    assert_eq!(to_bytes(got.into_body(), 100).await.unwrap(), "details");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_upload_in_an_old_copy_might_have_been_used_a_second_later() {
    let (dir, office) = opened().await;
    let token = upload(&office, "details").await;
    let workspace = office.business.workspace;
    let store = crate::uploads::Store::new(Some(dir.path().to_owned()));
    sqlx::query!(
        "UPDATE file_contents SET sent_at = now() - interval '25 hours' WHERE workspace_id = $1",
        workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    store.expire(&office.db).await.unwrap();
    let path = dir
        .path()
        .join(workspace.to_string())
        .join(token.as_str().unwrap());
    assert_eq!(fs::read(&path).unwrap(), b"details");
    // A manual backup can be older than the copies kept by an update. Once the upload
    // is fifteen days old, even the first cleanup after a restore can remove it.
    sqlx::query!(
        "UPDATE file_contents SET sent_at = now() - interval '361 hours' WHERE workspace_id = $1",
        workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    store.expire(&office.db).await.unwrap();
    assert!(!path.exists());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_folder_that_nobody_can_read_keeps_no_other_workspace_from_its_removals() {
    let (dir, office) = opened().await;
    let token = upload(&office, "details").await;
    let store = Store::new(Some(dir.path().to_owned()));
    store.running_for_a_day();
    let closed = dir.path().join(Uuid::new_v4().to_string());
    fs::create_dir(&closed).unwrap();
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o000)).unwrap();
    sqlx::query!(
        "UPDATE file_contents SET sent_at = now() - interval '25 hours' WHERE workspace_id = $1",
        office.business.workspace
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
    store.expire(&office.db).await.unwrap();
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o700)).unwrap();
    let path = dir.path().join(office.business.workspace.to_string());
    assert!(!path.join(token.as_str().unwrap()).exists());
}

async fn readiness(office: &Office) -> Value {
    let request = Request::get("/api/readiness")
        .header(header::HOST, "127.0.0.1:4010")
        .body(Body::empty())
        .unwrap();
    let reply = office.router.clone().call(request).await.unwrap();
    assert_eq!(reply.status(), StatusCode::OK);
    let bytes = to_bytes(reply.into_body(), 8192).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_first_servers_agree_and_never_adopt_an_empty_mount_after_that() {
    let dir = tempfile::tempdir().unwrap();
    let office = Office::alone().await;
    let pool = office.db.pool().unwrap();
    let store = Store::new(Some(dir.path().to_owned()));
    fs::create_dir(dir.path().join("lost+found")).unwrap();
    fs::write(dir.path().join(".DS_Store"), "system").unwrap();
    let (a, b) = tokio::join!(store.start(pool), store.start(pool));
    a.unwrap();
    b.unwrap();
    let mark = dir.path().join(".snowblocks");
    assert_eq!(
        fs::read_to_string(&mark).unwrap(),
        format!("1\n{}\n", office.db.id().unwrap())
    );
    fs::remove_file(&mark).unwrap();
    store.start(pool).await.unwrap();
    assert!(!mark.exists());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nothing_goes_and_the_public_answer_is_small_for_each_wrong_folder() {
    let (dir, office) = opened().await;
    let root = dir.path();
    let owner = &office.business.owner;
    let token = upload(&office, "details").await;
    let saved = office.save(owner, addition(&token)).await;
    let store = Store::new(Some(root.to_owned()));
    let mark = root.join(".snowblocks");
    let right = fs::read(&mark).unwrap();
    let temp = root.join(".upload-0123456789abcdef0123456789abcdef");
    fs::write(&temp, "unfinished").unwrap();
    let id = Uuid::new_v4();
    let workspace = office.business.workspace;
    let pending = root.join(workspace.to_string()).join(id.to_string());
    fs::write(&pending, "pending").unwrap();
    sqlx::query!("INSERT INTO removed_files VALUES ($1,$2)", workspace, id)
        .execute(office.db.pool().unwrap())
        .await
        .unwrap();
    for why in ["foreign", "invalid", "unmarked", "read_only"] {
        match why {
            "foreign" => fs::write(&mark, format!("1\n{}\n", Uuid::new_v4())).unwrap(),
            "invalid" => fs::write(&mark, "1\n").unwrap(),
            "unmarked" => fs::remove_file(&mark).unwrap(),
            _ => {
                fs::write(&mark, &right).unwrap();
                fs::set_permissions(root, fs::Permissions::from_mode(0o500)).unwrap();
            }
        }
        let status = readiness(&office).await;
        assert_eq!(
            status,
            json!({"status":"setup_required","instance_id":office.db.id(),"files":why})
        );
        assert!(store.expire(&office.db).await.is_err());
        let reply = transfer(&office, owner, "upload", Body::from("new"), None).await;
        assert_eq!(reply.status(), StatusCode::SERVICE_UNAVAILABLE);
        let got = download(&office, owner, &saved["records"][0]["id"]).await;
        assert_eq!(to_bytes(got.into_body(), 100).await.unwrap(), "details");
        assert_eq!(fs::read(&pending).unwrap(), b"pending");
        assert!(temp.exists());
        office.add(owner, json!({"first_name":why})).await;
    }
    fs::set_permissions(root, fs::Permissions::from_mode(0o700)).unwrap();
    store.expire(&office.db).await.unwrap();
    assert!(!pending.exists());
    assert!(!temp.exists());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_round_never_follows_links_or_takes_somebody_elses_names() {
    let (dir, office) = opened().await;
    let root = dir.path();
    let workspace = office.business.workspace;
    let folder = root.join(workspace.to_string());
    let outside = tempfile::tempdir().unwrap();
    let id = Uuid::new_v4();
    let other = Uuid::new_v4();
    let target = outside.path().join(id.to_string());
    fs::write(&target, "kept").unwrap();
    symlink(outside.path(), root.join(other.to_string())).unwrap();
    fs::create_dir(&folder).unwrap();
    symlink(&target, folder.join(id.to_string())).unwrap();
    let upper = folder.join(id.simple().to_string());
    fs::write(&upper, "kept").unwrap();
    let wrong = root.join(".upload-receipt");
    fs::write(&wrong, "kept").unwrap();
    let pool = office.db.pool().unwrap();
    let store = Store::new(Some(root.to_owned()));
    store.expire(&office.db).await.unwrap();
    assert_eq!(
        sqlx::query_scalar!("SELECT count(*) FROM unknown_files")
            .fetch_one(pool)
            .await
            .unwrap(),
        Some(0)
    );
    for space in [workspace, other] {
        sqlx::query!("INSERT INTO removed_files VALUES ($1,$2)", space, id)
            .execute(pool)
            .await
            .unwrap();
    }
    store.expire(&office.db).await.unwrap();
    assert!(folder.join(id.to_string()).is_symlink());
    assert!(root.join(other.to_string()).is_symlink());
    for path in [target, upper, wrong] {
        assert_eq!(fs::read(path).unwrap(), b"kept");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn go_on_without_files_checks_again_after_the_warning_and_never_deletes() {
    let (dir, office) = opened().await;
    let token = upload(&office, "old").await;
    office
        .save(
            &office.business.owner,
            serde_json::json!([{"kind":"file","upload":token,"add":{"name":"details"}}]),
        )
        .await;
    let root = dir.path();
    let db = &office.db;
    let mark = root.join(".snowblocks");
    let original = fs::read(&mark).unwrap();
    let file = root
        .join(office.business.workspace.to_string())
        .join(token.as_str().unwrap());
    fs::rename(&file, file.with_extension("kept")).unwrap();
    let foreign = format!("1\n{}\n", Uuid::new_v4());
    fs::write(&mark, &foreign).unwrap();
    let refused = choose(db, root, |said| {
        assert!(said.contains("takes it away"));
        assert!(said.contains("Missing here: 1"));
        assert!(!said.contains(token.as_str().unwrap()));
        bail!("stop")
    })
    .await;
    assert!(refused.is_err());
    assert_eq!(fs::read_to_string(&mark).unwrap(), foreign);
    let replaced = choose(db, root, |_| {
        fs::write(&mark, &original)?;
        Ok(())
    })
    .await;
    assert!(replaced.is_err());
    fs::write(&mark, &foreign).unwrap();
    choose(db, root, |_| Ok(())).await.unwrap();
    assert_eq!(fs::read(&mark).unwrap(), original);
    assert_eq!(fs::read(file.with_extension("kept")).unwrap(), b"old");
    choose(db, root, |_| bail!("already ours")).await.unwrap();
    upload(&office, "new").await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_existing_unmarked_folder_needs_a_deliberate_choice() {
    let dir = tempfile::tempdir().unwrap();
    let office = Office::alone().await;
    let root = dir.path();
    let store = Store::new(Some(root.to_owned()));
    let file = root.join("private name");
    fs::write(&file, "keep").unwrap();
    assert!(store.start(office.db.pool().unwrap()).await.is_err());
    assert_eq!(root.read_dir().unwrap().count(), 1);
    choose(&office.db, root, |said| {
        assert!(said.contains("Entries here: 1"));
        assert!(!said.contains("private name"));
        Ok(())
    })
    .await
    .unwrap();
    assert_eq!(fs::read(file).unwrap(), b"keep");
    assert_eq!(store.problem(office.db.id().unwrap()).await, None);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn even_a_queued_name_must_not_still_be_in_use() {
    let (dir, office) = opened().await;
    let token = upload(&office, "details").await;
    office.save(&office.business.owner, addition(&token)).await;
    let workspace = office.business.workspace;
    let id = Uuid::parse_str(token.as_str().unwrap()).unwrap();
    let path = dir.path().join(workspace.to_string()).join(id.to_string());
    let pool = office.db.pool().unwrap();
    sqlx::query!(
        "INSERT INTO unknown_files VALUES ($1,$2,now()-interval '16 days')",
        workspace,
        id
    )
    .execute(pool)
    .await
    .unwrap();
    let store = Store::new(Some(dir.path().to_owned()));
    store.expire(&office.db).await.unwrap();
    assert_eq!(
        sqlx::query_scalar!("SELECT count(*) FROM unknown_files")
            .fetch_one(pool)
            .await
            .unwrap(),
        Some(0)
    );
    assert_eq!(fs::read(&path).unwrap(), b"details");
    sqlx::query!("INSERT INTO removed_files VALUES ($1,$2)", workspace, id)
        .execute(pool)
        .await
        .unwrap();
    store.remove_pending(&office.db).await.unwrap();
    assert_eq!(fs::read(path).unwrap(), b"details");
}
