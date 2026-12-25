//! An instance has several administrators with the same powers, and always keeps one.
//!
//! Who administers belongs to the whole instance, so each of these has a database of its own.
//! After a change to `accounts/administrators.rs`, `AccountTurn::take_with` or
//! `migrations/010_administrators.sql`, take each protection away once and watch its test fail.
use std::time::Duration;

use serde_json::json;
use sqlx::PgPool;
use tokio::time::sleep;
use uuid::Uuid;

use super::accounts::{NEW, OLD, Person, draw, read, until_waiting, use_link};
use super::startup::empty;
use crate::accounts::{AccountTurn, cancel_link, make_link, set_administrator};
use crate::platform::{Database, Failure, MIGRATOR, Write, operator};

/// A database of its own with these people, who all are administrators.
async fn administered<const COUNT: usize>() -> (Database, [Person; COUNT]) {
    let (place, _) = empty(&MIGRATOR).await;
    let db = operator(&place).await.unwrap();
    let mut people = Vec::new();
    for _ in 0..COUNT {
        let person = Person::start(&db).await;
        appoint(&db, &person).await;
        people.push(person);
    }
    let people = people.try_into().ok().unwrap();
    (db, people)
}

/// Whoever claims an instance is the first one. These come after no one.
async fn appoint(db: &Database, person: &Person) {
    sqlx::query!(
        "UPDATE accounts SET instance_admin = true WHERE id = $1",
        person.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

async fn administers(pool: &PgPool, person: &Person) -> bool {
    sqlx::query_scalar!(
        "SELECT instance_admin FROM accounts WHERE id = $1",
        person.account
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Whatever the server or someone at the database gets wrong, one is left.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_database_keeps_the_last_administrator() {
    let (db, [one, two]) = administered().await;
    let pool = db.pool().unwrap();
    let dismiss = |person: &Person| {
        sqlx::query!(
            "UPDATE accounts SET instance_admin = false WHERE id = $1",
            person.account
        )
    };
    // Neither sees what the other one has not committed yet.
    let (mut first, mut second) = (
        Write::begin(&db).await.unwrap(),
        Write::begin(&db).await.unwrap(),
    );
    dismiss(&one).execute(first.db()).await.unwrap();
    let (late, ()) = tokio::join!(dismiss(&two).execute(second.db()), async {
        sleep(Duration::from_millis(200)).await;
        first.commit().await.unwrap();
    });
    let refused = late.expect_err("Both are gone");
    let refused = refused.as_database_error().unwrap();
    assert_eq!(refused.constraint(), Some("keeps_administrator"));
    drop(second);
    assert_eq!(
        (administers(pool, &one).await, administers(pool, &two).await),
        (false, true)
    );

    // All of them in one statement, and with the account itself.
    appoint(&db, &one).await;
    let everyone = sqlx::query!("UPDATE accounts SET instance_admin = false WHERE instance_admin");
    assert!(everyone.execute(pool).await.is_err());
    let gone = sqlx::query!("DELETE FROM accounts WHERE instance_admin");
    assert!(gone.execute(pool).await.is_err());
    assert!(administers(pool, &one).await && administers(pool, &two).await);
}

/// Make someone an administrator, or end that, with a password of whoever asks.
async fn set(
    db: &Database,
    by: &Person,
    person: &Person,
    administrator: bool,
    password: &str,
) -> Result<(), Failure> {
    let request = read(json!({
        "actor": by.actor, "password": password, "account_id": person.account.to_string(),
    }));
    set_administrator(db, request, &by.token, administrator).await
}

/// A link that `by` made for someone's new password.
async fn link(db: &Database, by: &Person, person: &Person) -> Result<String, Failure> {
    let secret = draw();
    let request = read(json!({
        "actor": by.actor, "password": OLD, "account_id": person.account.to_string(),
        "secret": secret,
    }));
    make_link(db, request, &by.token).await.map(|_| secret)
}

/// What happened to someone, oldest first, and who did it.
async fn events(db: &Database, person: &Person) -> Vec<(String, Option<Uuid>)> {
    sqlx::query!(
        "SELECT what, by FROM account_events WHERE account_id = $1 ORDER BY id",
        person.account
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap()
    .into_iter()
    .map(|event| (event.what, event.by))
    .collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_administrator_makes_and_removes_another_one() {
    let (db, [first]) = administered().await;
    let pool = db.pool().unwrap();
    let (second, other) = (Person::start(&db).await, Person::start(&db).await);

    // Nobody else can, and a wrong password changes nothing.
    let forbidden = Err(Failure::Forbidden);
    assert_eq!(set(&db, &second, &second, true, OLD).await, forbidden);
    assert_eq!(set(&db, &second, &first, false, OLD).await, forbidden);
    let wrong = Err(Failure::WrongPassword);
    assert_eq!(set(&db, &first, &second, true, NEW).await, wrong);
    assert!(!administers(pool, &second).await);
    assert_eq!(events(&db, &second).await, []);

    // Again after a lost answer.
    for _ in 0..2 {
        assert_eq!(set(&db, &first, &second, true, OLD).await, Ok(()));
    }
    assert!(administers(pool, &second).await);
    // The same powers, also over whoever made them one.
    assert_eq!(set(&db, &second, &first, false, NEW).await, wrong);
    assert!(administers(pool, &first).await);
    for _ in 0..2 {
        assert_eq!(set(&db, &second, &first, false, OLD).await, Ok(()));
    }
    assert!(!administers(pool, &first).await);
    assert_eq!(set(&db, &first, &other, true, OLD).await, forbidden);

    // Now there is only one, who has to stay until there is another.
    let last = Err(Failure::LastAdministrator);
    assert_eq!(set(&db, &second, &second, false, OLD).await, last);
    assert!(administers(pool, &second).await);
    assert_eq!(set(&db, &second, &other, true, OLD).await, Ok(()));
    for _ in 0..2 {
        assert_eq!(set(&db, &second, &second, false, OLD).await, Ok(()));
    }
    assert!(!administers(pool, &second).await && administers(pool, &other).await);

    let (made, removed) = ("administrator_made", "administrator_removed");
    let by = |what: &str, person: &Person| (what.to_owned(), Some(person.account));
    assert_eq!(events(&db, &first).await, [by(removed, &second)]);
    let expected = [by(made, &first), by(removed, &second)];
    assert_eq!(events(&db, &second).await, expected);
}

/// Each knows that the other one stays, and both are wrong.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn of_two_who_stop_at_the_same_moment_one_stays() {
    let (db, [one, two]) = administered().await;
    let pool = db.pool().unwrap();
    // Neither can go further than to the end of their change.
    let mut held = Write::begin(&db).await.unwrap();
    sqlx::query!("SELECT id FROM installation FOR UPDATE")
        .fetch_one(held.db())
        .await
        .unwrap();
    let (first, second, ()) = tokio::join!(
        set(&db, &one, &one, false, OLD),
        set(&db, &two, &two, false, OLD),
        async {
            until_waiting(held.db(), 2).await;
            held.commit().await.unwrap();
        }
    );
    let last = Err(Failure::LastAdministrator);
    assert!([(Ok(()), last), (Err(Failure::LastAdministrator), Ok(()))].contains(&(first, second)));
    let left = [administers(pool, &one).await, administers(pool, &two).await];
    assert_eq!(left.iter().filter(|stays| **stays).count(), 1);
}

/// They also do not wait for each other until PostgreSQL ends one of them.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn of_two_who_remove_each_other_one_stays() {
    let (db, [one, two]) = administered().await;
    let pool = db.pool().unwrap();
    for (one, two) in [(&one, &two), (&two, &one)] {
        let (mut held, _) = AccountTurn::take(&db, &one.context(), &one.token)
            .await
            .unwrap();
        let (first, second, ()) = tokio::join!(
            set(&db, one, two, false, OLD),
            set(&db, two, one, false, OLD),
            async {
                until_waiting(held.db(), 2).await;
                held.commit().await.unwrap();
            }
        );
        let refused = || Err(Failure::Forbidden);
        assert!([(Ok(()), refused()), (refused(), Ok(()))].contains(&(first, second)));
        let left = [administers(pool, one).await, administers(pool, two).await];
        assert_eq!(left.iter().filter(|stays| **stays).count(), 1);
        for person in [one, two] {
            appoint(&db, person).await;
        }
    }
}

/// The person sees who made the link, as everyone else does.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn administrators_help_each_other_back_in() {
    let (db, [one, two]) = administered().await;
    // At the same moment too.
    let (for_two, for_one) = tokio::join!(link(&db, &one, &two), link(&db, &two, &one));
    assert_eq!(
        events(&db, &one).await,
        [("link_made".to_owned(), Some(two.account))]
    );
    use_link(&db, &for_one.unwrap(), NEW).await.unwrap();
    one.has_only(&db, NEW).await;
    use_link(&db, &for_two.unwrap(), NEW).await.unwrap();
    two.has_only(&db, NEW).await;
}

/// They have no link for themselves, because it would tell nobody else. One from someone else
/// they can end.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_administrator_only_ends_links_for_themselves() {
    let (db, [one, two]) = administered().await;
    let own = link(&db, &one, &one).await;
    assert_eq!(own, Err(Failure::Forbidden));
    let unwanted = link(&db, &two, &one).await.unwrap();
    let request = read(json!({ "actor": one.actor, "account_id": one.account.to_string() }));
    cancel_link(&db, &request, &one.token).await.unwrap();
    let late = use_link(&db, &unwanted, NEW).await;
    assert_eq!(late, Err(Failure::ResetReplaced));
}

/// Otherwise they could set the password of someone who still is one.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn links_end_with_the_powers_of_whoever_made_them() {
    let (db, [one, two]) = administered().await;
    let (person, other) = (Person::start(&db).await, Person::start(&db).await);
    let gone = [
        link(&db, &two, &one).await.unwrap(),
        link(&db, &two, &person).await.unwrap(),
    ];
    let kept = link(&db, &one, &other).await.unwrap();
    assert_eq!(set(&db, &one, &two, false, OLD).await, Ok(()));
    for link in gone {
        let late = use_link(&db, &link, NEW).await;
        assert_eq!(late, Err(Failure::ResetReplaced));
    }
    use_link(&db, &kept, NEW).await.unwrap();
    // Whoever has one hears why it does not work.
    let told = ("link_cancelled".to_owned(), Some(one.account));
    assert_eq!(events(&db, &person).await.last(), Some(&told));
}
