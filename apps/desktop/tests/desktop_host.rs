use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde_json::Value;
use snowblocks_desktop::{DesktopConfig, DesktopConfigError, is_allowed_webview_navigation};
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
    assert_eq!(defaults.connect_origin(), "http://127.0.0.1:3001");

    let custom_port = config_from(&[("SNOWBLOCKS_PORT", "3101")])
        .expect("non-default loopback port should succeed");
    assert_eq!(custom_port.api_base_url(), "http://127.0.0.1:3101");
    assert_eq!(custom_port.connect_origin(), "http://127.0.0.1:3101");

    let ipv6 = config_from(&[("SNOWBLOCKS_HOST", "::1"), ("SNOWBLOCKS_PORT", "4123")])
        .expect("IPv6 loopback target should succeed");
    assert_eq!(ipv6.api_base_url(), "http://[::1]:4123");
    assert_eq!(ipv6.connect_origin(), "http://[::1]:4123");

    let explicit_url = config_from(&[("SNOWBLOCKS_API_URL", "http://localhost:4242/custom/")])
        .expect("explicit localhost API URL should succeed");
    assert_eq!(explicit_url.api_base_url(), "http://localhost:4242/custom");
    assert_eq!(explicit_url.connect_origin(), "http://localhost:4242");
}

#[test]
fn desktop_config_rejects_invalid_and_non_loopback_targets() {
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_HOST", "0.0.0.0")]),
        Err(DesktopConfigError::NonLoopbackHost { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_HOST", "192.168.1.20")]),
        Err(DesktopConfigError::NonLoopbackHost { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_HOST", "example.com")]),
        Err(DesktopConfigError::NonLoopbackHost { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_HOST", "http://127.0.0.1")]),
        Err(DesktopConfigError::InvalidHost { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_PORT", "0")]),
        Err(DesktopConfigError::InvalidPort { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_PORT", "70000")]),
        Err(DesktopConfigError::InvalidPort { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_PORT", "not-a-port")]),
        Err(DesktopConfigError::InvalidPort { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_API_URL", "https://example.com:3001")]),
        Err(DesktopConfigError::NonLoopbackHost { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_API_URL", "http://user:secret@127.0.0.1:3001")]),
        Err(DesktopConfigError::CredentialsNotAllowed)
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_API_URL", "javascript:alert(1)")]),
        Err(DesktopConfigError::InvalidScheme { .. })
    ));
    assert!(matches!(
        config_from(&[("SNOWBLOCKS_API_URL", "http://127.0.0.1:3001?token=secret")]),
        Err(DesktopConfigError::QueryOrFragmentNotAllowed)
    ));
}

#[test]
fn desktop_csp_constrains_connect_src_to_configured_origin_without_wildcards() {
    let config = config_from(&[("SNOWBLOCKS_PORT", "3199")]).expect("custom port config");
    let csp = config.build_csp();

    assert!(csp.contains("default-src 'none'"), "unexpected CSP: {csp}");
    assert!(csp.contains("script-src 'self'"), "unexpected CSP: {csp}");
    assert!(csp.contains("style-src 'self'"), "unexpected CSP: {csp}");
    assert!(
        csp.contains("connect-src 'self' http://127.0.0.1:3199"),
        "CSP must allow the configured non-default loopback origin: {csp}"
    );
    assert!(
        !csp.contains("3001"),
        "CSP for non-default port must not retain the default port: {csp}"
    );
    assert!(
        !csp.contains('*'),
        "CSP must not contain wildcard origins or ports: {csp}"
    );
    assert!(
        !csp.contains("unsafe-eval") && !csp.contains("unsafe-inline"),
        "CSP must not enable unsafe-eval or unsafe-inline: {csp}"
    );
}

#[test]
fn runtime_target_init_script_passes_only_resolved_url_without_secrets() {
    let config = config_from(&[
        ("SNOWBLOCKS_PORT", "3155"),
        ("SECRET_API_KEY", "super-secret-do-not-expose"),
        ("RUST_LOG", "debug"),
    ])
    .expect("custom port config");

    let script = config
        .runtime_target_init_script()
        .expect("render init script");

    assert!(
        script.contains("http://127.0.0.1:3155"),
        "init script must inject resolved loopback URL: {script}"
    );
    assert!(
        script.contains("__SNOWBLOCKS_RUNTIME_TARGET__"),
        "init script must target __SNOWBLOCKS_RUNTIME_TARGET__: {script}"
    );
    assert!(
        !script.contains("super-secret-do-not-expose") && !script.contains("SECRET_API_KEY"),
        "init script must never include unrelated env vars or secrets: {script}"
    );
    assert!(
        !script.contains("RUST_LOG"),
        "init script must never leak raw process env vars: {script}"
    );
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
    assert!(static_csp.contains("default-src 'none'"));
    assert!(static_csp.contains("connect-src 'self' http://127.0.0.1:3001"));
    assert!(!static_csp.contains('*'));

    let capability_raw = fs::read_to_string(manifest_dir.join("capabilities/default.json"))
        .expect("read capabilities/default.json");
    let capability: Value =
        serde_json::from_str(&capability_raw).expect("parse capabilities/default.json");

    assert_eq!(capability["windows"], serde_json::json!(["main"]));
    assert_eq!(capability["permissions"], serde_json::json!([]));
}
