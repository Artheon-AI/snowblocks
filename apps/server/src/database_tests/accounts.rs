//! What protects an account when several things happen to it at once, and what a refusal
//! leaves behind.
//!
//! After a change to `accounts/turn.rs`, `limits.rs`, `clients.rs` or
//! `terminals.rs`, take each protection away
//! once and watch its test fail.
use std::pin::Pin;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sqlx::{AssertSqlSafe, PgConnection};
use tokio::sync::Notify;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};
use uuid::Uuid;

use super::connect;
use crate::accounts::{
    AccountTurn, KNOWN, PASSWORDS_OF_A_PERSON, answer_terminal, approve, begin, change,
    change_email, collect_terminal, create_account, exchange, make_link, recover, reserve, reset,
    revoke, sign_in, start_terminal,
};
use crate::platform::{AccountContext, Database, Failure, Write, digest, secret};

pub(super) const OLD: &str = "the first synthetic passphrase";
pub(super) const NEW: &str = "the second synthetic passphrase";
const OTHER: &str = "another synthetic passphrase";
const DEVICE: &str = "Test";

/// Someone with an account and the password `OLD`, signed in once.
pub(super) struct Person {
    pub(super) account: Uuid,
    pub(super) username: String,
    pub(super) actor: Value,
    pub(super) token: String,
}

pub(super) fn read<T: DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).unwrap()
}

fn field(answer: impl Serialize, name: &str) -> String {
    let answer = serde_json::to_value(answer).unwrap();
    answer[name].as_str().unwrap().to_owned()
}

impl Person {
    pub(super) async fn start(db: &Database) -> Self {
        let username = secret().unwrap();
        let hash = KNOWN.enter().ok().unwrap().hash(OLD.into()).await.unwrap();
        let mut write = Write::begin(db).await.unwrap();
        let email = format!("{username}@example.test");
        let account = create_account(write.db(), &username, &email, &hash)
            .await
            .unwrap();
        let token = begin(write.db(), account, &hash, None, DEVICE, None)
            .await
            .unwrap();
        write.commit().await.unwrap();
        Self {
            account,
            username,
            actor: json!({ "instance_id": db.id(), "account_id": account.to_string() }),
            token,
        }
    }

    pub(super) fn context(&self) -> AccountContext {
        read(self.actor.clone())
    }

    async fn sign_in(&self, db: &Database, password: &str) -> Result<String, Failure> {
        let request = read(json!({
            "instance_id": db.id(), "username": self.username, "password": password,
        }));
        sign_in(db, request, None, DEVICE).await
    }

    /// Change the password from `OLD` in a form of its own.
    async fn change(&self, db: &Database, token: &str, password: &str) -> Result<(), Failure> {
        let request = read(json!({
            "actor": self.actor, "current": OLD, "password": password,
            "form": secret().unwrap(),
        }));
        change(db, request, token).await
    }

    /// A link that sets their password, from an instance administrator.
    async fn link(&self, db: &Database) -> String {
        let administrator = Self::start(db).await;
        sqlx::query!(
            "UPDATE accounts SET instance_admin = true WHERE id = $1",
            administrator.account
        )
        .execute(db.pool().unwrap())
        .await
        .unwrap();
        let link = secret().unwrap();
        let request = read(json!({
            "actor": administrator.actor, "password": OLD, "account_id": self.account.to_string(),
            "secret": link,
        }));
        assert!(make_link(db, request, &administrator.token).await.is_ok());
        link
    }

    /// The code of a desktop app that waits with `verifier` on port 49321.
    async fn approve(&self, db: &Database, verifier: &str) -> String {
        let challenge = digest(verifier)
            .iter()
            .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
        let request = read(json!({ "actor": self.actor, "challenge": challenge, "port": 49321 }));
        field(
            approve(db, request, &self.token).await.ok().unwrap(),
            "code",
        )
    }

    /// Answer the request of a terminal.
    async fn answer(&self, db: &Database, link: &str, allow: bool) -> Result<(), Failure> {
        let request = read(json!({ "actor": self.actor, "request": link, "allow": allow }));
        answer_terminal(db, request, &self.token).await
    }

    /// The digests of all their sessions.
    async fn sessions(&self, db: &Database) -> Vec<Vec<u8>> {
        sqlx::query_scalar!(
            "SELECT token_hash FROM sessions WHERE account_id = $1",
            self.account
        )
        .fetch_all(db.pool().unwrap())
        .await
        .unwrap()
    }

