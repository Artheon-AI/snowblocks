#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use anyhow::{Context, Result};
use snowblocks_desktop::{DesktopConfig, run};
use snowblocks_local::init_tracing;
use tracing::info;

fn main() -> Result<()> {
    init_tracing("info,snowblocks_desktop=debug")?;

    let config =
        DesktopConfig::from_env().context("failed to load Snowblocks desktop configuration")?;
    info!(
        api_base_url = config.api_base_url(),
        connect_origin = config.connect_origin(),
        "Launching Snowblocks desktop host"
    );

    run(&config).context("Snowblocks desktop host terminated with an error")
}
