//! Photos of people and pictures of workspaces: who sets them, who loads them, and who hears of a
//! new one.
use image::{ImageFormat, Rgb, RgbImage};
use serde_json::json;
use uuid::Uuid;

use super::{Business, Guest, Person, connect};
use crate::pictures::{Picture, load, read, set_photo, set_workspace_picture};
use crate::platform::{AccountContext, Database, Failure, WorkspaceContext, secret};
use crate::workspaces::remove;

/// An image in one colour, as the server would save it.
fn picture(shade: u8) -> Picture {
    let mut file = std::io::Cursor::new(Vec::new());
    RgbImage::from_pixel(9, 9, Rgb([shade, 0, 0]))
        .write_to(&mut file, ImageFormat::Png)
        .unwrap();
    read(file.get_ref()).unwrap()
}

fn actor(db: &Database, account: Uuid) -> AccountContext {
    AccountContext {
        instance_id: db.id().unwrap().to_owned(),
        account_id: account.to_string(),
    }
}

async fn photo_of(db: &Database, account: Uuid) -> Option<String> {
    sqlx::query_scalar!(
        r#"SELECT id::text AS "id!" FROM pictures WHERE account_id = $1"#,
        account,
    )
    .fetch_optional(db.pool().unwrap())
    .await
    .unwrap()
}

async fn picture_of(db: &Database, workspace: Uuid) -> Option<String> {
    sqlx::query_scalar!(
        r#"SELECT id::text AS "id!" FROM pictures WHERE workspace_id = $1"#,
        workspace,
    )
    .fetch_optional(db.pool().unwrap())
    .await
    .unwrap()
}