    /// `password` is the only one that signs in.
    pub(super) async fn has_only(&self, db: &Database, password: &str) {
        for one in [OLD, NEW, OTHER] {
            let signed_in = self.sign_in(db, one).await;
            if one == password {
                signed_in.unwrap();
            } else {
                assert_eq!(signed_in, Err(Failure::InvalidCredentials), "{one}");
            }
        }
    }
}

pub(super) async fn use_link(db: &Database, link: &str, password: &str) -> Result<(), Failure> {
    let request = read(json!({
        "instance_id": db.id(), "secret": link, "form": secret().unwrap(), "password": password,
    }));
    reset(db, request).await
}

/// Exchange a code for a session. Gives its token.
async fn connect_app(
    db: &Database,
    code: &str,
    verifier: &str,
    port: u16,
) -> Result<String, Failure> {
    let request = read(json!({
        "instance_id": db.id(), "code": code, "verifier": verifier, "port": port,
    }));
    let session = exchange(db, request, DEVICE).await?;
    Ok(field(session, "token"))
}

pub(super) fn draw() -> String {
    secret().unwrap()
}

/// The last part of the link of a terminal with this secret.
async fn ask(db: &Database, secret: &str) -> String {
    let challenge = digest(secret)
        .iter()
        .fold(String::new(), |text, byte| format!("{text}{byte:02x}"));
    let request =
        read(json!({ "instance_id": db.id(), "challenge": challenge, "name": "aspen-vps" }));
    let link = field(start_terminal(db, request, "").await.ok().unwrap(), "link");
    link.trim_start_matches("/connect/").to_owned()
}

/// The token for a terminal's secret, or what the instance says instead.
async fn collect(db: &Database, secret: &str) -> Result<String, Failure> {
    let request = read(json!({ "instance_id": db.id(), "secret": secret }));
    Ok(field(collect_terminal(db, request).await?, "token"))
}

/// Wait until so many statements wait for this turn, one behind the other. Asking also keeps
/// PostgreSQL from ending the turn.
pub(super) async fn until_waiting(held: &mut PgConnection, count: i64) {
    let started = Instant::now();
    loop {
        let waiting = sqlx::query_scalar!(
            r#"SELECT count(DISTINCT a.pid) AS "count!" FROM pg_locks a
            WHERE NOT a.granted AND (pg_backend_pid() = ANY (pg_blocking_pids(a.pid))
                OR EXISTS (SELECT FROM unnest(pg_blocking_pids(a.pid)) other
                    WHERE pg_backend_pid() = ANY (pg_blocking_pids(other))))"#
        )
        .fetch_one(&mut *held)
        .await
        .unwrap();
        if waiting == count {
            return;
        }
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "{waiting} wait and not {count}"
        );
        sleep(Duration::from_millis(5)).await;
    }
}

/// Nobody writes to the table before this ends, and everyone can read it. It never waits in line,
/// because a test that counts who waits for it would count this one too.
async fn nobody_writes(db: &Database, table: &str) -> Write {
    let started = Instant::now();
    loop {
        let mut held = Write::begin(db).await.unwrap();
        let lock = format!("LOCK TABLE {table} IN SHARE MODE NOWAIT");
        if sqlx::raw_sql(AssertSqlSafe(lock))
            .execute(held.db())
            .await
            .is_ok()
        {
            return held;
        }
        drop(held);
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "{table} is never free"
        );
        sleep(Duration::from_millis(2)).await;
    }
}

/// Both are past every check when the account becomes free, and `first` gets it first.
fn in_order<A, B>(
    db: &Database,
    person: &Person,
    first: impl Future<Output = A>,
    second: impl Future<Output = B>,
) -> Pin<Box<impl Future<Output = (A, B)>>> {
    Box::pin(async move {
        let (mut held, _) = AccountTurn::take(db, &person.context(), &person.token)
            .await
            .unwrap();
        let (next, over) = (Notify::new(), Notify::new());
        // Whoever does not have to wait is judged by what they did.
        let until = async |held: &mut AccountTurn, count| {
            tokio::select! {
                () = until_waiting(held.db(), count) => {}
                () = over.notified() => {}
            }
        };
        let conduct = async {
            until(&mut held, 1).await;
            next.notify_one();
            until(&mut held, 2).await;
            held.commit().await.unwrap();
        };
        let first = async {
            let answer = first.await;
            over.notify_one();
            answer
        };
        let second = async {
            next.notified().await;
            let answer = second.await;
            over.notify_one();
            answer
        };
        let (first, second, ()) = tokio::join!(first, second, conduct);
        (first, second)
    })
}

