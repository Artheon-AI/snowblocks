//! The complete surface the webview can call. `build.rs` and the capability
//! file list the same names.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands commands their state by value"
)]

use tauri::{AppHandle, Manager, State};

use crate::host::{Connection, Host, HostError, Reply};
use crate::sign_in::{Outcome, Started};

type Shared<'a> = State<'a, Host>;

#[tauri::command]
pub(crate) fn connection(host: Shared<'_>) -> Connection {
    host.connection()
}

#[tauri::command]
pub(crate) async fn connect(host: Shared<'_>, address: String) -> Result<String, HostError> {
    host.connect(&address).await
}

#[tauri::command]
pub(crate) async fn request(
    host: Shared<'_>,
    address: String,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<Reply, HostError> {
    host.request(&address, &method, &path, body).await
}

#[tauri::command]
pub(crate) async fn open_instance(host: Shared<'_>) -> Result<(), HostError> {
    host.open_instance().await
}

#[tauri::command]
pub(crate) async fn open_page(host: Shared<'_>, url: String) -> Result<(), HostError> {
    host.open_page(&url).await
}

#[tauri::command]
pub(crate) async fn begin_sign_in(
    host: Shared<'_>,
    instance: String,
) -> Result<Started, HostError> {
    host.begin_sign_in(&instance).await
}

#[tauri::command]
pub(crate) async fn reopen_sign_in(host: Shared<'_>, id: String) -> Result<(), HostError> {
    host.reopen_sign_in(&id).await
}

#[tauri::command]
pub(crate) fn cancel_sign_in(host: Shared<'_>, id: &str) {
    host.cancel_sign_in(id);
}

#[tauri::command]
pub(crate) async fn finish_sign_in(
    app: AppHandle,
    host: Shared<'_>,
    id: String,
) -> Result<Outcome, HostError> {
    let outcome = host.finish_sign_in(&id).await;
    // Bring the person back from the browser once they have answered there.
    if !matches!(outcome, Outcome::Cancelled | Outcome::Expired)
        && let Some(window) = app.get_webview_window("main")
    {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    Ok(outcome)
}
