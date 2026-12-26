//! What people are called: one name counts when it changes twice, and everyone who sees the
//! person hears of it.
use serde_json::json;
use uuid::Uuid;

use super::{Business, Guest, Person, connect, sign_in};
use crate::accounts::change_name;
use crate::platform::{Database, Failure, secret};
use crate::workspaces::{accept, invite, remove};

async fn rename(
    db: &Database,
    (account, token): (Uuid, &str),
    from: &str,
    name: &str,
) -> Result<(), Failure> {
    let request = json!({
        "actor": { "instance_id": db.id(), "account_id": account.to_string() },
        "from": from, "name": name,
    });
    let request = serde_json::from_value(request).unwrap();
    change_name(db, &request, token).await
}

async fn called(db: &Database, account: Uuid) -> String {
    sqlx::query_scalar!("SELECT name FROM accounts WHERE id = $1", account)
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap()
}

/// What tells this member to look at the people of the workspace again.
pub(super) async fn mark(db: &Database, who: &Person) -> String {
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
async fn a_name_replaces_the_one_that_the_person_saw() {
    let db = connect().await;
    let guest = Guest::arrive(&db).await;
    let who = (guest.account, &*guest.token);
    // Again after a lost reply.
    for _ in 0..2 {
        let changed = rename(&db, who, &guest.username, " Nora Berg ").await;
        assert_eq!(changed, Ok(()));
    }
    assert_eq!(called(&db, guest.account).await, "Someone else");
    assert_eq!(rename(&db, who, "Nora Berg", "Nora").await, Ok(()));
    // The first one once more, from a page that never heard the answer.
    let late = rename(&db, who, &guest.username, "Nora Berg").await;
    assert_eq!(late, Err(Failure::NameChanged));
    assert_eq!(
        rename(&db, who, "Nora", "\u{202e}aroN").await,
        Err(Failure::InvalidName)
    );
    assert_eq!(called(&db, guest.account).await, "Nora");

    // Two can have the same name, because the username tells them apart.
    let other = Guest::arrive(&db).await;
    let same = rename(&db, (other.account, &other.token), &other.username, "Nora").await;
    assert_eq!(same, Ok(()));
}

/// Whoever is not signed in any more hears that, and not what is wrong with the name.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_ended_session_changes_no_name() {
    let db = connect().await;
    let guest = Guest::arrive(&db).await;
    let ended = secret().unwrap();
    for name in ["Nora", ""] {
        let refused = rename(&db, (guest.account, &ended), &guest.username, name).await;
        assert_eq!(refused, Err(Failure::Unauthorized));
    }
    assert_eq!(called(&db, guest.account).await, guest.username);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_name_tells_those_who_see_it_to_look_again() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let guest = Guest::arrive(&db).await;
    let at = &*owner.context.workspace_id;
    let link = secret().unwrap();
    let made = owner.asks(json!({ "operation_id": link, "secret": link, "role": "viewer" }));
    invite(&db, made, &owner.token, at).await.unwrap();
    let actor = json!({ "instance_id": db.id(), "account_id": guest.account.to_string() });
    let joining = serde_json::from_value(json!({ "actor": actor, "secret": link })).unwrap();
    let joined = accept(&db, &joining, &guest.token).await.unwrap();
    let viewer = Person {
        account: guest.account,
        membership: joined.workspace.membership_id.parse().unwrap(),
        token: guest.token.clone(),
        context: super::context(
            db.id().unwrap(),
            guest.account,
            business.workspace,
            joined.workspace.membership_id.parse().unwrap(),
        ),
    };
    let everyone = async || {
        let marks = tokio::join!(mark(&db, owner), mark(&db, admin), mark(&db, &viewer));
        [marks.0, marks.1, marks.2]
    };
    let heard = |before: &[String; 3], after: &[String; 3]| {
        [0, 1, 2].map(|reader| before[reader] != after[reader])
    };

    // The managers and the person on their other devices.
    let before = everyone().await;
    let who = (guest.account, &*guest.token);
    rename(&db, who, &guest.username, "Felix").await.unwrap();
    let after = everyone().await;
    assert_eq!(heard(&before, &after), [true, true, true]);

    // A Viewer does not see the team, so they are not told of it either.
    let before = after;
    let name = called(&db, admin.account).await;
    let who = (admin.account, &*admin.token);
    rename(&db, who, &name, "Nora").await.unwrap();
    let after = everyone().await;
    assert_eq!(heard(&before, &after), [true, true, false]);

    // The invitations still name whoever left.
    let gone = owner.asks(json!({ "membership_id": viewer.membership.to_string() }));
    remove(&db, gone, &owner.token, at).await.unwrap();
    let before = mark(&db, owner).await;
    sign_in(&db, guest.account, &guest.token).await;
    let who = (guest.account, &*guest.token);
    rename(&db, who, "Felix", "Felix Moreau").await.unwrap();
    assert_ne!(mark(&db, owner).await, before);

    // And whoever made one before they left.
    let link = secret().unwrap();
    let made = admin.asks(json!({ "operation_id": link, "secret": link, "role": "viewer" }));
    invite(&db, made, &admin.token, at).await.unwrap();
    let gone = owner.asks(json!({ "membership_id": admin.membership.to_string() }));
    remove(&db, gone, &owner.token, at).await.unwrap();
    let before = mark(&db, owner).await;
    sign_in(&db, admin.account, &admin.token).await;
    let who = (admin.account, &*admin.token);
    rename(&db, who, "Nora", "Nora Berg").await.unwrap();
    assert_ne!(mark(&db, owner).await, before);
}
