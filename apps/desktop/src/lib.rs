mod address;
mod commands;
mod config;
mod connections;
mod credentials;
mod host;
mod machine;
#[cfg(target_os = "macos")]
mod quit;
mod sign_in;
mod update;

use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{Context, anyhow};
use keyring_core::CredentialStore;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_window_state::StateFlags;

pub use crate::address::Address;
pub use crate::config::{
    DesktopConfig, DesktopConfigError, follow, is_allowed_webview_navigation, is_external_page,
};
pub use crate::connections::{Connection, Known};
pub use crate::host::{Chosen, Forgotten, Host, HostError, Reply};
pub use crate::machine::{Condition, Machine, OwnServer, Place, Ready, Trouble};
pub use crate::sign_in::{Outcome, Started};
pub use crate::update::{Update, Updates, say_version};

/// The system's protected credential storage.
///
/// # Errors
///
/// Returns an error if the platform offers none. There is no unprotected fallback.
pub fn system_vault() -> anyhow::Result<Arc<CredentialStore>> {
    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new();
    #[cfg(target_os = "linux")]
    let store = dbus_secret_service_keyring_store::Store::new();
    let store: Arc<CredentialStore> =
        store.map_err(|_| anyhow!("Unlock or install a system keychain or secret service"))?;
    Ok(store)
}

/// The configuration and the web files that are part of this program.
#[must_use]
#[allow(
    clippy::default_trait_access,
    clippy::expect_used,
    clippy::manual_string_new,
    clippy::print_stderr,
    clippy::single_match_else,
    clippy::unwrap_used,
    reason = "Tauri writes this code, and another platform may get other lines"
)]
pub fn context() -> tauri::Context {
    // Made once by `build.rs`. The macro `generate_context!` would make it here, and at the same
    // moment again for the unit tests, in the same place.
    tauri::tauri_build_context!()
}

/// Launches the thin Snowblocks Tauri desktop host.
///
/// The desktop host bundles the shared web build (`apps/web/dist`) and keeps the webview on
/// it. The webview has no network access of its own. The host forwards API requests to the
/// instances the person chose, each with its own session, and leaves all business operations in the standalone server.
///
/// # Errors
///
/// Returns an error if protected storage is missing or if the Tauri application fails to start.
pub fn run(config: &DesktopConfig) -> anyhow::Result<()> {
    let mut context = context();
    let identifier = config.identifier(&context.config().identifier);
    context.config_mut().identifier.clone_from(&identifier);
    let preset = config.preset();
    #[cfg(target_os = "macos")]
    let hidden = config.is_hidden();
    let vault = system_vault()?;
    let settings = settings(&identifier).context("There is no home folder for the settings")?;
    let config = config.clone();
    update::take_over(&vault, &identifier);
    let updates = Updates::new(&settings, config.may_ask_for_updates());
    updates.begin(&vault, &identifier, &settings);
    let ending = updates.clone();

    #[cfg_attr(
        not(target_os = "macos"),
        expect(unused_mut, reason = "only macOS changes it")
    )]
    let mut app = tauri::Builder::default()
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::connections,
            commands::connect,
            commands::select_connection,
            commands::trust_instance,
            commands::forget_connection,
            commands::request,
            commands::send_file,
            commands::fetch_file,
            commands::show_file,
            commands::stop_file,
            commands::open_instance,
            commands::open_page,
            commands::begin_sign_in,
            commands::reopen_sign_in,
            commands::cancel_sign_in,
            commands::finish_sign_in,
            commands::look_at_machine,
            commands::set_up_machine,
            commands::start_machine,
            commands::stop_machine,
            commands::start_machine_at_login,
            commands::remove_machine,
            commands::link_to_machine,
            commands::get_update,
            commands::restart_to_update,
        ])
        .setup(move |app| {
            let browser = config.clone();
            let windows = config.clone();
            let host = Host::new(vault, &identifier, &settings, preset, move |url| {
                browser.open_page(url)
            })?;
            app.manage(host);
            app.manage(OwnServer::new(config.own_server()));
            updates.watch();
            app.manage(updates);

            #[cfg(target_os = "macos")]
            if let Err(error) = quit::install(app) {
                tracing::warn!("Could not replace the Mac Quit item: {error}");
            }
            open_window(app, &windows, &identifier)?;
            Ok(())
        })
        .build(context)
        .context("failed to run Snowblocks Tauri application")?;
    // Before it runs, because it otherwise comes to the front as it starts.
    #[cfg(target_os = "macos")]
    if hidden {
        app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
    }
    app.run(move |_, event| {
        // Before the next run starts, which this one may do itself.
        if matches!(event, RunEvent::Exit) {
            ending.end();
        }
    });
    Ok(())
}

