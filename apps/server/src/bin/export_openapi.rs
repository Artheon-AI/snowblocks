use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use snowblocks_server::openapi_json;

fn main() -> Result<()> {
    let mut args = env::args_os().skip(1);
    let output_path = args.next().map(PathBuf::from);
    if args.next().is_some() {
        bail!("usage: export-openapi [output-path]");
    }

    let document = openapi_json().context("failed to serialize Snowblocks OpenAPI document")?;

    if let Some(path) = output_path {
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            fs::create_dir_all(parent)
                .with_context(|| format!("failed to create directory {}", parent.display()))?;
        }
        fs::write(&path, document.as_bytes())
            .with_context(|| format!("failed to write OpenAPI file {}", path.display()))?;
    } else {
        let mut stdout = io::stdout().lock();
        stdout
            .write_all(document.as_bytes())
            .context("failed to write OpenAPI document to stdout")?;
    }

    Ok(())
}
