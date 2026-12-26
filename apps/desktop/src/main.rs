#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use anyhow::{Context, Result};
use snowblocks_desktop::{DesktopConfig, run, say_version};
use snowblocks_local::init_tracing;
use tracing::info;

fn main() -> Result<()> {
    // Before anything else, because the version before this one asks for it without a window.
    if say_version()? {
        return Ok(());
    }
    init_tracing("info,snowblocks_desktop=debug")?;

    let config =
        DesktopConfig::from_env().context("failed to load Snowblocks desktop configuration")?;
    info!("Launching Snowblocks desktop host");

    run(&config).context("Snowblocks desktop host terminated with an error")
}
