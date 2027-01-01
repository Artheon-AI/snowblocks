use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde_json::Value;
use snowblocks_desktop::{DesktopConfig, follow, is_allowed_webview_navigation, is_external_page};
use tauri::Url;

fn config_from(
    pairs: &[(&str, &str)],
) -> Result<DesktopConfig, snowblocks_desktop::DesktopConfigError> {
    let map: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    DesktopConfig::from_vars(|key| map.get(key).cloned())
}

#[test]
fn desktop_config_resolves_default_and_non_default_loopback_targets() {
    let defaults = config_from(&[]).expect("default loopback desktop config should succeed");
    assert_eq!(defaults.api_base_url(), "http://127.0.0.1:3001");

    assert!(
        defaults.preset().is_none(),
        "without a setting the person chooses the instance"
    );

    let custom_port = config_from(&[("SNOWBLOCKS_PORT", "3101")])
        .expect("non-default loopback port should succeed");
    assert_eq!(custom_port.api_base_url(), "http://127.0.0.1:3101");

    let explicit_url = config_from(&[("SNOWBLOCKS_API_URL", "http://localhost:4242/custom/")])
        .expect("explicit localhost API URL should succeed");
    assert_eq!(explicit_url.api_base_url(), "http://localhost:4242/custom");
    assert_eq!(
        explicit_url.preset().expect("operator target").to_string(),
        "http://localhost:4242/custom"
    );
}

#[test]
fn only_a_test_can_hide_the_window() {
    let hidden = ("SNOWBLOCKS_DESKTOP_HIDDEN", "1");
    let profile = ("SNOWBLOCKS_DESKTOP_PROFILE", "trial");
    for (pairs, expected) in [
        (&[hidden][..], false),
        (&[profile], false),
        (&[hidden, profile], true),
    ] {
        assert_eq!(config_from(pairs).unwrap().is_hidden(), expected);
    }
}

#[test]
fn desktop_reports_a_usable_target_for_unsupported_ipv6_literals() {
    for pair in [
        ("SNOWBLOCKS_HOST", "::1"),
        ("SNOWBLOCKS_API_URL", "http://[::1]:4123"),
    ] {
        let error = config_from(&[pair]).expect_err("WebKit cannot allow an IPv6 CSP source");
        assert!(error.to_string().contains("127.0.0.1"));
    }
}

#[test]
fn desktop_config_rejects_invalid_and_non_loopback_targets() {
    for (key, value) in [
        ("SNOWBLOCKS_HOST", "0.0.0.0"),
        ("SNOWBLOCKS_HOST", "example.com"),
        ("SNOWBLOCKS_PORT", ""),
        ("SNOWBLOCKS_PORT", "0"),
        ("SNOWBLOCKS_PORT", "70000"),
        ("SNOWBLOCKS_API_URL", "https://example.com:3001"),
        ("SNOWBLOCKS_API_URL", "http://user:private@127.0.0.1:3001"),
        ("SNOWBLOCKS_API_URL", "javascript:alert(1)"),
        ("SNOWBLOCKS_API_URL", "http://localhost:0"),
        ("SNOWBLOCKS_API_URL", "http://127.0.0.1:3001?token=private"),
    ] {
        let message = config_from(&[(key, value)])
            .expect_err("invalid config")
            .to_string();
        assert!(message.contains(key) && !message.contains("private"));
    }
}

#[test]
fn test_profiles_keep_their_own_storage_and_credentials() {
    let usual = config_from(&[]).expect("config");
    assert_eq!(usual.identifier("ai.example"), "ai.example");
    let profile = config_from(&[("SNOWBLOCKS_DESKTOP_PROFILE", "trial1")]).expect("profile");
    assert_eq!(profile.identifier("ai.example"), "ai.example.trial1");
    for invalid in ["", "../x", "Upper", "a b", &"x".repeat(33)] {
        assert!(config_from(&[("SNOWBLOCKS_DESKTOP_PROFILE", invalid)]).is_err());
    }
}

#[test]
fn init_script_names_only_the_platform() {
    assert_eq!(
        DesktopConfig::init_script(),
        format!(
            "Object.defineProperty(globalThis, \"__SNOWBLOCKS_DESKTOP__\", {{ value: \"{}\", writable: false, configurable: false }});",
            if cfg!(target_os = "macos") {
                "macos"
            } else {
                "linux"
            }
        )
    );
}

#[test]
fn only_web_links_leave_for_the_system_browser() {
    for (link, external) in [
        ("https://example.com/path?q=1", true),
        ("http://127.0.0.1:5173/", true),
        ("mailto:ada@example.com", false),
        ("https://user:private@example.com/", false),
        ("http://tauri.localhost/", false),
        ("tauri://localhost/", false),
        ("file:///etc/passwd", false),
        ("javascript:alert(1)", false),
        ("x-apple.systempreferences:", false),
    ] {
        let parsed = Url::parse(link).expect("valid URL");
        assert_eq!(is_external_page(&parsed), external, "{link}");
    }
}

