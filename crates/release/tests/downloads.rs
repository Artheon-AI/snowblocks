//! What a program accepts from a release, against a stand-in for the place where releases are.
//!
//! `files` holds a list of versions and a small package. The list is signed with the key for
//! tests, by `bun scripts/release/sign.ts crates/release/tests/files/versions.json`.
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use axum::Router;
use snowblocks_release::{Part, Refusal, Releases, Version};
use tower_http::services::ServeDir;

struct Place {
    folder: PathBuf,
    releases: Releases,
}

#[expect(clippy::unwrap_used, reason = "only the tests below use it")]
impl Place {
    /// A folder with the files of version 0.2.0, served like GitHub does.
    async fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let count = COUNT.fetch_add(1, Ordering::Relaxed);
        let name = format!("release-{}-{count}", std::process::id());
        let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
        let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files");
        for (from, to) in [
            ("versions.json", "latest/download/versions.json"),
            (
                "versions.json.minisig",
                "latest/download/versions.json.minisig",
            ),
            ("server.tar.gz", "download/v0.2.0/server.tar.gz"),
            ("cli.tar.gz", "download/v0.2.0/cli.tar.gz"),
            ("app.tar.gz", "download/v0.2.0/app.tar.gz"),
        ] {
            let to = folder.join(to);
            fs::create_dir_all(to.parent().unwrap()).unwrap();
            fs::copy(files.join(from), to).unwrap();
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().fallback_service(ServeDir::new(&folder));
        tokio::spawn(async move { axum::serve(listener, app).await });
        let releases = Releases::at(&address).unwrap();
        Self { folder, releases }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.folder.join(name)
    }

    /// Replace a part of a served text, which has to be there.
    fn change(&self, name: &str, from: &str, to: &str) {
        let text = fs::read_to_string(self.path(name)).unwrap();
        assert!(text.contains(from), "{name} has no {from}");
        fs::write(self.path(name), text.replacen(from, to, 1)).unwrap();
    }

