//! Signing in through the browser, and which session is kept or ended by it.

use snowblocks_desktop::Outcome;

use super::desk::{Desk, ID, OTHER, TOKEN, desk};

#[tokio::test]
async fn browser_approval_signs_in_and_survives_relaunch_without_exposing_the_credential() {
    let desk = desk().await;
    assert_eq!(desk.status(&desk.host).await, "claimed");
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");

    // The browser link carries public values only.
    let link = desk.link();
    assert_eq!(link.origin().ascii_serialization(), "http://127.0.0.1:5173");
    assert_eq!(link.path(), "/authorize");
    let mut names: Vec<_> = link.query_pairs().map(|(k, _)| k.into_owned()).collect();
    names.sort();
    assert_eq!(names, ["challenge", "instance", "port", "state"]);
    let challenge = desk.param("challenge");
    assert_eq!(
        started.check.replace(' ', "").to_lowercase(),
        challenge[..8]
    );

    let (status, location) = desk.back(&[]).await;
    assert_eq!(status, 303);
    assert_eq!(location, "http://127.0.0.1:5173/authorize?result=connected");
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    assert_eq!(desk.back(&[]).await.0, 0, "the listener must close");

    let seen = desk.instance.seen.lock().expect("requests").clone();
    let exchange = seen
        .iter()
        .find(|(path, ..)| path.ends_with("/exchange"))
        .expect("exchange");
    let verifier = exchange.2["verifier"].as_str().expect("verifier");
    assert!(!link.as_str().contains(verifier));
    assert_eq!(exchange.2["port"].to_string(), desk.param("port"));
    assert_eq!(exchange.2["instance_id"], ID);

    assert_eq!(desk.status(&desk.host).await, "signed_in");
    let relaunched = desk.host();
    let known = relaunched.connections();
    assert_eq!(known.current.as_deref(), Some(desk.connection.as_str()));
    assert_eq!(known.connections[0].address.to_string(), desk.address);
    assert_eq!(desk.status(&relaunched).await, "signed_in");
    let saved = std::fs::read_to_string(desk.dir.join("connections.json")).expect("saved list");
    assert!(!saved.contains(TOKEN));
}

#[tokio::test]
async fn forged_and_repeated_callbacks_change_nothing() {
    let desk = desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    for changes in [
        [("state", "wrong")],
        [("state", "")],
        [("instance", OTHER)],
        [("instance", "")],
        [("code", "")],
    ] {
        assert_eq!(desk.back(&changes).await.0, 400, "{changes:?}");
    }
    assert!(!desk.instance.paths().iter().any(|p| p.contains("exchange")));
    let (first, second) = tokio::join!(desk.back(&[]), desk.back(&[]));
    let accepted = [first.0, second.0].iter().filter(|s| **s == 303).count();
    assert_eq!(accepted, 1);
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    let exchanges = desk.instance.paths();
    assert_eq!(
        exchanges.iter().filter(|p| p.contains("exchange")).count(),
        1
    );
}

#[tokio::test]
async fn a_person_can_decline_cancel_and_try_again() {
    let desk = desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    let (status, location) = desk.back(&[("code", ""), ("error", "access_denied")]).await;
    assert_eq!(
        (status, location.ends_with("?result=cancelled")),
        (303, true)
    );
    assert_eq!(desk.host.finish_sign_in(&started.id).await, Outcome::Denied);

    let cancelled = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start again");
    desk.host.cancel_sign_in(&cancelled.id);
    assert_eq!(
        desk.host.finish_sign_in(&cancelled.id).await,
        Outcome::Cancelled
    );
    assert_eq!(desk.back(&[]).await.0, 0);

    // A new attempt retires the previous one and its link.
    let old = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("old");
    let old_state = desk.param("state");
    let current = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("current");
    assert_ne!(old_state, desk.param("state"));
    assert_eq!(desk.host.finish_sign_in(&old.id).await, Outcome::Cancelled);
    desk.host.reopen_sign_in(&current.id).await.expect("reopen");
    assert_eq!(desk.back(&[("state", &old_state)]).await.0, 400);
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        desk.host.finish_sign_in(&current.id).await,
        Outcome::Connected
    );
}

#[tokio::test]
async fn ending_the_session_forgets_the_credential() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.host
        .request(
            &desk.connection,
            "POST",
            "/api/sessions/revoke",
            Some("{}".into()),
        )
        .await
        .expect("sign out");
    assert_eq!(desk.status(&desk.host).await, "claimed");
    assert_eq!(desk.status(&desk.host()).await, "claimed");

    // Revoked from another device: explain once, then forget.
    desk.signed_in().await;
    desk.instance.end_all();
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.status(&desk.host()).await, "claimed");
}

