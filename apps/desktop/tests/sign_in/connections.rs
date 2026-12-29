//! Which installation a connection is for, several of them, and forgetting one.

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use keyring_core::Entry;
use serde_json::json;
use snowblocks_desktop::{Address, Chosen, Host, HostError, Outcome};

use super::desk::{
    Desk, ID, OTHER, Step, approve, connected, desk, private, serve, slow_desk, status_of,
};

#[tokio::test]
async fn a_new_installation_at_the_same_address_receives_no_credential() {
    let desk = desk().await;
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    assert_eq!(desk.status(&desk.host).await, "claimed");
    desk.sends_nothing_private(HostError::Replaced).await;
    // One that is starting, or does not give a real ID, may still be the right one.
    *desk.instance.stalled.lock().expect("stalled") = true;
    desk.sends_nothing_private(HostError::Unavailable).await;
    *desk.instance.stalled.lock().expect("stalled") = false;
    "someone".clone_into(&mut desk.instance.id.lock().expect("id"));
    desk.sends_nothing_private(HostError::Unavailable).await;
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(matches!(
        desk.host.begin_sign_in(&desk.connection).await,
        Err(HostError::Replaced)
    ));

    // The original installation still recognizes this device.
    ID.clone_into(&mut desk.instance.id.lock().expect("id"));
    assert_eq!(desk.status(&desk.host).await, "signed_in");
}

#[tokio::test]
async fn an_instance_that_cannot_say_who_it_is_gets_nothing_and_ends_nothing() {
    let desk = desk().await;
    desk.signed_in().await;
    *desk.instance.stalled.lock().expect("stalled") = true;
    let before = desk.instance.credentials_sent();
    assert_eq!(desk.status(&desk.host).await, "needs_attention");
    desk.sends_nothing_private(HostError::Unavailable).await;
    assert_eq!(desk.instance.credentials_sent(), before);
    *desk.instance.stalled.lock().expect("stalled") = false;
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);

    // The same goes for a session that the vault will not hand over.
    let relaunched = Desk {
        host: desk.host(),
        instance: desk.instance.clone(),
        address: desk.address.clone(),
        connection: desk.connection.clone(),
        opened: desk.opened.clone(),
        store: desk.store.clone(),
        dir: desk.dir.join("relaunched"),
    };
    desk.lock_vault();
    relaunched
        .sends_nothing_private(HostError::Unavailable)
        .await;
}

#[tokio::test]
async fn addresses_must_be_loopback_or_https_and_answer_as_snowblocks() {
    let desk = desk().await;
    for invalid in [
        "",
        "http://user:private@127.0.0.1:3001",
        "https://example.test/path",
        "https://example.test?token=private",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "http://127.1:3001",
        "http://localhost:0",
        "http://[::1]:3001",
    ] {
        let error = desk.host.connect(invalid, None).await.expect_err(invalid);
        assert!(matches!(error, HostError::InvalidAddress), "{invalid}");
        assert!(!error.to_string().contains("private"));
    }
    for insecure in ["http://example.test", "http://192.168.1.4:3001"] {
        assert!(matches!(
            desk.host.connect(insecure, None).await,
            Err(HostError::InsecureAddress)
        ));
    }
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("port");
    let port = closed.local_addr().expect("address").port();
    drop(closed);
    assert!(matches!(
        desk.host.connect(&format!("127.0.0.1:{port}"), None).await,
        Err(HostError::Unreachable)
    ));
    let stranger = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("listen");
    let address = stranger.local_addr().expect("address").to_string();
    tokio::spawn(async move { axum::serve(stranger, Router::new()).await });
    assert!(matches!(
        desk.host.connect(&address, None).await,
        Err(HostError::NotSnowblocks)
    ));
    let known = desk.host.connections();
    assert_eq!(known.connections.len(), 1, "a failed attempt adds nothing");
    assert_eq!(known.current.as_deref(), Some(desk.connection.as_str()));
}

fn saved_list(desk: &Desk) -> String {
    std::fs::read_to_string(desk.dir.join("connections.json")).expect("saved list")
}

fn entry_at(desk: &Desk, address: &str) -> keyring_core::Result<String> {
    Entry::new_in_store(&desk.store, "test", &format!("{ID}@{address}"))
        .expect("entry")
        .get_password()
}

