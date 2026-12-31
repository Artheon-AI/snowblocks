//! Names the code of the server by its content, so that a running one can be told from the code
//! in this checkout. Cargo also learns here of a new file in the folder of `sqlx::migrate!`.
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::{fs, io};

/// Everything that decides what the server does.
const PARTS: [&str; 10] = [
    "src",
    "migrations",
    "build.rs",
    "Cargo.toml",
    "../../crates/actions",
    "../../crates/local",
    "../../catalog/apps.json",
    "../../catalog/currencies.json",
    "../../catalog/file-limit.json",
    "../../Cargo.lock",
];

fn main() -> io::Result<()> {
    let mut code = DefaultHasher::new();
    for part in PARTS {
        println!("cargo:rerun-if-changed={part}");
        read(Path::new(part), &mut code)?;
    }
    println!("cargo:rustc-env=SNOWBLOCKS_CODE={:016x}", code.finish());
    Ok(())
}

fn read(place: &Path, code: &mut DefaultHasher) -> io::Result<()> {
    if place.is_file() {
        place.hash(code);
        fs::read(place)?.hash(code);
        return Ok(());
    }
    let mut inside = fs::read_dir(place)?
        .map(|entry| Ok(entry?.path()))
        .collect::<io::Result<Vec<_>>>()?;
    // The order in a folder is not the same everywhere.
    inside.sort();
    inside.iter().try_for_each(|place| read(place, code))
}
