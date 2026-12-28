//! A team that changes all at once: people join, leave, are removed, hand over, invite and end
//! invitations in two workspaces, while they save contacts and companies, sign out and change passwords.
//!
//! A write that takes its locks in another order shows here. PostgreSQL ends one of two that
//! wait for each other, and that request answers `Unavailable`, which nothing else here does.
use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::Mutex as Tally;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::time::Duration;

use serde_json::json;
use tokio::sync::Mutex;
use tokio::task::JoinSet;
use tokio::time::{Instant, sleep};
use uuid::Uuid;

use super::race::records::{Order, Shared, shared};
use super::{Business, Guest, Person, add, connect, context, sign_in, team};
use crate::platform::{Database, Failure, Role, Write, secret};
use crate::records::Unsaved;
use crate::workspaces::{
    accept, change_role, delete, invite, leave, remove, replace, revoke, transfer,
};

/// Each works from two devices.
const PEOPLE: usize = 7;
/// From this number on the dice say to invite someone.
const INVITE: usize = 13;
const TIME: Duration = Duration::from_millis(3500);
/// A busy computer gets until then to do each of these things more than `OFTEN` times.
const LIMIT: Duration = Duration::from_secs(40);
const ACTIONS: usize = 11;
const OFTEN: usize = 5;

/// Numbers that look random and are the same in each run. What they meet is not.
struct Dice(u64);
impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % sides
    }
    fn one<'a, T>(&mut self, of: &'a [T]) -> Option<&'a T> {
        (!of.is_empty()).then(|| &of[self.roll(of.len())])
    }
}

struct Link {
    id: String,
    secret: String,
}

/// Those that are probably still open.
fn recent(links: &[Link]) -> &[Link] {
    &links[links.len().saturating_sub(4)..]
}

struct Place {
    business: Business,
    shared: Shared,
    links: Mutex<Vec<Link>>,
}

struct Member {
    id: Uuid,
    account: Uuid,
    role: Role,
}