    async fn newest(&self, running: &str) -> Result<Version, Refusal> {
        let newest = self.releases.newest(&running.parse().unwrap()).await?;
        Ok(newest.version)
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

const LIST: &str = "latest/download/versions.json";
const SIGNATURE: &str = "latest/download/versions.json.minisig";
const PACKAGE: &str = "download/v0.2.0/server.tar.gz";

#[tokio::test]
async fn a_package_is_checked_and_unpacked_under_its_version() {
    let place = Place::new().await;
    let running = "0.1.0".parse().unwrap();
    let newest = place.releases.newest(&running).await.unwrap();
    assert_eq!(newest.version, "0.2.0".parse().unwrap());
    // Text as it is. The first releases have none.
    let notes = [
        "Accounts have <b>names</b> and photos.",
        "Snowblocks updates itself with one command.",
    ];
    assert_eq!(newest.notes, notes);
    let versions = place.path("versions");
    let unpacked = place
        .releases
        .unpack(&newest, Part::Server, &versions)
        .await
        .unwrap();
    assert_eq!(unpacked, versions.join("0.2.0"));
    let program = unpacked.join("bin/snowblocks-server");
    let said = std::process::Command::new(program).output().unwrap();
    assert_eq!(said.stdout, b"a stand-in for the server\n");
    // Nothing else stays, such as the download.
    assert_eq!(fs::read_dir(&versions).unwrap().count(), 1);

    // Doing it again is fine, and so is what an interrupted one left.
    fs::remove_file(unpacked.join("release.json")).unwrap();
    place
        .releases
        .unpack(&newest, Part::Server, &versions)
        .await
        .unwrap();
    assert!(unpacked.join("release.json").exists());
}

#[tokio::test]
async fn a_changed_file_is_refused_and_leaves_nothing() {
    let place = Place::new().await;
    let newest = place.releases.newest(&"0.1.0".parse().unwrap()).await;
    let newest = newest.unwrap();
    let whole = fs::read(place.path(PACKAGE)).unwrap();
    let mut changed = whole.clone();
    let last = changed.last_mut().unwrap();
    *last ^= 1;
    let longer = [&whole[..], b"more"].concat();
    let shorter = whole[..whole.len() - 1].to_vec();
    for content in [changed, longer, shorter] {
        fs::write(place.path(PACKAGE), content).unwrap();
        let versions = place.path("versions");
        let refused = place
            .releases
            .unpack(&newest, Part::Server, &versions)
            .await;
        assert!(
            matches!(&refused, Err(Refusal::Changed(name)) if name == "server.tar.gz"),
            "{refused:?}"
        );
        assert_eq!(fs::read_dir(&versions).unwrap().count(), 0);
    }
}

#[tokio::test]
async fn an_unsigned_list_is_refused() {
    let place = Place::new().await;
    fs::write(place.path(SIGNATURE), "").unwrap();
    let refused = place.newest("0.1.0").await;
    assert!(matches!(refused, Err(Refusal::Unsigned)), "{refused:?}");
    fs::remove_file(place.path(SIGNATURE)).unwrap();
    let refused = place.newest("0.1.0").await;
    assert!(matches!(refused, Err(Refusal::Unsigned)), "{refused:?}");
}

#[tokio::test]
async fn a_wrong_signature_is_refused() {
    // The list was changed after it was signed.
    let place = Place::new().await;
    place.change(LIST, "0.2.0", "0.3.0");
    let refused = place.newest("0.1.0").await;
    assert!(
        matches!(refused, Err(Refusal::WrongSignature)),
        "{refused:?}"
    );

    // It is whole, but someone else signed it.
    let place = Place::new().await;
    let other = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/by-another-key.minisig");
    fs::copy(other, place.path(SIGNATURE)).unwrap();
    let refused = place.newest("0.1.0").await;
    assert!(
        matches!(refused, Err(Refusal::WrongSignature)),
        "{refused:?}"
    );
}

#[tokio::test]
async fn a_list_older_than_what_runs_is_refused() {
    let place = Place::new().await;
    for running in ["0.2.1", "0.10.0", "1.0.0"] {
        let refused = place.newest(running).await;
        assert!(
            matches!(&refused, Err(Refusal::Older { listed, .. }) if listed.to_string() == "0.2.0"),
            "{running}: {refused:?}"
        );
    }
    // The same is no step back.
    assert!(place.newest("0.2.0").await.is_ok());
}

#[tokio::test]
async fn no_answer_is_told_apart_from_a_bad_one() {
    let place = Place::new().await;
    fs::remove_file(place.path(LIST)).unwrap();
    let refused = place.newest("0.1.0").await;
    assert!(matches!(refused, Err(Refusal::NoAnswer(_))), "{refused:?}");
}

/// The command line and the app bring their own next version. What does not start is worse than an
/// old version, so it is tried before anything leads to it.
#[tokio::test]
async fn a_program_is_tried_before_it_gets_its_name() {
    let place = Place::new().await;
    let running = "0.1.0".parse().unwrap();
    let newer = place.releases.newer(&running).await.unwrap().unwrap();
    let versions = place.path("versions");
    let take = |part| place.releases.take(&newer, part, &versions, "snowblocks");
    let taken = take(Part::Cli).await.unwrap();
    assert_eq!(taken, versions.join("0.2.0"));
    assert!(taken.join("snowblocks").is_file());
    fs::remove_dir_all(&versions).unwrap();

    // This one starts, and is something else than the list says.
    let refused = take(Part::App).await;
    assert!(
        matches!(&refused, Err(Refusal::DoesNotStart(version)) if version.to_string() == "0.2.0"),
        "{refused:?}"
    );
    assert_eq!(fs::read_dir(&versions).unwrap().count(), 0);
}

#[tokio::test]
async fn the_version_that_runs_is_not_newer() {
    let place = Place::new().await;
    let newer = place.releases.newer(&"0.2.0".parse().unwrap()).await;
    assert!(newer.unwrap().is_none());
    let older = place.releases.newer(&"0.3.0".parse().unwrap()).await;
    assert!(matches!(older, Err(Refusal::Older { .. })));
}