/// Otherwise someone who intercepts a code could go on until they guess the rest.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_wrong_proof_uses_up_the_code() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let (right, wrong) = ("ab".repeat(32), "cd".repeat(32));
    for (verifier, port) in [(&wrong, 49321), (&right, 49322)] {
        let code = person.approve(&db, &right).await;
        let refused = connect_app(&db, &code, verifier, port).await;
        assert_eq!(refused, Err(Failure::Forbidden));
        let spent = connect_app(&db, &code, &right, 49321).await;
        assert_eq!(spent, Err(Failure::Forbidden));
        assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
    }
}

/// Two people have the code and its proof then, so neither keeps the session.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_code_that_is_used_twice_ends_its_session() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let verifier = "ab".repeat(32);
    let code = person.approve(&db, &verifier).await;
    let connecting = || connect_app(&db, &code, &verifier, 49321);
    let (first, second) = in_order(&db, &person, connecting(), connecting()).await;
    assert!(first.is_ok());
    assert_eq!(second, Err(Failure::Forbidden));
    assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
}

/// Two have the secret of the terminal then, so neither keeps the session.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_request_that_is_collected_twice_ends_its_session() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let secret = draw();
    let link = ask(&db, &secret).await;
    person.answer(&db, &link, true).await.unwrap();
    let (first, second) =
        in_order(&db, &person, collect(&db, &secret), collect(&db, &secret)).await;
    assert!(first.is_ok());
    assert_eq!(second, Err(Failure::SignInUsed));
    assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
}

/// Otherwise whoever got hold of a program's session could let in the next one. What counts is what
/// the session says it is, and nothing else tells them apart here.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_browser_lets_someone_else_in() {
    let db = connect().await;
    let person = Person::start(&db).await;
    for kind in ["desktop", "terminal", "browser"] {
        sqlx::query!(
            "UPDATE sessions SET kind = $2 WHERE account_id = $1",
            person.account,
            kind,
        )
        .execute(db.pool().unwrap())
        .await
        .unwrap();
        let challenge = "ab".repeat(32);
        let app = json!({ "actor": person.actor, "challenge": challenge, "port": 49321 });
        let app = approve(&db, read(app), &person.token).await.map(drop);
        let link = ask(&db, &draw()).await;
        let terminal = person.answer(&db, &link, true).await;
        if kind == "browser" {
            assert_eq!((app, terminal), (Ok(()), Ok(())));
        } else {
            assert_eq!(app, Err(Failure::Unauthorized), "{kind}");
            assert_eq!(terminal, Err(Failure::Forbidden), "{kind}");
        }
    }
}

/// Anyone can ask as often as they like. Whoever only makes up secrets, or asks again too soon, must
/// not take a turn with those who are signed in.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_collects_nothing_writes_nothing() {
    let db = connect().await;
    let soon = Duration::from_secs(1);
    let made_up = draw();
    let held = nobody_writes(&db, "sessions").await;
    let answer = timeout(soon, collect(&db, &made_up)).await;
    drop(held);
    // All tests share the count of guesses.
    let unknown = [Err(Failure::SignInUnknown), Err(Failure::RateLimited)];
    assert!(answer.is_ok_and(|answer| unknown.contains(&answer)));

    let secret = draw();
    ask(&db, &secret).await;
    let collect = async || {
        let request = read(json!({ "instance_id": db.id(), "secret": secret }));
        field(collect_terminal(&db, request).await.ok().unwrap(), "status")
    };
    assert_eq!(collect().await, "waiting");
    let held = nobody_writes(&db, "terminal_requests").await;
    let answer = timeout(soon, collect()).await;
    drop(held);
    assert_eq!(answer.as_deref(), Ok("waiting"));
}