/// What tells this member to look at the people of the workspace again.
async fn mark(db: &Database, who: &Person) -> String {
    sqlx::query_scalar!(
        r#"SELECT people_mark(m.workspace_id, m.id, m.role) AS "mark!"
        FROM memberships m WHERE m.id = $1"#,
        who.membership,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_photo_replaces_the_one_that_the_person_saw() {
    let db = connect().await;
    let guest = Guest::arrive(&db).await;
    let (who, token) = (actor(&db, guest.account), &*guest.token);
    let (first, second) = (picture(80), picture(160));
    let set = async |from: Option<&str>, picture: Option<&Picture>| {
        set_photo(&db, &who, from, picture, token).await
    };
    assert_eq!(set(None, Some(&first)).await, Ok(()));
    let one = photo_of(&db, guest.account).await;
    // Again after a lost reply. Nothing new is saved, so nobody loads it again.
    assert_eq!(set(None, Some(&first)).await, Ok(()));
    assert_eq!(photo_of(&db, guest.account).await, one);

    assert_eq!(set(one.as_deref(), Some(&second)).await, Ok(()));
    let two = photo_of(&db, guest.account).await;
    assert_ne!(two, one);
    // Late requests, from pages that never saw the second.
    for from in [None, one.as_deref(), Some("no ID")] {
        assert_eq!(set(from, Some(&first)).await, Err(Failure::PictureChanged));
        assert_eq!(set(from, None).await, Err(Failure::PictureChanged));
    }
    assert_eq!(photo_of(&db, guest.account).await, two);

    for _ in 0..2 {
        assert_eq!(set(two.as_deref(), None).await, Ok(()));
        assert_eq!(photo_of(&db, guest.account).await, None);
    }
    let ended = secret().unwrap();
    let refused = set_photo(&db, &who, None, Some(&first), &ended).await;
    assert_eq!(refused, Err(Failure::Unauthorized));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_owner_and_admins_set_the_picture_of_a_workspace() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let new = picture(80);
    let set = async |who: &Person, from: Option<&str>, picture: Option<&Picture>| {
        set_workspace_picture(&db, &who.context, from, picture, &who.token).await
    };
    for role in ["editor", "viewer"] {
        become_a(&db, admin, role).await;
        for change in [Some(&new), None] {
            assert_eq!(set(admin, None, change).await, Err(Failure::Forbidden));
        }
    }
    become_a(&db, admin, "admin").await;
    assert_eq!(set(admin, None, Some(&new)).await, Ok(()));
    let saved = picture_of(&db, business.workspace).await;
    assert!(saved.is_some());
    assert_eq!(set(owner, None, None).await, Err(Failure::PictureChanged));
    assert_eq!(set(owner, saved.as_deref(), None).await, Ok(()));
    assert_eq!(picture_of(&db, business.workspace).await, None);
}

async fn become_a(db: &Database, who: &Person, role: &str) {
    sqlx::query!(
        "UPDATE memberships SET role = $2 WHERE id = $1",
        who.membership,
        role,
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

/// An ID is no key. Whoever has one still needs to be someone who may see the picture now.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_picture_opens_only_for_those_who_see_whom_it_is_of() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let outsider = Guest::arrive(&db).await;
    let elsewhere = Business::start(&db).await;
    let new = picture(80);
    let who = actor(&db, owner.account);
    set_photo(&db, &who, None, Some(&new), &owner.token)
        .await
        .unwrap();
    set_workspace_picture(&db, &owner.context, None, Some(&new), &owner.token)
        .await
        .unwrap();
    let photo = photo_of(&db, owner.account).await.unwrap();
    let shared = picture_of(&db, business.workspace).await.unwrap();
    let opens = async |id: &str, (account, token): (Uuid, &str)| {
        let loaded = load(&db, &actor(&db, account), id, token).await?;
        assert_eq!(loaded, (new.kind.to_owned(), new.bytes.clone()));
        Ok::<_, Failure>(())
    };
    let hidden = Err(Failure::PictureUnavailable);
    let member = (admin.account, &*admin.token);
    for id in [&photo, &shared] {
        assert_eq!(opens(id, (owner.account, &owner.token)).await, Ok(()));
        assert_eq!(opens(id, member).await, Ok(()));
        // Also for whoever runs another workspace of the same instance.
        let other = &elsewhere.owner;
        for stranger in [
            (outsider.account, &outsider.token),
            (other.account, &other.token),
        ] {
            assert_eq!(opens(id, (stranger.0, stranger.1)).await, hidden);
        }
        let ended = secret().unwrap();
        let refused = opens(id, (owner.account, &ended)).await;
        assert_eq!(refused, Err(Failure::Unauthorized));
    }
    let unknown = Uuid::from_u128(7).to_string();
    for id in [&*unknown, "no ID"] {
        assert_eq!(opens(id, member).await, hidden);
    }

    // An Editor and a Viewer see the workspace, and not who is in it.
    for role in ["editor", "viewer"] {
        become_a(&db, admin, role).await;
        assert_eq!(opens(&shared, member).await, Ok(()));
        assert_eq!(opens(&photo, member).await, hidden);
    }
    let gone = owner.asks(json!({ "membership_id": admin.membership.to_string() }));
    remove(&db, gone, &owner.token, &business.workspace.to_string())
        .await
        .unwrap();
    super::sign_in(&db, admin.account, &admin.token).await;
    for id in [&photo, &shared] {
        assert_eq!(opens(id, member).await, hidden);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_picture_tells_those_who_see_it_to_look_again() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let (first, second) = (picture(80), picture(160));
    let marks = async || (mark(&db, owner).await, mark(&db, admin).await);
    let changes = async |set: Result<(), Failure>, before: &mut (String, String)| {
        set.unwrap();
        let after = marks().await;
        let heard = (before.0 != after.0, before.1 != after.1);
        *before = after;
        heard
    };
    let mut before = marks().await;

    let who = actor(&db, owner.account);
    let set = set_photo(&db, &who, None, Some(&first), &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, true));
    let photo = photo_of(&db, owner.account).await;
    let set = set_photo(&db, &who, photo.as_deref(), Some(&second), &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, true));
    let photo = photo_of(&db, owner.account).await;
    let set = set_photo(&db, &who, photo.as_deref(), None, &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, true));

    // An Editor does not see the team, so only the workspace tells them anything.
    become_a(&db, admin, "editor").await;
    before = marks().await;
    let set = set_photo(&db, &who, None, Some(&first), &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, false));
    let context: &WorkspaceContext = &owner.context;
    let set = set_workspace_picture(&db, context, None, Some(&first), &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, true));
    let saved = picture_of(&db, business.workspace).await;
    let set = set_workspace_picture(&db, context, saved.as_deref(), None, &owner.token).await;
    assert_eq!(changes(set, &mut before).await, (true, true));
}