#[tokio::test]
async fn two_instances_each_keep_their_own_session_and_survive_a_relaunch() {
    let desk = desk().await;
    desk.signed_in().await;
    let (other, address) = serve(OTHER).await;
    let second = connected(desk.host.connect(&address, None).await).id;
    assert_ne!(second, desk.connection);
    assert_eq!(status_of(&desk.host, &second).await, "claimed");
    assert_eq!(private(&other), Vec::<String>::new());
    // Both work in any order, whichever is shown.
    desk.host.select(&second).expect("select");
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    let known = desk.host().connections();
    assert_eq!(known.current, Some(second.clone()));
    let ids: Vec<_> = known.connections.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, [desk.connection.as_str(), second.as_str()]);
    // Choosing one that is there already adds nothing.
    let again = connected(desk.host.connect(&address, None).await).id;
    assert_eq!(again, second);
    assert_eq!(desk.host.select("gone"), Err(HostError::Moved));
}

#[tokio::test]
async fn an_instance_at_another_address_gets_nothing_until_the_person_signs_in_there() {
    let desk = desk().await;
    desk.signed_in().await;
    // Anyone can present an ID.
    let (claims, address) = serve(ID).await;
    let chosen = desk.host.connect(&address, None).await.expect("ask");
    let Chosen::Known { connection, .. } = chosen else {
        panic!("nobody was asked");
    };
    assert_eq!(connection.id, desk.connection);
    assert_eq!(desk.host.connections().connections.len(), 1);
    assert_eq!(desk.status(&desk.host).await, "signed_in");

    // The person says that it moved. The session it had stays behind and ends there.
    let late = desk.connection.clone();
    let moved = connected(desk.host.connect(&address, Some(&late)).await);
    assert_ne!(moved.id, late);
    assert_eq!(status_of(&desk.host, &moved.id).await, "claimed");
    let work = desk.host.request(&late, "POST", "/api/workspaces", None);
    assert_eq!(work.await.err(), Some(HostError::Moved));
    let list = desk
        .host
        .request(&moved.id, "POST", "/api/workspaces", None);
    assert_eq!(list.await.err(), Some(HostError::Unavailable));
    assert_eq!(private(&claims), Vec::<String>::new());
    assert!(entry_at(&desk, &desk.address).is_err());
    tokio::time::timeout(Duration::from_secs(5), async {
        while !desk.instance.live().is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("the earlier session ends");
    assert_eq!(desk.host().connections().connections, [moved]);
}

#[tokio::test]
async fn a_new_address_has_to_serve_the_same_installation() {
    let desk = desk().await;
    desk.signed_in().await;
    let (stranger, address) = serve(OTHER).await;
    let moved = desk.host.connect(&address, Some(&desk.connection)).await;
    assert_eq!(moved, Err(HostError::Replaced));
    // Also when this device has a connection to that one. It must not open instead.
    let other = connected(desk.host.connect(&address, None).await);
    let moved = desk.host.connect(&address, Some(&desk.connection)).await;
    assert_eq!(moved, Err(HostError::Replaced));
    assert_eq!(
        connected(desk.host.connect(&address, Some(&other.id)).await),
        other
    );
    assert_eq!(private(&stranger), Vec::<String>::new());
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn a_new_installation_at_an_old_address_starts_as_another_connection() {
    let desk = desk().await;
    desk.signed_in().await;
    let early = desk.host.trust(&desk.connection, OTHER).await;
    assert_eq!(early, Err(HostError::Replaced), "it does not answer there");
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    // Connecting to a familiar address again is no consent.
    let same = connected(desk.host.connect(&desk.address, None).await);
    assert_eq!(same.id, desk.connection);
    desk.sends_nothing_private(HostError::Replaced).await;

    let next = desk
        .host
        .trust(&desk.connection, OTHER)
        .await
        .expect("trust");
    assert_ne!(next.id, desk.connection);
    assert_eq!(status_of(&desk.host, &next.id).await, "claimed");
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, [next]);
}

#[tokio::test]
async fn forgetting_ends_the_session_and_leaves_nothing_here() {
    let desk = desk().await;
    desk.signed_in().await;
    let other = desk.host();
    assert_eq!(desk.status(&other).await, "signed_in");
    assert!(
        desk.host
            .forget(&desk.connection)
            .await
            .expect("forget")
            .ended
    );
    assert_eq!(desk.instance.live(), Vec::<String>::new());
    assert!(entry_at(&desk, &desk.address).is_err());
    assert!(!saved_list(&desk).contains(&desk.address));
    // Another run of the app still has the session in memory, and may not use it.
    let before = desk.instance.paths().len();
    let late = other.request(&desk.connection, "POST", "/api/workspaces", None);
    assert_eq!(late.await.err(), Some(HostError::Moved));
    assert_eq!(desk.instance.paths().len(), before);
    assert_eq!(other.connections().connections, []);
    // Coming back starts with signing in.
    let back = connected(desk.host.connect(&desk.address, None).await);
    assert_eq!(status_of(&desk.host, &back.id).await, "claimed");
}

#[tokio::test]
async fn forgetting_works_when_nobody_answers_and_says_what_is_left() {
    let desk = desk().await;
    desk.signed_in().await;
    // Another installation answers there, which must not see the session.
    OTHER.clone_into(&mut desk.instance.id.lock().expect("id"));
    let before = desk.instance.credentials_sent();
    assert!(
        !desk
            .host
            .forget(&desk.connection)
            .await
            .expect("forget")
            .ended
    );
    assert_eq!(desk.instance.credentials_sent(), before);
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, []);
}

#[tokio::test]
async fn a_vault_that_keeps_the_session_keeps_the_connection() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    let keep = |on| vault.keeps.store(on, std::sync::atomic::Ordering::Relaxed);
    keep(true);
    let stuck = desk.host.forget(&desk.connection).await;
    assert_eq!(stuck, Err(HostError::Storage));
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    keep(false);
    desk.host.forget(&desk.connection).await.expect("again");
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.host().connections().connections, []);
}