/// In two tabs, or by someone else with the same link. The first answer is the one that counts.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn of_two_answers_to_a_terminal_one_counts() {
    let db = connect().await;
    let (person, other) = (Person::start(&db).await, Person::start(&db).await);
    let secret = draw();
    let link = ask(&db, &secret).await;
    let (first, second) = in_order(
        &db,
        &person,
        person.answer(&db, &link, false),
        person.answer(&db, &link, true),
    )
    .await;
    assert_eq!((first, second), (Ok(()), Err(Failure::SignInRefused)));
    assert_eq!(collect(&db, &secret).await, Err(Failure::SignInRefused));

    let secret = draw();
    let link = ask(&db, &secret).await;
    person.answer(&db, &link, true).await.unwrap();
    let late = other.answer(&db, &link, true).await;
    assert_eq!(late, Err(Failure::SignInUsed));
    collect(&db, &secret).await.unwrap();
    assert_eq!(person.sessions(&db).await.len(), 2);
    assert_eq!(other.sessions(&db).await, [digest(&other.token)]);
}

/// The session that allowed it ended while the terminal came for its own.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_password_elsewhere_ends_what_a_browser_allowed() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let secret = draw();
    let link = ask(&db, &secret).await;
    person.answer(&db, &link, true).await.unwrap();
    let elsewhere = person.sign_in(&db, OLD).await.unwrap();
    let (changed, collected) = in_order(
        &db,
        &person,
        person.change(&db, &elsewhere, NEW),
        collect(&db, &secret),
    )
    .await;
    assert_eq!(changed, Ok(()));
    assert_eq!(collected, Err(Failure::SignInUnknown));
    assert_eq!(person.sessions(&db).await, [digest(&elsewhere)]);
}

