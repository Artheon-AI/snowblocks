use anyhow::{Context, Result};
use snowblocks_server::{ServerConfig, bind};
use tracing::info;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<()> {
    init_tracing();

    let config = ServerConfig::from_env().context("failed to load Snowblocks server config")?;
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

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,snowblocks_server=debug,tower_http=info"));

    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_target(true)
        .init();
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
