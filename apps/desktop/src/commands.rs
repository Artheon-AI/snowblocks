//! The complete surface the webview can call. `build.rs` and the capability
//! file list the same names.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri hands commands their state by value"
)]

use tauri::{AppHandle, Manager, State};

use crate::connections::{Connection, Known};
use crate::host::{Chosen, Forgotten, Host, HostError, Reply};
use crate::machine::{Machine, OwnServer, Ready, Trouble};
use crate::sign_in::{Outcome, Started};
use crate::update::{Update, Updates};

type Shared<'a> = State<'a, Host>;
type Own<'a> = State<'a, OwnServer>;
type Newer<'a> = State<'a, Updates>;

#[tauri::command]
pub(crate) fn connections(host: Shared<'_>) -> Known {
    host.connections()
}

#[tauri::command]
pub(crate) async fn connect(
    host: Shared<'_>,
    address: String,
    moved: Option<String>,
) -> Result<Chosen, HostError> {
    host.connect(&address, moved.as_deref()).await
}

#[tauri::command]
pub(crate) fn select_connection(host: Shared<'_>, connection: &str) -> Result<(), HostError> {
    host.select(connection)
}

#[tauri::command]
pub(crate) async fn trust_instance(
    host: Shared<'_>,
    connection: String,
    instance: String,
) -> Result<Connection, HostError> {
    host.trust(&connection, &instance).await
}

#[tauri::command]
pub(crate) async fn forget_connection(
    host: Shared<'_>,
    connection: String,
) -> Result<Forgotten, HostError> {
    host.forget(&connection).await
}

#[tauri::command]
pub(crate) async fn request(
    host: Shared<'_>,
    connection: String,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<Reply, HostError> {
    host.request(&connection, &method, &path, body).await
}

#[tauri::command]
pub(crate) async fn open_instance(host: Shared<'_>, connection: String) -> Result<(), HostError> {
    host.open_instance(&connection).await
}

#[tauri::command]
pub(crate) async fn open_page(host: Shared<'_>, url: String) -> Result<(), HostError> {
    host.open_page(&url).await
}

#[tauri::command]
pub(crate) async fn begin_sign_in(
    host: Shared<'_>,
    connection: String,
) -> Result<Started, HostError> {
    host.begin_sign_in(&connection).await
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

#[tauri::command]
pub(crate) async fn look_at_machine(own: Own<'_>) -> Result<Machine, ()> {
    Ok(own.look().await)
}

#[tauri::command]
pub(crate) async fn set_up_machine(own: Own<'_>) -> Result<Ready, Trouble> {
    own.set_up().await
}

#[tauri::command]
pub(crate) async fn start_machine(own: Own<'_>) -> Result<(), Trouble> {
    own.start().await
}

#[tauri::command]
pub(crate) async fn stop_machine(own: Own<'_>) -> Result<(), Trouble> {
    own.stop().await
}

#[tauri::command]
pub(crate) async fn start_machine_at_login(own: Own<'_>, start: bool) -> Result<(), Trouble> {
    own.start_at_login(start).await
}

#[tauri::command]
pub(crate) async fn remove_machine(own: Own<'_>, data: bool) -> Result<(), Trouble> {
    own.remove(data).await
}

#[tauri::command]
pub(crate) async fn link_to_machine(own: Own<'_>) -> Result<Option<String>, Trouble> {
    own.link().await
}

#[tauri::command]
pub(crate) async fn get_update(updates: Newer<'_>) -> Result<Update, ()> {
    Ok(updates.get().await)
}

/// The next start uses the version that waits.
#[tauri::command]
pub(crate) fn restart_to_update(app: AppHandle) {
    app.request_restart();
}