#[test]
fn webview_navigation_guard_allows_only_tauri_app_origins() {
    for allowed in [
        "tauri://localhost/",
        "tauri://localhost/index.html",
        "http://tauri.localhost/",
        "https://tauri.localhost/",
    ] {
        let parsed = Url::parse(allowed).expect("valid allowed URL");
        assert!(
            is_allowed_webview_navigation(&parsed),
            "expected navigation guard to allow {allowed}"
        );
    }

    for blocked in [
        "https://example.com/",
        "http://127.0.0.1:3001/api/health",
        "http://localhost:5173/",
        "https://tauri.localhost:444/",
        "https://tauri.localhost.example.com/",
        "file:///etc/passwd",
        "javascript:alert(1)",
    ] {
        let parsed = Url::parse(blocked).expect("valid blocked URL");
        assert!(
            !is_allowed_webview_navigation(&parsed),
            "expected navigation guard to block {blocked}"
        );
    }
}

#[test]
fn tauri_manifest_and_capabilities_stay_minimal_and_reuse_shared_web_build() {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let tauri_conf_raw =
        fs::read_to_string(manifest_dir.join("tauri.conf.json")).expect("read tauri.conf.json");
    let tauri_conf: Value = serde_json::from_str(&tauri_conf_raw).expect("parse tauri.conf.json");

    assert_eq!(tauri_conf["build"]["frontendDist"], "../web/dist");
    assert_eq!(tauri_conf["app"]["withGlobalTauri"], false);
    assert_eq!(tauri_conf["bundle"]["active"], false);
    assert_eq!(
        tauri_conf["app"]["security"]["capabilities"],
        serde_json::json!(["default"])
    );

    let static_csp = tauri_conf["app"]["security"]["csp"]
        .as_str()
        .expect("static CSP must be a string");
    // The webview reaches the host's commands and nothing on any network. A picture of a person or
    // a workspace comes through them, so the page has it as data.
    assert_eq!(
        static_csp,
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ipc: http://ipc.localhost; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"
    );

    let capability_raw = fs::read_to_string(manifest_dir.join("capabilities/default.json"))
        .expect("read capabilities/default.json");
    let capability: Value =
        serde_json::from_str(&capability_raw).expect("parse capabilities/default.json");

    assert_eq!(capability["windows"], serde_json::json!(["main"]));
    assert!(capability.get("remote").is_none());
    assert_eq!(
        capability["permissions"],
        serde_json::json!([
            "allow-connections",
            "allow-connect",
            "allow-select-connection",
            "allow-trust-instance",
            "allow-forget-connection",
            "allow-request",
            "allow-send-file",
            "allow-fetch-file",
            "allow-show-file",
            "allow-stop-file",
            "allow-open-instance",
            "allow-open-page",
            "allow-begin-sign-in",
            "allow-reopen-sign-in",
            "allow-cancel-sign-in",
            "allow-finish-sign-in",
            "allow-look-at-machine",
            "allow-set-up-machine",
            "allow-start-machine",
            "allow-stop-machine",
            "allow-start-machine-at-login",
            "allow-remove-machine",
            "allow-link-to-machine",
            "allow-get-update",
            "allow-restart-to-update",
            "core:event:allow-listen",
            "core:event:allow-unlisten",
            "core:window:allow-destroy",
            "core:window:allow-start-dragging",
            "core:window:allow-internal-toggle-maximize"
        ])
    );
}

#[test]
fn only_a_test_profile_can_replace_the_browser() {
    let program = [("SNOWBLOCKS_DESKTOP_BROWSER", "/nonexistent/browser")];
    let usual = config_from(&program).expect("config");
    assert_eq!(usual, config_from(&[]).expect("default config"));
    let trial = config_from(&[program[0], ("SNOWBLOCKS_DESKTOP_PROFILE", "trial1")]);
    assert!(
        trial
            .expect("profile")
            .open_page("http://127.0.0.1/")
            .is_err()
    );
}

#[test]
fn links_to_other_sites_open_in_the_browser_and_never_in_the_app() {
    for (link, stays, opened) in [
        ("tauri://localhost/", true, false),
        ("https://example.com/guide#start", false, true),
        ("http://127.0.0.1:3001/", false, true),
        ("mailto:ada@example.com", false, true),
        ("tel:+420777123456", false, true),
        ("file:///etc/passwd", false, false),
        ("https://user:private@example.com/", false, false),
    ] {
        let mut seen = Vec::new();
        let kept = follow(&Url::parse(link).expect("valid URL"), |url| {
            seen.push(url.to_owned());
            Ok(())
        });
        assert_eq!(kept, stays, "{link}");
        assert_eq!(seen, if opened { vec![link] } else { vec![] }, "{link}");
    }
}

#[test]
fn a_browser_that_starts_and_reports_failure_did_not_open_the_page() {
    let open = |program| {
        config_from(&[
            ("SNOWBLOCKS_DESKTOP_PROFILE", "trial1"),
            ("SNOWBLOCKS_DESKTOP_BROWSER", program),
        ])
        .expect("profile")
        .open_page("http://127.0.0.1/")
    };
    assert!(open("true").is_ok());
    assert!(open("false").is_err());
}