#[tokio::test]
async fn a_sign_in_that_ends_after_its_connection_leaves_no_session() {
    let desk = Arc::new(desk().await);
    let reply = desk.instance.delay("/api/client-authorization/exchange");
    desk.host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let approved = approve(&desk);
    reply.reached().await;
    // Forgotten in another run of the app, which knows nothing of this sign-in.
    desk.host().forget(&desk.connection).await.expect("forget");
    reply.open.notify_one();
    let (_, location) = approved.await.expect("answer page");
    assert!(!location.ends_with("?result=connected"), "{location}");
    assert!(entry_at(&desk, &desk.address).is_err());
    assert_eq!(desk.instance.live(), Vec::<String>::new());
}

#[tokio::test]
async fn forgetting_ends_a_sign_in_that_is_waiting_for_its_answer() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(&desk.connection).await;
    let started = started.expect("start");
    desk.host.forget(&desk.connection).await.expect("forget");
    let ending = desk.host.finish_sign_in(&started.id);
    let outcome = tokio::time::timeout(Duration::from_secs(1), ending).await;
    assert_eq!(outcome.expect("an answer"), Outcome::Cancelled);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_session_that_another_run_saves_while_its_connection_goes_is_removed_too() {
    let desk = desk().await;
    desk.signed_in().await;
    // Changing the list waits for this, as for another run that changes it.
    let list = std::fs::File::create(desk.dir.join("connections.lock")).expect("lock file");
    list.lock().expect("lock");
    let forgetting = tokio::spawn({
        let (host, connection) = (desk.host.clone(), desk.connection.clone());
        async move { host.forget(&connection).await }
    });
    tokio::time::timeout(Duration::from_secs(5), async {
        while entry_at(&desk, &desk.address).is_ok() {
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    })
    .await
    .expect("the session is taken first");
    Entry::new_in_store(&desk.store, "test", &format!("{ID}@{}", desk.address))
        .expect("entry")
        .set_password("later")
        .expect("save");
    list.unlock().expect("unlock");
    forgetting.await.expect("task").expect("forget");
    assert!(entry_at(&desk, &desk.address).is_err());
}

#[tokio::test]
async fn a_request_that_waited_for_the_vault_stays_here_once_its_connection_is_gone() {
    let (desk, vault) = slow_desk().await;
    desk.signed_in().await;
    let host = desk.host();
    vault.at(Step::Read);
    let waiting = tokio::spawn({
        let (host, connection) = (host.clone(), desk.connection.clone());
        async move {
            host.request(&connection, "POST", "/api/workspaces", None)
                .await
        }
    });
    vault.reached().await;
    let before = desk.instance.credentials_sent();
    let list = desk.dir.join("connections.json");
    std::fs::write(list, r#"{"connections":[],"current":null}"#).expect("forgotten elsewhere");
    vault.resume();
    let reply = waiting.await.expect("request");
    assert_eq!(reply.err(), Some(HostError::Moved));
    assert_eq!(desk.instance.credentials_sent(), before);
}

#[tokio::test]
async fn the_connection_of_an_earlier_version_goes_on_without_a_new_sign_in() {
    let desk = desk().await;
    desk.signed_in().await;
    std::fs::remove_file(desk.dir.join("connections.json")).expect("remove");
    let earlier = desk.dir.join("connection.json");
    std::fs::write(&earlier, json!({ "address": desk.address }).to_string()).expect("write");
    let host = desk.host();
    let known = host.connections();
    let [adopted] = known.connections.as_slice() else {
        panic!("{known:?}");
    };
    assert_eq!(known.current.as_ref(), Some(&adopted.id));
    assert_eq!(adopted.address.to_string(), desk.address);
    assert!(!earlier.exists(), "forgetting must be able to remove it");
    // Until it is settled which installation it is for, no session leaves.
    let before = desk.instance.credentials_sent();
    assert_eq!(status_of(&host, &adopted.id).await, "claimed");
    assert_eq!(desk.instance.credentials_sent(), before);
    host.trust(&adopted.id, ID).await.expect("trust");
    assert_eq!(status_of(&host, &adopted.id).await, "signed_in");
    assert_eq!(
        status_of(&desk.host(), &adopted.id).await,
        "signed_in",
        "the next start knows it too"
    );
    assert_eq!(host.trust(&adopted.id, "x").await, Err(HostError::Blocked));
}

#[tokio::test]
async fn forgetting_what_an_earlier_version_left_claims_nothing_about_its_session() {
    let desk = desk().await;
    desk.signed_in().await;
    std::fs::remove_file(desk.dir.join("connections.json")).expect("remove");
    let earlier = desk.dir.join("connection.json");
    std::fs::write(&earlier, json!({ "address": desk.address }).to_string()).expect("write");
    let host = desk.host();
    let adopted = host.connections().current.expect("adopted");
    let before = desk.instance.credentials_sent();
    // Nobody confirmed whose session that is, so it goes nowhere, and may still be open.
    assert!(!host.forget(&adopted).await.expect("forget").ended);
    assert_eq!(desk.instance.credentials_sent(), before);
    assert_eq!(desk.instance.live().len(), 1);
    assert_eq!(host.connections().connections, []);
}

#[tokio::test]
async fn a_target_from_the_environment_is_for_this_run_only() {
    let desk = desk().await;
    let (_, address) = serve(OTHER).await;
    let start = |address: &str| {
        let preset = Address::parse(address).expect("address");
        Host::new(desk.store.clone(), "test", &desk.dir, Some(preset), |_| {
            Ok(())
        })
        .expect("host")
    };
    let host = start(&address);
    let known = host.connections();
    assert_eq!(known.connections.len(), 2);
    assert_eq!(known.current, Some(known.connections[1].id.clone()));
    let target = known.current.expect("target");
    host.trust(&target, OTHER).await.expect("trust");
    host.select(&target).expect("select");
    assert!(!saved_list(&desk).contains(&address));
    // One that is saved already is used as it is.
    let same = start(&desk.address).connections();
    assert_eq!(same.connections.len(), 1);
    assert_eq!(same.current.as_ref(), Some(&desk.connection));
}

#[tokio::test]
async fn an_instance_that_is_starting_can_be_connected_to_later() {
    let desk = desk().await;
    let (starting, address) = serve(OTHER).await;
    *starting.stalled.lock().expect("stalled") = true;
    let early = desk.host.connect(&address, None).await;
    assert_eq!(early, Err(HostError::NotReady));
    *starting.stalled.lock().expect("stalled") = false;
    connected(desk.host.connect(&address, None).await);
}

/// Two runs of the app change the list at the same time.
#[tokio::test(flavor = "multi_thread")]
async fn two_runs_of_the_app_lose_none_of_each_others_connections() {
    let desk = desk().await;
    let runs = [desk.host(), desk.host()];
    let mut adding = Vec::new();
    for at in 0..12_usize {
        let id = format!("0f1c3a52-6f5e-4c38-9f43-{at:012x}");
        let (_, address) = serve(&id).await;
        let host = runs[at % 2].clone();
        adding.push(tokio::spawn(async move {
            connected(host.connect(&address, None).await);
        }));
    }
    for one in adding {
        one.await.expect("added");
    }
    assert_eq!(desk.host().connections().connections.len(), 13);
}
