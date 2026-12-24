//! One link and what else happens to it at the same moment. Everything here waits for the
//! workspace on purpose, so what was true when a request arrived is over when it gets to act.
use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::Notify;
use tokio::time::{sleep, timeout};

use super::{Business, Guest, connect, team};
use crate::platform::{Database, Failure, Turn, digest, secret};
use crate::workspaces::{accept, invite, join};

const PASSWORD: &str = "a long synthetic password";
/// Whoever has not come by then never will.
const LIMIT: Duration = Duration::from_secs(40);

/// A link of the Admin, who can lose the right to invite. Returns its secret.
async fn link(db: &Database, business: &Business) -> String {
    let (who, link) = (&business.admin, secret().unwrap());
    let request = who.asks(json!({
        "operation_id": link, "secret": link, "role": "editor",
    }));
    invite(db, request, &who.token, &who.context.workspace_id)
        .await
        .unwrap();
    link
}

/// Join with an account that is there. Says what the answer says.
async fn joins(db: &Database, guest: &Guest, link: &str) -> Result<Value, Failure> {
    let actor = json!({
        "instance_id": db.id().unwrap(), "account_id": guest.account.to_string(),
    });
    let request = serde_json::from_value(json!({ "actor": actor, "secret": link })).unwrap();
    let joined = accept(db, &request, &guest.token).await?;
    Ok(serde_json::to_value(joined).unwrap())
}

/// The tests together ask for more links that nobody made than the instance allows in a minute.
/// It counts only those, so this limit says the same: there is no such link.
fn uncounted(answer: Result<Value, Failure>) -> Result<Value, Failure> {
    answer.map_err(|failure| match failure {
        Failure::RateLimited => Failure::InvitationUnknown,
        failure => failure,
    })
}

/// Join with an account that is made for it. `form` tells one form from another.
async fn signs_up(
    db: &Database,
    [link, form, name]: [&str; 3],
    current: Option<&str>,
) -> Result<Value, Failure> {
    let request = json!({
        "instance_id": db.id().unwrap(), "secret": link, "form": form, "username": name,
        "email": format!("{name}@example.test"), "password": PASSWORD,
    });
    let request = serde_json::from_value(request).unwrap();
    let welcome = join(db, request, current, "Test").await?;
    Ok(serde_json::to_value(welcome.joined).unwrap())
}

fn name() -> String {
    format!("new-{}", &secret().unwrap()[..16])
}

