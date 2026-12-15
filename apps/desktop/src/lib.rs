mod config;

use anyhow::Context;
use tauri::utils::config::Csp;
use tauri::{WebviewUrl, WebviewWindowBuilder};
use tracing::warn;

pub use crate::config::{
    DEFAULT_API_HOST, DEFAULT_API_PORT, DesktopConfig, DesktopConfigError,
    is_allowed_webview_navigation,
};

/// Launches the thin Snowblocks Tauri desktop host against the configured loopback server.
///
/// The desktop host bundles the shared web build (`apps/web/dist`), constrains its CSP and
/// webview navigation to the bundled app origin plus the configured loopback server, and
/// leaves all business operations in the standalone Rust server.
///
/// # Errors
///
/// Returns an error if the runtime initialization script cannot be serialized or if the
/// Tauri application fails to start.
pub fn run(config: &DesktopConfig) -> anyhow::Result<()> {
    let init_script = config
        .runtime_target_init_script()
        .context("failed to serialize Snowblocks runtime target configuration")?;

    let mut context = tauri::generate_context!();
    context.config_mut().app.security.csp = Some(Csp::Policy(config.build_csp()));

    tauri::Builder::default()
        .setup(move |app| {
            let mut builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Snowblocks")
                    .inner_size(720.0, 620.0)
                    .min_inner_size(360.0, 480.0)
                    .center()
                    .resizable(true)
                    .initialization_script(&init_script)
                    .on_navigation(|url| {
                        let allowed = is_allowed_webview_navigation(url);
                        if !allowed {
                            warn!(%url, "Blocked disallowed webview navigation");
                        }
                        allowed
                    });

            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon)?;
            }

            builder.build()?;
            Ok(())
        })
        .run(context)
        .context("failed to run Snowblocks Tauri application")
}
