use std::ffi::OsStr;
use std::io::Write;

use anyhow::{Context, Result};
use snowblocks_local::init_tracing;
use snowblocks_server::{ServerConfig, bind};
use tracing::info;

#[tokio::main]
async fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let task = args.next();
    // The log is on standard output too, where a program that looks after the server reads these.
    let answers = ["--setup-link", "--administrators", "--go-on-without-files"].map(OsStr::new);
    if !task.as_deref().is_some_and(|task| answers.contains(&task)) {
        init_tracing("info,snowblocks_server=debug,tower_http=info")?;
    }

    let config = ServerConfig::from_env().context("failed to load Snowblocks server config")?;
    let config = match task {
        Some(flag) if flag == "--issue-setup-code" => {
            let path = args
                .next()
                .context("Specify a new private file for the setup code")?;
            return snowblocks_server::issue_setup_code(&config, path.as_ref()).await;
        }
        Some(flag) if flag == "--ready" => return snowblocks_server::ready(&config).await,
        Some(flag) if flag == "--setup-link" => {
            let link = snowblocks_server::setup_link(&config).await?;
            return writeln!(std::io::stdout(), "{link}").context("Nobody reads the link");
        }
        Some(flag) if flag == "--administrators" => {
            let all = snowblocks_server::administrators(&config).await?;
            let all = serde_json::to_string(&all)?;
            return writeln!(std::io::stdout(), "{all}").context("Nobody reads the answer");
        }
        Some(flag) if flag == "--go-on-without-files" => {
            let confirmed = match args.next() {
                None => false,
                Some(option)
                    if option == "--confirm"
                        && args.next().as_deref() == Some(OsStr::new("go-on"))
                        && args.next().is_none() =>
                {
                    true
                }
                _ => anyhow::bail!("To confirm, use --confirm go-on."),
            };
            let answer = snowblocks_server::go_on_without_files(&config, confirmed).await?;
            return writeln!(std::io::stdout(), "{answer}").context("Nobody reads the answer");
        }
        Some(flag) if flag == "--recover-admin" => {
            use std::io::{BufRead, IsTerminal};
            let name = args
                .next()
                .and_then(|value| value.into_string().ok())
                .context("Specify the username or email address of the administrator")?;
            anyhow::ensure!(
                args.next().is_none() && !std::io::stdin().is_terminal(),
                "Use snowblocks server recover, or just recover-admin in a checkout, to enter the password privately"
            );
            let password = std::io::stdin()
                .lock()
                .lines()
                .next()
                .context("Supply a password on stdin")??;
            return snowblocks_server::recover_admin(&config, &name, password).await;
        }
        Some(flag) if flag == "--ephemeral" => config.with_ephemeral_port(),
        Some(_) => {
            anyhow::bail!(
                "usage: snowblocks-server [--ephemeral | --issue-setup-code FILE | --setup-link | --ready | --administrators | --recover-admin NAME | --go-on-without-files [--confirm go-on]]"
            )
        }
        None => config,
    };
    let bound = bind(&config)
        .await
        .context("failed to start Snowblocks server")?;

    let local_addr = bound.local_addr();
    let base_url = bound.base_url();
    info!(%local_addr, %base_url, "Snowblocks server listening; press Ctrl-C to stop");

    bound
        .serve(shutdown_signal())
        .await
        .context("Snowblocks server terminated with an I/O error")?;

    info!(%local_addr, "Snowblocks server stopped");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::error!(error = %err, "failed to listen for Ctrl-C signal");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                let _ = signal.recv().await;
            }
            Err(err) => {
                tracing::error!(error = %err, "failed to install SIGTERM handler");
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {}
        () = terminate => {}
    }
}