/// The browser that changes it stays signed in, and still nobody collects what it allowed before.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_password_ends_what_the_same_browser_allowed() {
    let db = connect().await;
    for collected_first in [false, true] {
        let person = Person::start(&db).await;
        let secret = draw();
        let link = ask(&db, &secret).await;
        person.answer(&db, &link, true).await.unwrap();
        let changing = person.change(&db, &person.token, NEW);
        if collected_first {
            let (collected, changed) =
                in_order(&db, &person, collect(&db, &secret), changing).await;
            assert!(collected.is_ok());
            assert_eq!(changed, Ok(()));
        } else {
            let (changed, collected) =
                in_order(&db, &person, changing, collect(&db, &secret)).await;
            assert_eq!(changed, Ok(()));
            assert_eq!(collected, Err(Failure::SignInUnknown));
        }
        assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn attempts_at_the_same_moment_share_one_limit() {
    // Each like a server of its own, so that many ask PostgreSQL at once.
    let servers = [
        connect().await,
        connect().await,
        connect().await,
        connect().await,
    ];
    for _ in 0..5 {
        // Not sign-ins, because many of them slow down those of the other tests.
        let name = secret().unwrap();
        let mut attempts = JoinSet::new();
        for i in 0..40 {
            let (db, name) = (servers[i % 4].clone(), name.clone());
            attempts.spawn(async move {
                let attempt = reserve(&db, PASSWORDS_OF_A_PERSON, &name).await;
                attempt.map(drop)
            });
        }
        let answers = attempts.join_all().await;
        let refused = answers.iter().filter(|a| **a == Err(Failure::RateLimited));
        assert_eq!(refused.count(), 34);
        assert_eq!(answers.iter().filter(|a| a.is_ok()).count(), 6);
        // A server that starts later knows of them.
        let later = reserve(&connect().await, PASSWORDS_OF_A_PERSON, &name).await;
        assert_eq!(later.err(), Some(Failure::RateLimited));
    }
}

/// In two tabs of one browser, or in two browsers.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn of_two_password_changes_one_counts() {
    let db = connect().await;
    for (elsewhere, refusal) in [
        (false, Failure::WrongPassword),
        (true, Failure::Unauthorized),
    ] {
        let person = Person::start(&db).await;
        let other = if elsewhere {
            person.sign_in(&db, OLD).await.unwrap()
        } else {
            person.token.clone()
        };
        let (first, second) = in_order(
            &db,
            &person,
            person.change(&db, &person.token, NEW),
            person.change(&db, &other, OTHER),
        )
        .await;
        assert_eq!((first, second), (Ok(()), Err(refusal)));
        assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
        person.has_only(&db, NEW).await;
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_change_that_meets_a_reset_leaves_one_password() {
    let db = connect().await;
    // The change ends the link.
    let person = Person::start(&db).await;
    let link = person.link(&db).await;
    let answers = in_order(
        &db,
        &person,
        person.change(&db, &person.token, NEW),
        use_link(&db, &link, OTHER),
    )
    .await;
    assert_eq!(answers, (Ok(()), Err(Failure::ResetReplaced)));
    assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
    person.has_only(&db, NEW).await;

    // The reset ends the session that asked for the change.
    let person = Person::start(&db).await;
    let link = person.link(&db).await;
    let answers = in_order(
        &db,
        &person,
        use_link(&db, &link, OTHER),
        person.change(&db, &person.token, NEW),
    )
    .await;
    assert_eq!(answers, (Ok(()), Err(Failure::Unauthorized)));
    assert_eq!(person.sessions(&db).await, Vec::<Vec<u8>>::new());
    person.has_only(&db, OTHER).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_sets_one_password() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let link = person.link(&db).await;
    let answers = in_order(
        &db,
        &person,
        use_link(&db, &link, NEW),
        use_link(&db, &link, OTHER),
    )
    .await;
    assert_eq!(answers, (Ok(()), Err(Failure::ResetUsed)));
    person.has_only(&db, NEW).await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_that_runs_out_during_the_wait_sets_nothing() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let link = person.link(&db).await;
    let (mut held, _) = AccountTurn::take(&db, &person.context(), &person.token)
        .await
        .unwrap();
    let (used, ()) = tokio::join!(use_link(&db, &link, NEW), async {
        until_waiting(held.db(), 1).await;
        // After the one who waits began, so only the time after the wait shows it.
        sqlx::query!(
            "UPDATE password_resets SET expires_at = clock_timestamp() WHERE account_id = $1",
            person.account,
        )
        .execute(held.db())
        .await
        .unwrap();
        held.commit().await.unwrap();
    });
    assert_eq!(used, Err(Failure::ResetExpired));
    person.has_only(&db, OLD).await;
}

/// The old password was right a moment ago, and a new session may be under way with it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_session_from_the_old_password_outlives_a_change() {
    let db = connect().await;
    let verifier = "ab".repeat(32);
    for app in [false, true] {
        for change_first in [true, false] {
            let person = Person::start(&db).await;
            let code = person.approve(&db, &verifier).await;
            let entering = async {
                if app {
                    connect_app(&db, &code, &verifier, 49321).await
                } else {
                    person.sign_in(&db, OLD).await
                }
            };
            let changing = person.change(&db, &person.token, NEW);
            let (changed, entered) = if change_first {
                in_order(&db, &person, changing, entering).await
            } else {
                let (entered, changed) = in_order(&db, &person, entering, changing).await;
                (changed, entered)
            };
            assert_eq!(changed, Ok(()));
            assert_eq!(
                entered.err(),
                change_first.then_some(if app {
                    Failure::Forbidden
                } else {
                    Failure::AccessChanged
                })
            );
            assert_eq!(person.sessions(&db).await, [digest(&person.token)]);
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_session_that_ends_during_the_wait_changes_nothing() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let other = person.sign_in(&db, OLD).await.unwrap();
    let id = sqlx::query_scalar!(
        "SELECT id FROM sessions WHERE token_hash = $1",
        digest(&other)
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    let (mut held, _) = AccountTurn::take(&db, &person.context(), &person.token)
        .await
        .unwrap();
    let (changed, ()) = tokio::join!(person.change(&db, &other, NEW), async {
        until_waiting(held.db(), 1).await;
        let request = read(json!({ "actor": person.actor, "session_id": id.to_string() }));
        assert_eq!(revoke(&db, &request, &person.token).await, Ok(false));
        held.commit().await.unwrap();
    });
    assert_eq!(changed, Err(Failure::Unauthorized));
    person.has_only(&db, OLD).await;
}

/// Whoever hears that a session ended can rely on it: nothing it did is saved after that.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_session_ends_only_after_the_change_it_is_making() {
    let db = connect().await;
    let person = Person::start(&db).await;
    let elsewhere = person.sign_in(&db, OLD).await.unwrap();
    let session = sqlx::query_scalar!(
        "SELECT id FROM sessions WHERE token_hash = $1",
        digest(&person.token)
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    let request = read(json!({ "actor": person.actor, "session_id": session.to_string() }));

    let (mut change, _) = AccountTurn::take(&db, &person.context(), &person.token)
        .await
        .unwrap();
    let mut ending = Box::pin(revoke(&db, &request, &elsewhere));
    tokio::select! {
        ended = &mut ending => panic!("{ended:?} while its change was still to be saved"),
        () = until_waiting(change.db(), 1) => {}
    }
    change.commit().await.unwrap();
    assert_eq!(ending.await, Ok(false));
    assert_eq!(person.sessions(&db).await, [digest(&elsewhere)]);
}

/// Checking takes long on purpose. A few people would use up every connection.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn nobody_holds_a_connection_while_a_password_is_checked() {
    let (db, side) = tokio::join!(connect(), connect());
    // As slow as a hundred ordinary ones. No password belongs to it.
    let slow = "$argon2id$v=19$m=19456,t=100,p=1$c3ludGhldGljIHNhbHQ\
        $AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    for signing_in in [true, false] {
        let person = Person::start(&side).await;
        sqlx::query!(
            "UPDATE accounts SET password_hash = $2 WHERE id = $1",
            person.account,
            slow
        )
        .execute(side.pool().unwrap())
        .await
        .unwrap();
        let checking = async {
            if signing_in {
                person.sign_in(&db, OLD).await.map(drop)
            } else {
                person.change(&db, &person.token, NEW).await
            }
        };
        let watching = async {
            // Counted for the account, which is the last thing before the password.
            let counted = async || {
                sqlx::query_scalar!(
                    r#"SELECT EXISTS (SELECT FROM attempts WHERE subject = $1) AS "counted!""#,
                    digest(&person.account.to_string()),
                )
                .fetch_one(side.pool().unwrap())
                .await
                .unwrap()
            };
            while !counted().await {
                sleep(Duration::from_millis(1)).await;
            }
            // It takes a moment until a connection is back.
            sleep(Duration::from_millis(50)).await;
            let pool = db.pool().unwrap();
            pool.size() as usize - pool.num_idle()
        };
        tokio::pin!(checking);
        let in_use = tokio::select! {
            in_use = watching => in_use,
            answer = &mut checking => panic!("It was checked too fast: {answer:?}"),
        };
        assert_eq!(in_use, 0);
        let refusal = if signing_in {
            Failure::InvalidCredentials
        } else {
            Failure::WrongPassword
        };
        assert_eq!(checking.await, Err(refusal));
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_address_belongs_to_one_account() {
    let db = connect().await;
    let (person, other) = (Person::start(&db).await, Person::start(&db).await);
    let change = async |from: &str, email: &str| {
        let request = json!({
            "actor": person.actor, "password": OLD, "from": from, "email": email
        });
        change_email(&db, read(request), &person.token).await
    };
    let first = format!("{}@example.test", person.username);
    let taken = format!("{}@EXAMPLE.test", other.username.to_uppercase());
    assert_eq!(change(&first, &taken).await, Err(Failure::EmailTaken));
    let (free, newer) = (format!("new.{first}"), format!("newer.{first}"));
    // Again after a lost reply.
    for _ in 0..2 {
        assert_eq!(change(&first, &free).await, Ok(()));
    }
    assert_eq!(change(&free, &newer).await, Ok(()));
    // The first one once more, from a page that never heard the answer.
    let late = change(&first, &free).await;
    assert_eq!(late, Err(Failure::AccessChanged));
    let left = sqlx::query!(
        r#"SELECT email, (SELECT count(*) FROM account_events WHERE account_id = $1) AS "events!",
            (SELECT count(*) FROM attempts WHERE subject = $2) AS "counted!"
        FROM accounts WHERE id = $1"#,
        person.account,
        digest(&person.account.to_string()),
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    // Only asking for the taken one still counts.
    assert_eq!((left.email, left.events, left.counted), (newer, 2, 1));
}

/// It is the only way back for an administrator, who may have forgotten the username as well.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_administrator_is_recovered_by_either_name() {
    let db = connect().await;
    let (person, other) = (Person::start(&db).await, Person::start(&db).await);
    sqlx::query!(
        "UPDATE accounts SET instance_admin = true WHERE id = $1",
        person.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    let hash = KNOWN.enter().ok().unwrap().hash(NEW.into()).await.unwrap();
    let address = |person: &Person| format!("{}@EXAMPLE.test", person.username);
    assert_eq!(recover(&db, &address(&person), &hash).await, Ok(()));
    assert!(person.sign_in(&db, NEW).await.is_ok());
    // Nobody else, whichever name it is.
    let refused = recover(&db, &address(&other), &hash).await;
    assert_eq!(refused, Err(Failure::Forbidden));
}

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
    begin(write.db(), account, "hash", None, "Test", None)
        .await
        .unwrap();
    // Not with a password that is not the one in place.
    let wrong = begin(write.db(), account, "other", None, "Test", None).await;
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