/// The one window of the app, with the page inside.
fn open_window(app: &tauri::App, config: &DesktopConfig, identifier: &str) -> anyhow::Result<()> {
    let links = config.clone();
    let windows = config.clone();
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Snowblocks")
        .inner_size(1200.0, 800.0)
        // As narrow as a phone, so that it fits beside another window.
        .min_inner_size(400.0, 480.0)
        .center()
        .resizable(true)
        .visible(!config.is_hidden())
        .focused(!config.is_hidden())
        .initialization_script(DesktopConfig::init_script())
        .on_navigation(move |url| follow(url, |page| links.open_page(page)))
        .on_new_window(move |url, _| {
            follow(&url, |page| windows.open_page(page));
            NewWindowResponse::Deny
        })
        .on_download(|_, _| false)
        // A file that somebody drops belongs to the page, which has a place for it.
        .disable_drag_drop_handler()
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                sync_fullscreen(&window);
            }
        });

    #[cfg(target_os = "macos")]
    {
        // Centre the system's buttons in Station's 40px title bar. Tauri cannot move them
        // later, so the lower bar of the compact look lines up with them in `globals.css`.
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(14.0, 22.0))
            .allow_link_preview(false);
    }
    if config.has_profile() {
        builder = isolate(builder, identifier, app.path().app_local_data_dir()?);
    }
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon)?;
    }

    let window = builder.build()?;
    window.clone().on_window_event(move |event| {
        if matches!(event, WindowEvent::Resized(_)) {
            sync_fullscreen(&window);
        }
    });
    Ok(())
}

/// Where the app keeps its settings. Tauri says the same, but only once it runs.
fn settings(identifier: &str) -> Option<PathBuf> {
    let set = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from);
    let home = std::env::home_dir()?;
    let all = if cfg!(target_os = "macos") {
        home.join("Library/Application Support")
    } else {
        let set = set.filter(|folder| folder.is_absolute());
        set.unwrap_or_else(|| home.join(".config"))
    };
    Some(all.join(identifier))
}

/// The title bar leaves room for the window's own buttons, which macOS hides
/// in full screen.
fn sync_fullscreen(window: &WebviewWindow) {
    if !cfg!(target_os = "macos") {
        return;
    }
    let full = window.is_fullscreen().unwrap_or_default();
    let _ = window.eval(format!(
        "document.documentElement.toggleAttribute('data-fullscreen', {full})"
    ));
}

type Builder<'a> = WebviewWindowBuilder<'a, tauri::Wry, tauri::App>;

/// `WKWebView` names its store by UUID. Linux uses a directory.
fn isolate<'a>(builder: Builder<'a>, identifier: &str, dir: std::path::PathBuf) -> Builder<'a> {
    if cfg!(target_os = "macos") {
        builder.profile_identifier(profile_store(identifier))
    } else {
        builder.data_directory(dir)
    }
}

/// A stable UUID for one test profile's webview storage.
#[must_use]
pub fn profile_store(identifier: &str) -> [u8; 16] {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(identifier.as_bytes());
    let mut id = [0; 16];
    id.copy_from_slice(&digest[..16]);
    id
}
