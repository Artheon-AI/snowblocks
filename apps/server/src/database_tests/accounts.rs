//! What protects an account when several things happen to it at once.
use uuid::Uuid;

use super::connect;
use crate::accounts::{begin, create_account};
use crate::platform::{Failure, Write, secret};

/// Whoever joins gets an account, a session and a membership together, or none of them.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_account_and_its_session_are_made_together() {
    let db = connect().await;
    let name = secret().unwrap();
    let email = format!("{name}@example.test");
    let mut write = Write::begin(&db).await.unwrap();
    let account = create_account(write.db(), &name, &email, "hash")
        .await
        .unwrap();
    begin(write.db(), account, "hash", None, "Test")
        .await
        .unwrap();
    // Not with a password that is not the one in place.
    let wrong = begin(write.db(), account, "other", None, "Test").await;
    assert_eq!(wrong, Err(Failure::AccessChanged));
    let count = async |account: Uuid| {
        sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM sessions s JOIN accounts a ON a.id = s.account_id
            WHERE a.id = $1"#,
            account
        )
        .fetch_one(db.pool().unwrap())
        .await
        .unwrap()
    };
    assert_eq!(count(account).await, 0);
    write.commit().await.unwrap();
    assert_eq!(count(account).await, 1);

    // Both names are unique whatever the letter case, and a taken one is no failed write.
    let (upper, other) = (name.to_uppercase(), secret().unwrap());
    let mut write = Write::begin(&db).await.unwrap();
    for (username, email, refused) in [
        (&upper, "free@example.test", Failure::UsernameTaken),
        (&other, &*email.to_uppercase(), Failure::EmailTaken),
    ] {
        let made = create_account(write.db(), username, email, "hash").await;
        assert_eq!(made, Err(refused));
    }
    let email = format!("{other}@example.test");
    create_account(write.db(), &other, &email, "hash")
        .await
        .unwrap();
    write.commit().await.unwrap();
}
