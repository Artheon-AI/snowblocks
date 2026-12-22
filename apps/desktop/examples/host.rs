//! Drives the app's real connection and system vault without a window, for
//! `just test-desktop`. Reads one JSON command per line and prints one JSON
//! line per answer. `SNOWBLOCKS_DESKTOP_BROWSER` receives the links it opens.

#![expect(
    clippy::print_stdout,
    reason = "This test driver answers on standard output"
)]

use std::io::BufRead;
use std::path::PathBuf;

use anyhow::{Context, Result};
use serde_json::{Value, json};
use snowblocks_desktop::{DesktopConfig, Host, system_vault};

async fn answer(host: &Host, command: &Value) -> Result<Value> {
    let text = |name: &str| command[name].as_str().unwrap_or_default();
    Ok(match text("op") {
        "connections" => json!(host.connections()),
        "connect" => json!(
            host.connect(text("address"), command["moved"].as_str())
                .await?
        ),
        "select" => json!(host.select(text("connection"))?),
        "trust" => json!(host.trust(text("connection"), text("instance")).await?),
        "forget" => json!(host.forget(text("connection")).await?),
        "request" => json!(
            host.request(
                text("connection"),
                text("method"),
                text("path"),
                command["body"].as_str().map(ToOwned::to_owned),
            )
            .await?
        ),
        "open_page" => json!(host.open_page(text("url")).await?),
        "begin" => json!(host.begin_sign_in(text("connection")).await?),
        "cancel" => {
            host.cancel_sign_in(text("attempt"));
            Value::Null
        }
        "finish" => json!(host.finish_sign_in(text("attempt")).await),
        _ => anyhow::bail!("unknown command"),
    })
}

#[tokio::main]
async fn main() -> Result<()> {
    let config = DesktopConfig::from_env()?;
    let dir: PathBuf = std::env::args_os()
        .nth(1)
        .context("Pass a directory for this test")?
        .into();
    let service = config.identifier("ai.artheon.snowblocks.test");
    let host = Host::new(system_vault()?, &service, &dir, None, move |url| {
        config.open_page(url)
    })?;
    let (sender, mut commands) = tokio::sync::mpsc::unbounded_channel();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if sender.send(line).is_err() {
                break;
            }
        }
    });
    while let Some(line) = commands.recv().await {
        let command: Value = serde_json::from_str(&line)?;
        let host = host.clone();
        tokio::spawn(async move {
            let result = match answer(&host, &command).await {
                Ok(value) => json!({ "id": command["id"], "value": value }),
                Err(error) => json!({ "id": command["id"], "error": error.to_string() }),
            };
            println!("{result}");
        });
    }
    Ok(())
}
