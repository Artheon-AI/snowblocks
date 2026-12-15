#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use anyhow::{Context, Result};
use snowblocks_desktop::{DesktopConfig, run};
use tracing::info;
use tracing_subscriber::EnvFilter;

fn main() -> Result<()> {
    init_tracing();

    let config =
        DesktopConfig::from_env().context("failed to load Snowblocks desktop configuration")?;
    info!(
        api_base_url = config.api_base_url(),
        connect_origin = config.connect_origin(),
        "Launching Snowblocks desktop host"
    );

    run(&config).context("Snowblocks desktop host terminated with an error")
}

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,snowblocks_desktop=debug"));

    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_target(true)
        .init();
}
