//! Gets the server of the newest release like a setup does, for the checks of a release.
//!
//! `get RUNNING FOLDER` prints where the package is, or why it was refused.
use std::path::Path;
use std::process::ExitCode;

use snowblocks_release::{Part, Refusal, Releases};

#[tokio::main(flavor = "current_thread")]
#[expect(clippy::print_stdout, clippy::print_stderr, reason = "it is for tests")]
async fn main() -> ExitCode {
    let words: Vec<_> = std::env::args().skip(1).collect();
    let [running, folder] = &words[..] else {
        eprintln!("Usage: get RUNNING FOLDER");
        return ExitCode::from(2);
    };
    match get(running, Path::new(folder)).await {
        Ok(place) => {
            println!("{place}");
            ExitCode::SUCCESS
        }
        Err(refusal) => {
            eprintln!("{refusal}");
            ExitCode::FAILURE
        }
    }
}

async fn get(running: &str, folder: &Path) -> Result<String, Refusal> {
    let running = running.parse();
    let running = running.map_err(|error| Refusal::NotUnderstood(format!("{error}")))?;
    let releases = Releases::known()?;
    let newest = releases.newest(&running).await?;
    let place = releases.unpack(&newest, Part::Server, folder).await?;
    Ok(place.display().to_string())
}