#[tokio::test]
async fn an_unprotected_credential_is_revoked_instead_of_kept() {
    let desk = desk().await;
    let started = desk
        .host
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    desk.lock_vault();
    let (status, location) = desk.back(&[]).await;
    assert_eq!((status, location.ends_with("?result=failed")), (303, true));
    assert_eq!(
        desk.host.finish_sign_in(&started.id).await,
        Outcome::Storage
    );
    assert!(
        desk.instance
            .paths()
            .contains(&"/api/sessions/revoke".into())
    );
    assert_eq!(desk.status(&desk.host).await, "claimed");
}

#[tokio::test]
async fn a_lost_answer_to_the_exchange_leaves_no_session_behind() {
    let desk = desk().await;
    let sign_in = || async {
        let started = desk
            .host
            .begin_sign_in(&desk.connection)
            .await
            .expect("start");
        let (_, location) = desk.back(&[]).await;
        (desk.host.finish_sign_in(&started.id).await, location)
    };
    let asked = |desk: &Desk| {
        let seen = desk.instance.seen.lock().expect("requests").clone();
        let asked = seen.iter().filter(|(path, ..)| path.ends_with("/exchange"));
        asked.map(|(.., body)| body.clone()).collect::<Vec<_>>()
    };

    // The session was issued, and the app never heard of it.
    *desk.instance.lost.lock().expect("lost") = (0, 1);
    let (outcome, location) = sign_in().await;
    assert_eq!(outcome, Outcome::Failed);
    assert!(location.ends_with("?result=failed"));
    assert_eq!(desk.instance.live(), Vec::<String>::new());
    let requests = asked(&desk);
    assert_eq!(requests.len(), 2, "asked once more, and only once");
    assert_eq!(requests[0], requests[1]);
    assert_eq!(desk.statuses().await, ["claimed", "claimed"]);

    // The question itself was lost, so asking again signs the person in.
    *desk.instance.lost.lock().expect("lost") = (1, 0);
    assert_eq!(sign_in().await.0, Outcome::Connected);
    assert_eq!(desk.instance.live(), [format!("{TOKEN}-2")]);

    // Nothing answers. The app stops asking.
    *desk.instance.lost.lock().expect("lost") = (9, 0);
    assert_eq!(sign_in().await.0, Outcome::Failed);
    assert_eq!(asked(&desk).len(), 6);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn another_run_of_the_app_keeps_the_newer_session_it_saved() {
    let desk = desk().await;
    desk.signed_in().await;
    // This run remembers the first session while another one replaces it.
    let other = desk.host();
    let started = other.begin_sign_in(&desk.connection).await.expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(other.finish_sign_in(&started.id).await, Outcome::Connected);
    let second = format!("{TOKEN}-2");
    desk.only_live(&second).await;
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.entry().get_password().expect("saved"), second);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);

    // Signing in here ends the session that was saved, whoever saved it.
    let started = other.begin_sign_in(&desk.connection).await.expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(other.finish_sign_in(&started.id).await, Outcome::Connected);
    desk.only_live(&format!("{TOKEN}-3")).await;
    desk.signed_in().await;
    desk.only_live(&format!("{TOKEN}-4")).await;
}

#[tokio::test]
async fn a_session_kept_by_a_locked_vault_ends_when_the_next_one_replaces_it() {
    let desk = desk().await;
    desk.signed_in().await;
    let relaunched = desk.host();
    desk.lock_vault();
    assert_eq!(desk.status(&relaunched).await, "claimed");
    let started = relaunched
        .begin_sign_in(&desk.connection)
        .await
        .expect("start");
    assert_eq!(desk.back(&[]).await.0, 303);
    assert_eq!(
        relaunched.finish_sign_in(&started.id).await,
        Outcome::Connected
    );
    desk.only_live(&format!("{TOKEN}-2")).await;
}

#[tokio::test]
async fn an_ended_session_the_vault_will_not_remove_is_not_used_again() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.instance.end_all();
    desk.lock_vault();
    assert_eq!(desk.status(&desk.host).await, "session_ended");
    assert_eq!(desk.status(&desk.host).await, "claimed");
}

#[tokio::test]
async fn signing_in_again_ends_the_session_it_replaces() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.signed_in().await;
    desk.only_live(&format!("{TOKEN}-2")).await;
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}
