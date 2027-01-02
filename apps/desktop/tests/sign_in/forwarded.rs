//! What the page may ask the native side for, and where that goes.

use keyring_core::mock;
use serde_json::Value;
use snowblocks_desktop::{Host, HostError};

use super::desk::{Desk, ID, desk};

#[tokio::test]
async fn only_the_chosen_instance_and_its_own_browser_address_are_used() {
    let desk = desk().await;
    for url in [
        "https://phishing.example/authorize",
        "http://user:pass@127.0.0.1:5173/authorize",
        "http://127.0.0.1:5173/elsewhere",
        "http://127.0.0.1:5173/authorize?next=1",
        "file:///authorize",
    ] {
        *desk.instance.authorize_url.lock().expect("url") = Some(url.into());
        assert!(
            desk.host.begin_sign_in(&desk.connection).await.is_err(),
            "{url}"
        );
    }
    assert!(desk.opened.lock().expect("opened").is_empty());
    *desk.instance.authorize_url.lock().expect("url") = None;
    desk.signed_in().await;

    let get = |connection: String, path: &'static str| {
        let host = &desk.host;
        async move { host.request(&connection, "GET", path, None).await }
    };
    assert!(matches!(
        get("not-a-connection".into(), "/api/readiness").await,
        Err(HostError::Moved)
    ));
    let before = desk.instance.paths().len();
    let secret = [
        "client-authorization",
        "client-authorization/approve",
        "client-authorization/exchange",
        "terminal-sign-in/answer",
        "agent-access/answer",
        "account/email",
        "account/password",
        "accounts",
        "accounts/reset",
        "accounts/reset/cancel",
    ];
    for path in secret.iter().flat_map(|name| {
        let encoded = name.replacen('-', "%2d", 1).replacen('l', "%6c", 1);
        [
            format!("/api/{name}"),
            format!("/api//{name}"),
            format!("//api/{name}"),
            format!("/api/{name}/"),
            format!("/api/./{name}"),
            format!("/api/x/../{name}"),
            format!("/api/{encoded}"),
            format!("/api/workspaces/{ID}/../../{name}"),
            format!("/api/workspaces//{name}"),
        ]
    }) {
        desk.refuses(&path).await;
    }
    for path in [
        "",
        "/",
        "/api",
        "/api/",
        "//evil.example/api/sessions",
        "/api/../secret",
        "/api/%2e%2e/sessions",
        "/api//sessions",
        "/api/sessions/",
        "/api/sessions//revoke",
        "/api/Sessions",
        "/api/readiness?y=1",
        "/api/readiness#y",
        "/api/readiness%2f",
        "/api/workspaces//open",
        "/api/workspaces/../open",
        "/api/workspaces/north/open",
        "/api/unknown",
        // The app forwards these, spelled in one way only.
        "/api/Sign-in",
        "/api/sign-in/",
        "/api//sign-in",
        "/api/%73ign-in",
        "/api/x/../sign-in",
        "/api/password",
        "/api/password/link/",
        "/api/claim?password=synthetic",
    ] {
        desk.refuses(path).await;
    }
    assert_eq!(desk.instance.paths().len(), before);
    *desk.instance.redirect.lock().expect("redirect") = true;
    let reply = get(desk.connection.clone(), "/api/readiness")
        .await
        .expect("reply");
    assert_eq!(reply.status, 307);
    assert!(!desk.instance.paths().contains(&"/api/stolen".into()));
}

/// The paths that a page cannot ask the native side for. The description of the API names every
/// operation, so a new one is noticed.
async fn kept_from_the_page(desk: &Desk) -> Vec<String> {
    let described = include_str!("../../../../packages/api-client/openapi.json");
    let described: Value = serde_json::from_str(described).expect("JSON");
    let mut kept = Vec::new();
    for (path, operations) in described["paths"].as_object().expect("paths") {
        for method in operations.as_object().expect("operations").keys() {
            let at = path
                .replace("{workspace_id}", ID)
                .replace("{picture_id}", ID);
            let method = method.to_uppercase();
            let reply = desk
                .host
                .request(&desk.connection, &method, &at, None)
                .await;
            match reply {
                // Revoking a session on the way signs this device out.
                Ok(_) | Err(HostError::Unavailable) => {}
                Err(error) => {
                    assert!(matches!(error, HostError::Blocked), "{path}: {error}");
                    kept.push(path.clone());
                }
            }
        }
    }
    kept.sort();
    kept
}

#[tokio::test]
async fn every_operation_is_either_forwarded_or_kept_from_the_page() {
    let desk = desk().await;
    desk.signed_in().await;
    assert_eq!(
        kept_from_the_page(&desk).await,
        [
            "/api/account/email",
            "/api/account/password",
            "/api/accounts",
            "/api/accounts/administrators",
            "/api/accounts/administrators/remove",
            "/api/accounts/reset",
            "/api/accounts/reset/cancel",
            "/api/address/certificate",
            "/api/address/check",
            "/api/address/domain",
            "/api/address/domain/remove",
            "/api/address/proof",
            "/api/agent-access/answer",
            "/api/agent-access/preview",
            "/api/client-authorization",
            "/api/client-authorization/approve",
            "/api/client-authorization/exchange",
            "/api/terminal-sign-in/answer",
            "/api/terminal-sign-in/collect",
            "/api/terminal-sign-in/preview",
            "/api/terminal-sign-in/start",
            "/api/workspaces/{workspace_id}/files/download",
            "/api/workspaces/{workspace_id}/files/upload",
            "/api/workspaces/{workspace_id}/jobs/show",
            "/api/workspaces/{workspace_id}/records/change",
        ],
        "A request that the page sends goes into `way` in way.rs, any other one into this list"
    );
}

#[tokio::test]
async fn opening_a_page_checks_the_destination_again_and_reports_a_failed_launch() {
    let desk = desk().await;
    let page = "https://crm.example/pipeline?view=1#top";
    // The address and the number of a contact open the program that writes or calls.
    let opened = [page, "mailto:ada@example.com", "tel:+420777123456"];
    for page in opened {
        desk.host.open_page(page).await.expect("open");
    }
    for refused in [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://user:private@crm.example/",
        "tauri://localhost/",
        "http://tauri.localhost/",
        "x-apple.systempreferences:",
        "/settings",
        "",
    ] {
        assert_eq!(
            desk.host.open_page(refused).await,
            Err(HostError::Blocked),
            "{refused}"
        );
    }
    assert_eq!(*desk.opened.lock().expect("opened"), opened);

    let store = mock::Store::new().expect("store");
    let broken = Host::new(store, "test", &desk.dir, None, |_| {
        Err(std::io::Error::other("no browser"))
    })
    .expect("host");
    assert_eq!(broken.open_page(page).await, Err(HostError::Browser));
}
