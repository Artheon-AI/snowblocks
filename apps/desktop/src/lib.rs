mod config;

use anyhow::Context;
use tauri::ipc::CapabilityBuilder;
use tauri::utils::config::Csp;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tracing::warn;

pub use crate::config::{DesktopConfig, DesktopConfigError, is_allowed_webview_navigation};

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
            // PROTOTYPE ONLY: with SNOWBLOCKS_PROTOTYPE_URL set, the window shows the running web
            // prototype, so edits appear at once. This branch is never merged.
            let prototype = std::env::var("SNOWBLOCKS_PROTOTYPE_URL")
                .ok()
                .map(|raw| raw.parse::<tauri::Url>())
                .transpose()?;
            let origin = prototype.as_ref().map(tauri::Url::origin);
            let (width, height) = if prototype.is_some() {
                (1320.0, 880.0)
            } else {
                (720.0, 620.0)
            };
            let url = prototype.map_or_else(
                || WebviewUrl::App("index.html".into()),
                WebviewUrl::External,
            );
            let own_title_bar = origin.is_some();
            if own_title_bar {
                // Lets the prototype's title bar move and zoom the window. The app's own list of
                // permissions stays empty.
                app.add_capability(
                    CapabilityBuilder::new("prototype")
                        .window("main")
                        .remote("http://127.0.0.1:*/*".into())
                        .permission("core:window:allow-start-dragging")
                        .permission("core:window:allow-internal-toggle-maximize"),
                )?;
            }
            let mut builder = WebviewWindowBuilder::new(app, "main", url)
                .title("Snowblocks")
                .inner_size(width, height)
                .min_inner_size(360.0, 480.0)
                .center()
                .resizable(true)
                .initialization_script(&init_script)
                .on_navigation(move |url| {
                    let allowed = is_allowed_webview_navigation(url)
                        || origin.as_ref() == Some(&url.origin());
                    if !allowed {
                        warn!("Blocked disallowed webview navigation");
                    }
                    allowed
                });

            #[cfg(target_os = "macos")]
            if own_title_bar {
                builder = builder
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true)
                    .traffic_light_position(tauri::LogicalPosition::new(12.0, 20.0));
            }

            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon)?;
            }

            builder.build()?;
            Ok(())
        })
        .run(context)
        .context("failed to run Snowblocks Tauri application")
}
