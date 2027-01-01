use std::time::Duration;

use anyhow::Context;
use tauri::menu::{MenuItem, PredefinedMenuItem};
use tauri::{App, Manager};
use tokio::sync::mpsc;

/// The built-in Quit calls terminate: without asking the window. Keep the rest of the Mac menu.
pub(super) fn install(app: &App) -> anyhow::Result<()> {
    let menu = app.menu().context("Missing Mac menu")?;
    let items = menu.items()?;
    let application = items
        .first()
        .and_then(|item| item.as_submenu())
        .context("Missing app menu")?;
    let name = PredefinedMenuItem::quit(app, None)?.text()?;
    let items = application.items()?;
    let position = items
        .iter()
        .position(|item| {
            item.as_predefined_menuitem()
                .is_some_and(|item| item.text().as_ref().ok() == Some(&name))
        })
        .context("Missing Quit item")?;
    let quit = MenuItem::new(app, "Quit Snowblocks", true, Some("Cmd+Q"))?;
    // Keep the built-in item until the new one is in the menu.
    application.insert(&quit, position + 1)?;
    application.remove_at(position)?;
    app.on_menu_event(move |app, event| {
        if event.id() != quit.id() {
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            return app.exit(0);
        };
        let (send, receive) = mpsc::channel(1);
        let _ = window.eval_with_callback(
            "window.dispatchEvent(new Event('snowblocks-quit', {cancelable: true}))",
            move |answer| {
                let _ = send.try_send(answer);
            },
        );
        tauri::async_runtime::spawn(async move {
            if asking(receive, Duration::from_secs(5)).await {
                let _ = window.unminimize();
                let _ = window.set_focus();
            } else if window.destroy().is_err() {
                window.app_handle().exit(0);
            }
        });
    });
    Ok(())
}

/// Only a canceled event leaves the choice to the person. A stalled or dead page cannot block Quit.
async fn asking(mut receive: mpsc::Receiver<String>, limit: Duration) -> bool {
    matches!(tokio::time::timeout(limit, receive.recv()).await, Ok(Some(answer)) if answer == "false")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_a_page_that_asks_can_keep_the_window_open() {
        for (answer, waits) in [("false", true), ("true", false), ("", false)] {
            let (send, receive) = mpsc::channel(1);
            send.try_send(answer.to_owned()).unwrap();
            assert_eq!(asking(receive, Duration::ZERO).await, waits);
        }
        let (_silent, receive) = mpsc::channel(1);
        assert!(!asking(receive, Duration::ZERO).await);
    }
}