async fn members(db: &Database, workspace: Uuid) -> Vec<Member> {
    sqlx::query_as!(
        Member,
        r#"SELECT id, account_id AS account, role AS "role: Role" FROM memberships
        WHERE workspace_id = $1"#,
        workspace,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap()
}

/// What someone does next, and how that ended.
async fn act(
    db: &Database,
    side: &Database,
    place: &Place,
    who: &Guest,
    dice: &mut Dice,
) -> (&'static str, Result<(), Failure>) {
    let workspace = place.business.workspace;
    let team = members(side, workspace).await;
    let id = secret().unwrap();
    let actor = json!({
        "instance_id": db.id().unwrap(), "account_id": who.account.to_string(),
    });
    let Some(own) = team.iter().find(|member| member.account == who.account) else {
        // Two people often choose the same one.
        let link = {
            let links = place.links.lock().await;
            dice.one(recent(&links)).map(|link| link.secret.clone())
        };
        let request = json!({ "actor": actor, "secret": link.unwrap_or(id) });
        let request = serde_json::from_value(request).unwrap();
        let joined = accept(db, &request, &who.token).await.map(drop);
        if joined.is_err() {
            // There may be no link for a moment, and asking faster makes none.
            sleep(Duration::from_millis(5)).await;
        }
        return ("join", joined);
    };
    let me = Person {
        account: who.account,
        membership: own.id,
        token: who.token.clone(),
        context: context(db.id().unwrap(), who.account, workspace, own.id),
    };
    let (token, at) = (&*me.token, &*me.context.workspace_id);
    let other = dice.one(&team).unwrap();
    let (other, from) = (other.id.to_string(), other.role.name());
    let link = {
        let links = place.links.lock().await;
        dice.one(recent(&links))
            .map_or_else(|| id.clone(), |link| link.id.clone())
    };
    // A small team invites, or soon there would be nobody left.
    let chance = if own.role.manages() && team.len() < 5 && dice.roll(2) == 0 {
        INVITE
    } else {
        dice.roll(19)
    };
    match chance {
        0 => ("leave", {
            let request = me.asks(json!({ "operation_id": id }));
            leave(db, request, token, at).await
        }),
        1..=3 => ("transfer", {
            // Sent twice at once, as after a lost answer.
            let request =
                || me.asks(json!({ "operation_id": id, "membership_id": other, "from": from }));
            let (one, two) = tokio::join!(
                transfer(db, request(), token, at),
                transfer(side, request(), token, at),
            );
            if one == Err(Failure::Unavailable) {
                one
            } else {
                two
            }
        }),
        4 => ("remove", {
            let request = me.asks(json!({ "membership_id": other }));
            remove(db, request, token, at).await
        }),
        5 | 6 => ("change role", {
            let to = ["admin", "editor", "viewer"][dice.roll(3)];
            let request = me.asks(json!({ "membership_id": other, "from": from, "to": to }));
            change_role(db, request, token, at).await
        }),
        7 | 8 => ("revoke", {
            let request = me.asks(json!({ "invitation_id": link }));
            revoke(db, request, token, at).await
        }),
        9 | 10 => ("add a block", add(db, &me, &id).await.map(drop)),
        16.. => ("save contacts", {
            let order = Order::next(side, workspace, &place.shared, dice.roll(1000), id).await;
            save(db, &me, &order).await
        }),
        _ => {
            let (what, made) = if chance >= INVITE {
                let role = ["editor", "admin"][dice.roll(2)];
                let request = json!({ "operation_id": id, "secret": id, "role": role });
                ("invite", invite(db, me.asks(request), token, at).await)
            } else {
                let request = json!({ "operation_id": id, "secret": id, "invitation_id": link });
                ("replace", replace(db, me.asks(request), token, at).await)
            };
            let made = made.map(|made| serde_json::to_value(made).unwrap());
            if let Ok(made) = &made {
                let link = Link {
                    id: made["invitation_id"].as_str().unwrap().to_owned(),
                    secret: id,
                };
                place.links.lock().await.push(link);
            }
            (what, made.map(drop))
        }
    }
}

/// Save contacts that others change as well. That it does not fit is an answer.
async fn save(db: &Database, who: &Person, order: &Order) -> Result<(), Failure> {
    match order.send(db, who).await {
        Err(Unsaved::Failed(failure)) => Err(failure),
        Ok(_) | Err(Unsaved::Refused(_)) => Ok(()),
    }
}

/// Change the password, which ends every session. The person signs in again at once.
async fn change_password(db: &Database, who: &Guest) -> Result<(), Failure> {
    let mut write = Write::begin(db).await?;
    sqlx::query!(
        "UPDATE accounts SET password_hash = 'none' WHERE id = $1",
        who.account
    )
    .execute(write.db())
    .await?;
    sqlx::query!("DELETE FROM sessions WHERE account_id = $1", who.account)
        .execute(write.db())
        .await?;
    write.commit().await?;
    sign_in(db, who.account, &who.token).await;
    Ok(())
}

struct Race {
    places: [Place; 2],
    stop: AtomicBool,
    /// How often each thing was done until now.
    done: Tally<BTreeMap<&'static str, usize>>,
}

impl Race {
    /// All of them happened, and most of them often.
    fn is_enough(&self) -> bool {
        let done = self.done.lock().unwrap();
        done.len() == ACTIONS && done.values().all(|times| *times > OFTEN)
    }
}

/// One device, which does one thing after another.
async fn take_part(
    race: Arc<Race>,
    db: Database,
    side: Database,
    who: Arc<Guest>,
    mut dice: Dice,
) -> Vec<(&'static str, Result<(), Failure>)> {
    let mut told = Vec::new();
    while !race.stop.load(Relaxed) {
        let (what, answer) = if dice.roll(40) == 0 {
            ("change the password", change_password(&db, &who).await)
        } else {
            let place = &race.places[dice.roll(2)];
            act(&db, &side, place, &who, &mut dice).await
        };
        if answer.is_ok() {
            *race.done.lock().unwrap().entry(what).or_default() += 1;
        }
        told.push((what, answer));
    }
    told
}

/// Look again and again whether each workspace has its one Owner.
async fn watch(db: Database, race: Arc<Race>) -> usize {
    let mut looks = 0;
    while !race.stop.load(Relaxed) {
        for place in &race.places {
            let team = members(&db, place.business.workspace).await;
            let owners = team.iter().filter(|member| member.role == Role::Owner);
            assert_eq!(owners.count(), 1);
            looks += 1;
        }
        sleep(Duration::from_millis(1)).await;
    }
    looks
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_team_that_changes_all_at_once_has_one_owner_and_nobody_waits_for_good() {
    let (one, two, side) = tokio::join!(connect(), connect(), connect());
    let mut people = Vec::new();
    for _ in 0..PEOPLE {
        people.push(Arc::new(Guest::arrive(&side).await));
    }
    let mut places = Vec::new();
    for _ in 0..2 {
        let business = Business::start(&side).await;
        // Everyone belongs to both at first. The first of them takes over from the Owner, and
        // the two that were there go, because they do nothing.
        for (at, person) in people.iter().enumerate() {
            sqlx::query!(
                "INSERT INTO memberships (workspace_id, account_id, role) VALUES ($1, $2, $3)",
                business.workspace,
                person.account,
                if at < 3 { "admin" } else { "editor" },
            )
            .execute(side.pool().unwrap())
            .await
            .unwrap();
        }
        let team = members(&side, business.workspace).await;
        let first = team
            .iter()
            .find(|m| m.account == people[0].account)
            .unwrap();
        let (owner, to) = (&business.owner, first.id.to_string());
        let shared = shared(&side, owner).await;
        let request =
            owner.asks(json!({ "operation_id": "first", "membership_id": to, "from": "admin" }));
        transfer(&side, request, &owner.token, &owner.context.workspace_id)
            .await
            .unwrap();
        sqlx::query!(
            "DELETE FROM memberships WHERE id IN ($1, $2)",
            owner.membership,
            business.admin.membership,
        )
        .execute(side.pool().unwrap())
        .await
        .unwrap();
        places.push(Place {
            shared,
            business,
            links: Mutex::default(),
        });
    }
    let Ok(places) = <[Place; 2]>::try_from(places) else {
        panic!("There are two");
    };
    let race = Arc::new(Race {
        places,
        stop: AtomicBool::new(false),
        done: Tally::default(),
    });

    let mut devices = JoinSet::new();
    for device in 0..PEOPLE * 2 {
        let who = people[device % PEOPLE].clone();
        let db = [&one, &two][device % 2].clone();
        let dice = Dice(device as u64 * 7919 + 1);
        devices.spawn(take_part(race.clone(), db, side.clone(), who, dice));
    }
    let watching = tokio::spawn(watch(side.clone(), race.clone()));
    let start = Instant::now();
    while start.elapsed() < TIME || (!race.is_enough() && start.elapsed() < LIMIT) {
        sleep(Duration::from_millis(20)).await;
    }
    race.stop.store(true, Relaxed);
    let told: Vec<_> = devices.join_all().await.into_iter().flatten().collect();
    assert!(watching.await.unwrap() > 100);

    let mut count: BTreeMap<_, [usize; 3]> = BTreeMap::new();
    for (what, answer) in &told {
        let [done, refused, unknown] = count.entry(*what).or_default();
        match answer {
            Ok(()) => *done += 1,
            Err(Failure::Unavailable) => *unknown += 1,
            Err(_) => *refused += 1,
        }
    }
    println!("done, refused, unknown: {count:#?}");
    assert!(
        count.values().all(|[_, _, unknown]| *unknown == 0),
        "{count:?}"
    );
    assert!(race.is_enough(), "{count:?}");

    for place in &race.places {
        // Each link let in one person at most, once.
        let twice = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM (SELECT FROM invitations
                WHERE workspace_id = $1 AND ended = 'accepted'
                GROUP BY membership_id HAVING count(*) > 1) twice"#,
            place.business.workspace,
        )
        .fetch_one(side.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(twice, 0);
    }
}

/// Whoever deletes a workspace meets everything else that can happen in it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_workspace_that_is_deleted_goes_whole_whatever_else_happens() {
    let (db, side) = tokio::join!(connect(), connect());
    let mut deleted = 0;
    for round in 0..40 {
        let business = Business::start(&side).await;
        let Business { owner, admin, .. } = &business;
        let at = &*owner.context.workspace_id;
        let guest = Guest::arrive(&side).await;
        let link = secret().unwrap();
        let request = json!({ "operation_id": link, "secret": link, "role": "editor" });
        invite(&side, owner.asks(request), &owner.token, at)
            .await
            .unwrap();
        let actor = json!({
            "instance_id": db.id().unwrap(), "account_id": guest.account.to_string(),
        });
        let joining = serde_json::from_value(json!({ "actor": actor, "secret": link })).unwrap();
        let late = Duration::from_micros(round * 100);
        let shared = shared(&side, owner).await;
        let mut orders = Vec::new();
        for at in 0..8 {
            let id = format!("save-{at}");
            orders.push(Order::next(&side, business.workspace, &shared, at, id).await);
        }
        let (erased, handed, left, joined, added, saved) = tokio::join!(
            async {
                sleep(late).await;
                let request = owner.asks(json!({ "operation_id": "delete" }));
                delete(&db, request, &owner.token, at).await
            },
            async {
                sleep(Duration::from_micros(1500)).await;
                let to = &admin.context.membership_id;
                let request =
                    json!({ "operation_id": "hand", "membership_id": to, "from": "admin" });
                transfer(&side, owner.asks(request), &owner.token, at).await
            },
            async {
                // Half of the time after the transfer, which then has someone to go to.
                sleep(Duration::from_micros(round % 2 * 4000)).await;
                let request = admin.asks(json!({ "operation_id": "leave" }));
                leave(&side, request, &admin.token, at).await
            },
            async { accept(&db, &joining, &guest.token).await.map(drop) },
            async { add(&side, admin, "block").await.map(drop) },
            async {
                // One after another, so that some are on their way when it goes.
                for order in &orders {
                    save(&side, admin, order).await?;
                }
                Ok(())
            },
        );
        for answer in [&handed, &left, &joined, &added, &erased, &saved] {
            assert_ne!(answer, &Err(Failure::Unavailable), "Round {round}");
        }
        let team = team(&side, &business).await;
        let owners = team.iter().filter(|(_, role)| role == "owner").count();
        assert_eq!(
            owners,
            usize::from(erased.is_err()),
            "Round {round}: {team:?}"
        );
        assert!(erased.is_err() || team.is_empty());
        let kept = sqlx::query_scalar!(
            r#"SELECT count(*) AS "count!" FROM contacts WHERE workspace_id = $1"#,
            business.workspace,
        )
        .fetch_one(side.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(kept == 0, erased.is_ok(), "Round {round}: {kept} contacts");
        deleted += usize::from(erased.is_ok());
    }
    println!("{deleted} of 40 deleted");
    // The transfer came first in some rounds, and then the former Owner cannot delete it.
    assert!((5..40).contains(&deleted), "{deleted}");
}
