//! The program holds the web client whole. Tauri treats a file that it cannot unpack as one
//! that is not there and answers with `index.html`, so a damaged one is an empty window.
use std::path::{Path, PathBuf};
use std::{fs, io};

fn files(dir: &Path, all: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            files(&path, all)?;
        } else {
            all.push(path);
        }
    }
    Ok(())
}
fn links(page: &str) -> impl Iterator<Item = &str> {
    page.split('"').filter(|part| part.starts_with("/assets/"))
}

#[test]
fn every_web_file_is_embedded_whole() {
    let dist = Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/dist");
    let context = snowblocks_desktop::context();
    let mut all = Vec::new();
    files(&dist, &mut all).unwrap();
    let damaged: Vec<_> = all
        .iter()
        .filter(|path| {
            let name = path.strip_prefix(&dist).unwrap();
            let built = fs::read(path).unwrap();
            let Some(held) = context.assets().get(&name.into()) else {
                return true;
            };
            if name != Path::new("index.html") {
                return *held != *built;
            }
            // Tauri writes this one anew, with room for its nonces. What it loads is the same.
            let [built, held] = [&*built, &*held].map(String::from_utf8_lossy);
            !held.trim_end().ends_with("</html>")
                || !links(&built).eq(links(&held))
                || links(&held).count() == 0
        })
        .collect();
    assert!(damaged.is_empty(), "Not embedded as built: {damaged:?}");
    assert_eq!(context.assets().iter().count(), all.len());
}

#[test]
fn the_content_security_policy_is_the_configured_one() {
    let file: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let context = snowblocks_desktop::context();
    let policy = context.config().app.security.csp.as_ref().unwrap();
    assert_eq!(policy.to_string(), file["app"]["security"]["csp"]);
}
