//! Who sees whom in a workspace, and what only its Owner and Admins see of them.
use serde_json::{Value, json};

use super::actions::joins;
use super::names::mark;
use super::{Business, Person, connect};
use crate::platform::{Database, Failure};
use crate::workspaces::members;

/// What this member is told of everyone in the workspace.
async fn sees(db: &Database, who: &Person) -> Result<Vec<Value>, Failure> {
    let context = serde_json::from_value(serde_json::to_value(&who.context).unwrap());
    let list = members(db, context.unwrap(), &who.token).await?;
    let Value::Array(list) = serde_json::to_value(list).unwrap() else {
        panic!("The members are no list");
    };
    Ok(list)
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_member_sees_the_others_and_only_managers_see_a_new_password() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let elsewhere = Business::start(&db).await;
    let editor = joins(&db, &business, "editor").await;
    let viewer = joins(&db, &business, "viewer").await;
    sqlx::query!(
        "INSERT INTO account_events (account_id, what, by) VALUES ($1, 'password_reset', $2)",
        editor.account,
        business.owner.account,
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();

    let all = sees(&db, &business.owner).await.unwrap();
    assert_eq!(all.len(), 4);
    assert_eq!(all[0]["role"], "owner");
    assert_eq!(
        all[2]["password_reset"]["by"]["username"],
        all[0]["username"]
    );
    // The same people by name, address and role. What may be done with them stays with those who do it.
    for reader in [&editor, &viewer] {
        let expected: Vec<Value> = all
            .iter()
            .map(|member| {
                let mut member = member.clone();
                member["current"] =
                    (member["membership_id"] == reader.context.membership_id).into();
                member["assignable_roles"] = json!([]);
                member["password_reset"] = Value::Null;
                member
            })
            .collect();
        assert_eq!(sees(&db, reader).await.unwrap(), expected);
    }
    for member in &all {
        let address = format!("{}@example.test", member["username"].as_str().unwrap());
        assert_eq!(member["email"], address);
    }
    let accounts: Vec<_> = all
        .iter()
        .map(|member| member["account_id"].clone())
        .collect();
    let expected = [&business.owner, &business.admin, &editor, &viewer];
    assert_eq!(
        accounts,
        expected.map(|who| Value::from(who.account.to_string()))
    );

    // They hear of a new address, like of a new name.
    let before = mark(&db, &viewer).await;
    sqlx::query!(
        "UPDATE accounts SET email = 'new-' || email WHERE id = $1",
        editor.account,
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    assert_ne!(mark(&db, &viewer).await, before);

    // Nobody else, with whichever IDs.
    let stranger = Person {
        context: super::context(
            db.id().unwrap(),
            elsewhere.owner.account,
            business.workspace,
            business.owner.membership,
        ),
        ..elsewhere.owner
    };
    assert_eq!(sees(&db, &stranger).await, Err(Failure::Forbidden));
}