/// What a sign-up with this name left: accounts, sessions, memberships and used links.
async fn left(db: &Database, name: &str) -> [i64; 4] {
    let left = sqlx::query!(
        r#"SELECT count(*) AS "accounts!",
            (SELECT count(*) FROM sessions s JOIN accounts a ON a.id = s.account_id
                WHERE a.username = $1) AS "sessions!",
            (SELECT count(*) FROM memberships m JOIN accounts a ON a.id = m.account_id
                WHERE a.username = $1) AS "memberships!",
            (SELECT count(*) FROM invitations i JOIN accounts a ON a.id = i.accepted_by
                WHERE a.username = $1) AS "links!"
        FROM accounts WHERE username = $1"#,
        name,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap();
    [left.accounts, left.sessions, left.memberships, left.links]
}

/// Keep the workspace of a business, so that whoever comes now has to wait. A sign-up first works
/// on its password, which takes long on a busy computer, so nothing ends this turn meanwhile.
struct Kept {
    turn: Turn,
    process: i32,
}

impl Kept {
    async fn new(db: &Database, business: &Business) -> Self {
        let owner = &business.owner;
        let mut turn = Turn::take(db, &owner.context, &owner.token, |_| true)
            .await
            .unwrap();
        // The first of them is not there before PostgreSQL 17.
        let kept = sqlx::query!(
            r#"SELECT pg_backend_pid() AS "process!", array_agg(set_config(name, '0', true))
            FROM pg_settings
            WHERE name IN ('transaction_timeout', 'idle_in_transaction_session_timeout')"#
        )
        .fetch_one(turn.db())
        .await
        .unwrap();
        Self {
            turn,
            process: kept.process,
        }
    }

    /// Wait until this many others wait for it, each behind the one before.
    async fn awaited(&self, db: &Database, many: i64) {
        let everyone = async {
            loop {
                let waiting = sqlx::query_scalar!(
                    r#"WITH RECURSIVE line AS (SELECT $1::integer AS pid UNION
                        SELECT a.pid FROM pg_stat_activity a
                        JOIN line ON line.pid = ANY (pg_blocking_pids(a.pid)))
                    SELECT count(*) - 1 AS "waiting!" FROM line"#,
                    self.process,
                )
                .fetch_one(db.pool().unwrap())
                .await
                .unwrap();
                if waiting >= many {
                    break;
                }
                sleep(Duration::from_millis(5)).await;
            }
        };
        timeout(LIMIT, everyone).await.expect("Nobody came to wait");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_people_with_one_link_get_one_membership_between_them() {
    let (db, side) = tokio::join!(connect(), connect());
    let business = Business::start(&db).await;
    let link = link(&db, &business).await;
    let guests = [Guest::arrive(&db).await, Guest::arrive(&db).await];
    let held = Kept::new(&side, &business).await;
    let (one, other, ()) = tokio::join!(
        joins(&db, &guests[0], &link),
        joins(&db, &guests[1], &link),
        async {
            held.awaited(&side, 2).await;
            held.turn.commit().await.unwrap();
        }
    );
    let (won, answer) = match (one, other) {
        (Ok(answer), Err(Failure::InvitationUsed)) => (&guests[0], answer),
        (Err(Failure::InvitationUsed), Ok(answer)) => (&guests[1], answer),
        both => panic!("{both:?}"),
    };
    assert_eq!(answer["joined"], true);
    let members = team(&db, &business).await;
    assert_eq!(members.len(), 3);
    assert_eq!(members[2], (won.account, "editor".to_owned()));
    // The answer got lost, and the winner asks again.
    assert_eq!(joins(&db, won, &link).await, Ok(answer));
    assert_eq!(team(&db, &business).await, members);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn two_new_people_with_one_link_leave_one_account() {
    let (db, side) = tokio::join!(connect(), connect());
    let business = Business::start(&db).await;
    let link = link(&db, &business).await;
    let (forms, names) = ([secret().unwrap(), secret().unwrap()], [name(), name()]);
    let held = Kept::new(&side, &business).await;
    // Both are past the first look at the link and the work on their password.
    let release = async {
        held.awaited(&side, 2).await;
        held.turn.commit().await.unwrap();
    };
    let (one, other, ()) = tokio::join!(
        signs_up(&db, [&link, &forms[0], &names[0]], None),
        signs_up(&db, [&link, &forms[1], &names[1]], None),
        release,
    );
    let won = match (&one, &other) {
        (Ok(_), Err(Failure::InvitationUsed)) => 0,
        (Err(Failure::InvitationUsed), Ok(_)) => 1,
        both => panic!("{both:?}"),
    };
    assert_eq!(left(&db, &names[won]).await, [1; 4]);
    assert_eq!(left(&db, &names[1 - won]).await, [0; 4]);
    assert_eq!(team(&db, &business).await.len(), 3);
    // The same form again is the same person, who is signed in once more.
    let again = signs_up(&db, [&link, &forms[won], &names[won]], None).await;
    assert_eq!(again, [one, other][won]);
    assert_eq!(left(&db, &names[won]).await, [1, 2, 1, 1]);
    // Someone else's form learns nothing with the right name and password.
    let other = signs_up(&db, [&link, &forms[1 - won], &names[won]], None).await;
    assert_eq!(other, Err(Failure::InvitationUsed));
}

/// How a link stops working while someone waits to use it.
#[derive(Clone, Copy, Debug)]
enum Ending {
    Revoked,
    Replaced,
    Expired,
    /// The one who made it may not invite any more, or is gone.
    Demoted,
    Removed,
    Deleted,
}

async fn end(held: &mut Turn, business: &Business, how: Ending) {
    let (workspace, admin) = (business.workspace, business.admin.membership);
    let query = match how {
        Ending::Revoked => sqlx::query!(
            "UPDATE invitations SET ended = 'revoked', ended_at = now() WHERE workspace_id = $1",
            workspace
        ),
        Ending::Replaced => sqlx::query!(
            "UPDATE invitations SET ended = 'replaced', ended_at = now() WHERE workspace_id = $1",
            workspace
        ),
        // After those who wait began, so only the time after their wait shows it.
        Ending::Expired => sqlx::query!(
            "UPDATE invitations SET expires_at = clock_timestamp() WHERE workspace_id = $1",
            workspace
        ),
        Ending::Demoted => {
            sqlx::query!(
                "UPDATE memberships SET role = 'viewer' WHERE id = $1",
                admin
            )
        }
        Ending::Removed => sqlx::query!("DELETE FROM memberships WHERE id = $1", admin),
        Ending::Deleted => sqlx::query!("DELETE FROM workspaces WHERE id = $1", workspace),
    };
    query.execute(held.db()).await.unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_link_that_ends_during_the_wait_lets_nobody_in() {
    let (db, side) = tokio::join!(connect(), connect());
    for (how, expected) in [
        (Ending::Revoked, Failure::InvitationRevoked),
        (Ending::Replaced, Failure::InvitationReplaced),
        (Ending::Expired, Failure::InvitationExpired),
        (Ending::Demoted, Failure::InvitationRevoked),
        (Ending::Removed, Failure::InvitationRevoked),
        (Ending::Deleted, Failure::InvitationUnknown),
    ] {
        let business = Business::start(&db).await;
        let link = link(&db, &business).await;
        let guest = Guest::arrive(&db).await;
        let (form, name) = (secret().unwrap(), name());
        let mut held = Kept::new(&side, &business).await;
        // The one without a password comes last. The app does not let it wait for the other's.
        let one_waits = Notify::new();
        let release = async {
            held.awaited(&side, 1).await;
            one_waits.notify_one();
            held.awaited(&side, 2).await;
            end(&mut held.turn, &business, how).await;
            held.turn.commit().await.unwrap();
        };
        let (accepted, joined, ()) = tokio::join!(
            async {
                one_waits.notified().await;
                joins(&db, &guest, &link).await
            },
            signs_up(&db, [&link, &form, &name], None),
            release,
        );
        for answer in [accepted, joined] {
            assert_eq!(uncounted(answer).as_ref(), Err(&expected), "{how:?}");
        }
        assert_eq!(left(&db, &name).await, [0; 4], "{how:?}");
        let members = team(&db, &business).await;
        assert!(members.iter().all(|(who, _)| *who != guest.account));
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_ended_session_comes_before_anything_about_the_link() {
    let (db, side) = tokio::join!(connect(), connect());
    let business = Business::start(&db).await;
    let link = link(&db, &business).await;
    let guest = Guest::arrive(&db).await;
    let nothing = secret().unwrap();
    let unknown = uncounted(joins(&db, &guest, &nothing).await);
    assert_eq!(unknown, Err(Failure::InvitationUnknown));

    // The session ends while its request waits, and the link ends too.
    let mut held = Kept::new(&side, &business).await;
    let release = async {
        held.awaited(&side, 1).await;
        end(&mut held.turn, &business, Ending::Revoked).await;
        sqlx::query!("DELETE FROM sessions WHERE account_id = $1", guest.account)
            .execute(held.turn.db())
            .await
            .unwrap();
        held.turn.commit().await.unwrap();
    };
    let (late, ()) = tokio::join!(joins(&db, &guest, &link), release);
    assert_eq!(late, Err(Failure::Unauthorized));
    assert_eq!(
        joins(&db, &guest, &nothing).await,
        Err(Failure::Unauthorized)
    );
}

/// Nobody waits for the answer any more at some moment of a sign-up.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_sign_up_that_is_cut_off_leaves_everything_or_nothing() {
    let (db, side) = tokio::join!(connect(), connect());
    let mut whole = 0;
    for moment in [0, 300, 600, 900, 1_300, 1_800, 2_500, 200_000] {
        let business = Business::start(&db).await;
        let link = link(&db, &business).await;
        let (form, name) = (secret().unwrap(), name());
        let held = Kept::new(&side, &business).await;
        let release = async {
            held.awaited(&side, 1).await;
            held.turn.commit().await.unwrap();
            sleep(Duration::from_micros(moment)).await;
        };
        tokio::select! {
            _ = signs_up(&db, [&link, &form, &name], None) => {}
            () = release => {}
        }
        // The next one gets the workspace only once the one before is over.
        drop(Kept::new(&side, &business).await);
        let left = left(&db, &name).await;
        assert!(left == [0; 4] || left == [1; 4], "{moment}: {left:?}");
        whole += left[0];
        // Asking again finishes it once, whatever was saved.
        signs_up(&db, [&link, &form, &name], None).await.unwrap();
        assert_eq!(team(&db, &business).await.len(), 3);
    }
    assert!((1..8).contains(&whole), "{whole} of 8 were saved");
}

/// A name that is taken or a browser that is signed in spends nothing.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_refused_sign_up_leaves_the_link_as_it_was() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let link = link(&db, &business).await;
    let guest = Guest::arrive(&db).await;
    let (form, fresh) = (secret().unwrap(), name());
    let taken = signs_up(&db, [&link, &form, &guest.username], None).await;
    assert_eq!(taken, Err(Failure::UsernameTaken));
    let signed_in = signs_up(&db, [&link, &form, &fresh], Some(&guest.token)).await;
    assert_eq!(signed_in, Err(Failure::AccessChanged));
    // It hears that and nothing about the name.
    let both = signs_up(&db, [&link, &form, &guest.username], Some(&guest.token)).await;
    assert_eq!(both, Err(Failure::AccessChanged));
    assert_eq!(left(&db, &fresh).await, [0; 4]);
    assert_eq!(joins(&db, &guest, &link).await.unwrap()["joined"], true);
}

/// Two workspaces do not wait for each other, so only the table keeps a secret apart.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_secret_at_the_same_moment_in_two_workspaces_makes_one_link() {
    let (db, side) = tokio::join!(connect(), connect());
    let (one, other) = (Business::start(&db).await, Business::start(&db).await);
    let same = secret().unwrap();
    let mut held = Kept::new(&side, &one).await;
    sqlx::query!(
        "INSERT INTO invitations (workspace_id, role, secret_hash, invited_by, inviter,
            operation_id) VALUES ($1, 'viewer', $2, $3, $4, 'same')",
        one.workspace,
        digest(&same),
        one.owner.account,
        one.owner.membership,
    )
    .execute(held.turn.db())
    .await
    .unwrap();
    let who = &other.owner;
    let request = who.asks(json!({ "operation_id": "same", "secret": same, "role": "viewer" }));
    let (late, ()) = tokio::join!(
        invite(&db, request, &who.token, &who.context.workspace_id),
        async {
            sleep(Duration::from_millis(200)).await;
            held.turn.commit().await.unwrap();
        }
    );
    assert_eq!(late.err(), Some(Failure::OperationReused));
}
