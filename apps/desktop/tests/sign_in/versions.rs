//! An app and a server of different versions.

use serde_json::json;
use snowblocks_desktop::{Forgotten, HostError, Outcome};
use snowblocks_local::levels::{API_LEVEL, Added, Client};

use super::desk::{OTHER, desk, private, serve, status_of};

/// A server that accepts only clients from this level on is too new for the app of today.
const BEYOND: u32 = API_LEVEL + 1;

/// An app of tomorrow, one level above the server of today.
const TOMORROW: Client = Client {
    level: API_LEVEL + 1,
    oldest_server: API_LEVEL,
    added: &[
        Added {
            path: "/api/workspaces/{workspace_id}/leave",
            field: None,
            level: API_LEVEL + 1,
        },
        Added {
            path: "/api/workspaces/{workspace_id}/blocks/edit",
            field: Some("glyph"),
            level: API_LEVEL + 1,
        },
    ],
};

#[tokio::test]
async fn a_newer_and_an_older_server_inside_the_range_work_as_before() {
    let desk = desk().await;
    desk.signed_in().await;
    desk.instance.update(9, 1);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
    let tomorrow = desk.host().for_client(&TOMORROW);
    desk.instance.update(API_LEVEL, 1);
    assert_eq!(status_of(&tomorrow, &desk.connection).await, "signed_in");
}

#[tokio::test]
async fn an_app_and_a_server_that_do_not_fit_stop_before_a_sign_in() {
    for (api_level, oldest_client, why) in [
        (9, BEYOND, HostError::ClientTooOld),
        (0, 0, HostError::ServerTooOld),
    ] {
        let desk = desk().await;
        desk.instance.update(api_level, oldest_client);
        let (other, address) = serve(OTHER).await;
        other.update(api_level, oldest_client);
        assert_eq!(desk.host.connect(&address, None).await, Err(why));
        assert_eq!(desk.host.connections().connections.len(), 1);
        let begun = desk.host.begin_sign_in(&desk.connection).await;
        assert_eq!(begun.err(), Some(why));
        let shown = desk.host.open_instance(&desk.connection).await;
        assert_eq!(shown.err(), Some(why));
        assert_eq!(*desk.opened.lock().expect("opened"), Vec::<String>::new());
        assert_eq!(private(&desk.instance), Vec::<String>::new());
        assert_eq!(private(&other), Vec::<String>::new());
    }
    // One from before the levels says nothing about them.
    let desk = desk().await;
    *desk.instance.levels.lock().expect("levels") = Some(json!({"status":"ok"}));
    let begun = desk.host.begin_sign_in(&desk.connection).await;
    assert_eq!(begun.err(), Some(HostError::ServerTooOld));
}

#[tokio::test]
async fn a_server_that_is_updated_while_the_app_is_connected_gets_nothing_more() {
    let desk = desk().await;
    desk.signed_in().await;
    assert_eq!(desk.status(&desk.host).await, "signed_in");
    for (api_level, oldest_client, why) in [
        (9, BEYOND, HostError::ClientTooOld),
        (0, 0, HostError::ServerTooOld),
    ] {
        desk.instance.update(api_level, oldest_client);
        let before = desk.instance.credentials_sent();
        desk.sends_nothing_private(why).await;
        // The page asks for these first, and learns it from the same answer.
        for path in ["/api/health", "/api/readiness"] {
            let reply = desk.host.request(&desk.connection, "GET", path, None).await;
            assert_eq!(reply.err(), Some(why), "{path}");
        }
        assert_eq!(desk.instance.credentials_sent(), before);
    }
    // Nobody signed out, so whoever updates goes on where they were.
    desk.instance.update(API_LEVEL + 1, 1);
    assert_eq!(desk.statuses().await, ["signed_in", "signed_in"]);
}

#[tokio::test]
async fn an_update_in_the_middle_of_a_sign_in_or_a_farewell_sends_no_secret() {
    let desk = desk().await;
    let started = desk.host.begin_sign_in(&desk.connection).await;
    let started = started.expect("start");
    desk.instance.update(9, BEYOND);
    assert_eq!(desk.back(&[]).await.0, 303);
    let outcome = desk.host.finish_sign_in(&started.id).await;
    assert_eq!(outcome, Outcome::Failed);
    let asked = desk.instance.paths();
    assert!(!asked.iter().any(|path| path.ends_with("/exchange")));

    desk.instance.update(API_LEVEL, 1);
    desk.signed_in().await;
    desk.instance.update(9, BEYOND);
    let before = desk.instance.credentials_sent();
    let forgotten = desk.host.forget(&desk.connection).await;
    assert_eq!(forgotten, Ok(Forgotten { ended: false }));
    assert_eq!(desk.instance.credentials_sent(), before);
}

#[tokio::test]
async fn on_an_older_server_only_what_it_lacks_stops() {
    let desk = desk().await;
    desk.signed_in().await;
    let tomorrow = desk.host().for_client(&TOMORROW);
    let ask = async |path: &str, body: &str| {
        let path = format!("/api/workspaces/{OTHER}/{path}");
        let sent = tomorrow.request(&desk.connection, "POST", &path, Some(body.to_owned()));
        sent.await.map(|reply| reply.status)
    };
    let lacks = Err(HostError::NeedsNewerServer);
    assert_eq!(ask("leave", "{}").await, lacks);
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"glyph":"book"}}"#).await,
        lacks
    );
    let asked = desk.instance.paths();
    assert!(!asked.iter().any(|path| path.contains(OTHER)), "{asked:?}");
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"name":"Wiki"}}"#).await,
        Ok(200)
    );
    assert_eq!(ask("blocks", "{}").await, Ok(200));

    desk.instance.update(API_LEVEL + 1, 1);
    assert_eq!(ask("leave", "{}").await, Ok(200));
    assert_eq!(
        ask("blocks/edit", r#"{"set":{"glyph":"book"}}"#).await,
        Ok(200)
    );
}
