//! What an instance says about newer versions, to whom, and how it asks for an update.
//!
//! All of it belongs to the whole instance, so each of these has a database of its own. After a
//! change to `versions.rs`, take each protection away once and watch its test fail.
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tower_http::services::ServeDir;

use super::startup::empty;
use super::{Business, Guest, account, sign_in};
use crate::config::ServerConfig;
use crate::origin::Origins;
use crate::platform::{Database, MIGRATOR, operator, secret};
use crate::router::router;
use crate::versions::{Versions, look_if_due};

/// What runs in these tests, whichever version this is. The signed list has a newer one.
const RUNNING: &str = "0.1.0";

/// Where the releases are, for tests: 0.2.0 with two notes. Counts who asks.
struct Releases {
    address: String,
    folder: PathBuf,
    asked: Arc<AtomicU32>,
}

impl Releases {
    async fn open() -> Self {
        let folder = folder("releases");
        // Asked while it runs, because just worktree copies the program into other checkouts.
        let files = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap())
            .join("../../crates/release/tests/files");
        let to = folder.join("latest/download");
        std::fs::create_dir_all(&to).unwrap();
        for name in ["versions.json", "versions.json.minisig"] {
            std::fs::copy(files.join(name), to.join(name)).unwrap();
        }
        let asked = Arc::new(AtomicU32::new(0));
        let counted = asked.clone();
        let app = axum::Router::new()
            .fallback_service(ServeDir::new(&folder))
            .layer(axum::middleware::map_request(
                move |request: axum::extract::Request| {
                    // Nothing in it is about whoever asks.
                    let mut said: Vec<_> = request
                        .headers()
                        .keys()
                        .map(http::HeaderName::as_str)
                        .collect();
                    said.sort_unstable();
                    assert_eq!(said, ["accept", "host", "user-agent"]);
                    assert_eq!(request.headers()["user-agent"], "snowblocks");
                    assert!(request.uri().query().is_none());
                    if request.uri().path().ends_with("versions.json") {
                        counted.fetch_add(1, Ordering::Relaxed);
                    }
                    std::future::ready(request)
                },
            ));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self {
            address,
            folder,
            asked,
        }
    }

    fn asked(&self) -> u32 {
        self.asked.load(Ordering::Relaxed)
    }
}

/// An empty folder that only this test has.
fn folder(name: &str) -> PathBuf {
    let own = format!("snowblocks-{name}-{}", &secret().unwrap()[..16]);
    let folder = std::env::temp_dir().join(own);
    std::fs::create_dir_all(&folder).unwrap();
    folder
}

/// A server that a service updates, with a folder for requests and a place for its answer.
struct Server {
    db: Database,
    versions: Versions,
    addr: SocketAddr,
    folder: PathBuf,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

impl Drop for Releases {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

impl Server {
    async fn start(releases: &str) -> Self {
        Self::start_as(
            releases,
            &["SNOWBLOCKS_UPDATE", "SNOWBLOCKS_ASK_FOR_UPDATE"],
        )
        .await
    }

    /// With these of the variables that say how it is updated.
    async fn start_as(releases: &str, variables: &[&str]) -> Self {
        let (place, _) = empty(&MIGRATOR).await;
        let db = operator(&place).await.unwrap();
        let folder = folder("server");
        std::fs::create_dir(folder.join("requests")).unwrap();
        let path = |name: &str| folder.join(name).display().to_string();
        let config = ServerConfig::from_vars(|key| match key {
            "SNOWBLOCKS_RELEASES" => Some(releases.to_owned()),
            _ if !variables.contains(&key) => None,
            "SNOWBLOCKS_UPDATE" => Some(path("update.json")),
            "SNOWBLOCKS_ASK_FOR_UPDATE" => Some(path("requests")),
            _ => Some("compose".to_owned()),
        })
        .unwrap();
        let versions = Versions::of(RUNNING.parse().unwrap(), &config);
        let origins = Origins::new(None, None);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = router(&config, origins, versions.clone(), db.clone());
        tokio::spawn(async move { axum::serve(listener, router).await });
        Self {
            db,
            versions,
            addr,
            folder,
        }
    }

    async fn appoint(&self, account: uuid::Uuid) {
        sqlx::query!(
            "UPDATE accounts SET instance_admin = true WHERE id = $1",
            account
        )
        .execute(self.db.pool().unwrap())
        .await
        .unwrap();
    }

    async fn administrator(&self) -> Guest {
        let person = Guest::arrive(&self.db).await;
        self.appoint(person.account).await;
        person
    }

    /// What a client gets. `more` is what it says beside who asks.
    async fn ask(
        &self,
        (account, token): (uuid::Uuid, &str),
        path: &str,
        more: Value,
    ) -> (u16, Value) {
        let mut body = json!({
            "actor": { "instance_id": self.db.id(), "account_id": account.to_string() },
        });
        body.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        let body = body.to_string();
        let mut stream = TcpStream::connect(self.addr).await.unwrap();
        let request = format!(
            "POST /api/version{path} HTTP/1.1\r\nHost: {}\r\nContent-Type: application/json\r\n\
             Authorization: Bearer {token}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            self.addr,
            body.len(),
        );
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        let body = answer.split_once("\r\n\r\n").unwrap().1;
        assert!(answer.contains("cache-control: no-store"), "{answer}");
        (
            answer[9..12].parse().unwrap(),
            serde_json::from_str(body).unwrap_or(Value::Null),
        )
    }

    async fn read(&self, who: &Guest) -> Value {
        let (status, state) = self.ask((who.account, &who.token), "", json!({})).await;
        assert_eq!(status, 200, "{state}");
        state
    }

    async fn does(&self, who: &Guest, path: &str, more: Value) -> u16 {
        self.ask((who.account, &who.token), path, more).await.0
    }

    fn requests(&self) -> usize {
        std::fs::read_dir(self.folder.join("requests"))
            .unwrap()
            .count()
    }

    /// What the service that updates writes, see `progress.rs` of `snowblocks-setup`.
    fn updated(&self, stage: &str, began: u64, problem: &Value) {
        let text = json!({
            "format": 1, "stage": stage, "closed": false, "from": RUNNING, "to": "0.2.0",
            "began": began, "closed_at": began + 1, "opened_at": began + 9, "problem": problem,
            "copy": null, "reachable": true,
        });
        std::fs::write(self.folder.join("update.json"), text.to_string()).unwrap();
    }

    /// As if the last look had found this version.
    async fn knows(&self, version: &str) {
        sqlx::query!("UPDATE installation SET newest_version = $1", version)
            .execute(self.db.pool().unwrap())
            .await
            .unwrap();
    }

    /// As if the last look was this long ago.
    async fn looked(&self, hours: f64) {
        sqlx::query!(
            "UPDATE installation SET claimed = true, looked_at = now() - $1 * interval '1 hour'",
            hours,
        )
        .execute(self.db.pool().unwrap())
        .await
        .unwrap();
    }
}

fn now() -> u64 {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    now.unwrap().as_secs()
}

/// Everything about versions, with what a request for it says.
fn everything() -> [(&'static str, Value); 5] {
    [
        ("", json!({})),
        ("/check", json!({})),
        ("/daily", json!({ "daily": false })),
        ("/update", json!({})),
        ("/dismiss", json!({ "notice": "available 0.2.0" })),
    ]
}

/// Whatever someone is in a workspace, only an instance administrator hears of a version.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_an_instance_administrator_sees_a_version_or_starts_an_update() {
    let releases = Releases::open().await;
    let server = Server::start(&releases.address).await;
    let db = &server.db;
    let business = Business::start(db).await;
    let mut people = vec![
        (
            "owner",
            business.owner.account,
            business.owner.token.clone(),
        ),
        (
            "admin",
            business.admin.account,
            business.admin.token.clone(),
        ),
    ];
    for role in ["editor", "viewer"] {
        let token = secret().unwrap();
        let account = account(db, &format!("{role}-{}", &token[..16])).await;
        sign_in(db, account, &token).await;
        sqlx::query!(
            "INSERT INTO memberships (workspace_id, account_id, role) VALUES ($1, $2, $3)",
            business.workspace,
            account,
            role,
        )
        .execute(db.pool().unwrap())
        .await
        .unwrap();
        people.push((role, account, token));
    }
    let guest = Guest::arrive(db).await;
    people.push(("no member", guest.account, guest.token));
    for (path, more) in everything() {
        for (role, account, token) in &people {
            let (status, said) = server.ask((*account, token), path, more.clone()).await;
            assert_eq!(status, 403, "{role} {path}: {said}");
            assert_eq!(said, json!({ "error": "forbidden" }), "{role} {path}");
        }
        let (status, _) = server.ask((people[0].1, "nobody"), path, more).await;
        assert_eq!(status, 401, "{path}");
    }
    assert_eq!((server.requests(), releases.asked()), (0, 0));

    // The same person, once they administer the instance.
    let (_, owner, token) = &people[0];
    server.appoint(*owner).await;
    for (path, more) in everything() {
        let (status, said) = server.ask((*owner, token), path, more).await;
        assert!(status < 300, "{path}: {status} {said}");
        if path.is_empty() || path == "/check" {
            assert_eq!(said["files"]["reason"], "missing");
            assert!(said["files"]["advice"].as_str().unwrap().contains("mount"));
        }
    }
    assert_eq!((server.requests(), releases.asked()), (1, 1));
}

/// Once a day, also if the server starts more often, and never for someone who does not want it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn it_looks_once_a_day_unless_that_is_off() {
    let releases = Releases::open().await;
    let server = Server::start(&releases.address).await;
    let ines = server.administrator().await;
    let look = async || look_if_due(&server.db, &server.versions).await.unwrap();

    // Nobody has the first account yet, so nobody could turn it off.
    sqlx::query!("UPDATE installation SET looked_at = now() - interval '3 days'")
        .execute(server.db.pool().unwrap())
        .await
        .unwrap();
    look().await;
    assert_eq!(releases.asked(), 0);

    server.looked(23.0).await;
    look().await;
    assert_eq!(releases.asked(), 0);
    let state = server.read(&ines).await;
    assert_eq!(state["running"], RUNNING);
    assert_eq!(state["updated_by"], "service");
    assert_eq!(state["daily"], true);
    assert_eq!(
        (&state["newest"], &state["notice"]),
        (&Value::Null, &Value::Null)
    );

    server.looked(25.0).await;
    // Two servers with one database, such as during a change of machines, ask once.
    tokio::join!(look(), look());
    look().await;
    assert_eq!(releases.asked(), 1);
    let state = server.read(&ines).await;
    let newest = json!({
        "version": "0.2.0",
        "notes": [
            "Accounts have <b>names</b> and photos.",
            "Snowblocks updates itself with one command.",
        ],
        // Whatever the list says, this leads to our own releases.
        "page": "https://github.com/Artheon-AI/snowblocks/releases/tag/v0.2.0",
    });
    assert_eq!(state["newest"], newest);
    assert_eq!(state["notice"], "available 0.2.0");

    // Off means that nobody is asked and nobody is told. Someone can still look themselves.
    let daily = async |on: bool| server.does(&ines, "/daily", json!({ "daily": on })).await;
    assert_eq!(daily(false).await, 204);
    server.looked(25.0).await;
    look().await;
    assert_eq!(releases.asked(), 1);
    let state = server.read(&ines).await;
    assert_eq!(
        (&state["daily"], &state["notice"]),
        (&json!(false), &Value::Null)
    );
    assert_eq!(server.does(&ines, "/check", json!({})).await, 200);
    assert_eq!(releases.asked(), 2);
    assert_eq!(server.read(&ines).await["newest"], newest);
    assert_eq!(daily(true).await, 204);
    assert_eq!(server.read(&ines).await["notice"], "available 0.2.0");
}

/// No internet, or somebody in the way. Nothing changes and nobody is told, unless they asked.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_is_not_signed_is_never_shown() {
    let releases = Releases::open().await;
    let server = Server::start(&releases.address).await;
    let ines = server.administrator().await;
    let nothing = async |why: &str| {
        server.looked(25.0).await;
        look_if_due(&server.db, &server.versions).await.unwrap();
        let state = server.read(&ines).await;
        assert_eq!(
            (&state["newest"], &state["notice"]),
            (&Value::Null, &Value::Null),
            "{why}"
        );
        server
            .ask((ines.account, &ines.token), "/check", json!({}))
            .await
    };
    let list = releases.folder.join("latest/download/versions.json");
    let good = std::fs::read_to_string(&list).unwrap();
    std::fs::write(&list, good.replace("photos", "a link to elsewhere")).unwrap();
    let refused = (409, json!({ "error": "release_refused" }));
    assert_eq!(nothing("changed").await, refused);
    std::fs::remove_file(&list).unwrap();
    let away = (409, json!({ "error": "no_releases" }));
    assert_eq!(nothing("gone").await, away);
    std::fs::write(&list, good).unwrap();
    assert_eq!(server.does(&ines, "/check", json!({})).await, 200);
    assert_eq!(server.read(&ines).await["newest"]["version"], "0.2.0");
    // What was known before stays known.
    std::fs::remove_file(&list).unwrap();
    assert_eq!(server.does(&ines, "/check", json!({})).await, 409);
    assert_eq!(server.read(&ines).await["newest"]["version"], "0.2.0");
}

/// It is gone on all devices of whoever dismissed it, for that version, and for nobody else.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_dismissed_notice_does_not_come_back() {
    let releases = Releases::open().await;
    let server = Server::start(&releases.address).await;
    let (ines, omar) = (server.administrator().await, server.administrator().await);
    server.looked(25.0).await;
    look_if_due(&server.db, &server.versions).await.unwrap();
    let notice = async |who: &Guest| server.read(who).await["notice"].clone();
    let dismiss = async |who: &Guest, what: &str| {
        let status = server
            .does(who, "/dismiss", json!({ "notice": what }))
            .await;
        assert_eq!(status, 204);
    };
    // One that nobody was shown says nothing about the one that they are shown.
    dismiss(&ines, "available 9.9.9").await;
    assert_eq!(notice(&ines).await, "available 0.2.0");
    server.knows("9.9.9").await;
    assert_eq!(notice(&ines).await, "available 9.9.9");
    // One that runs by now, or an older one, is no news.
    server.knows(RUNNING).await;
    let state = server.read(&ines).await;
    assert_eq!(
        (&state["newest"], &state["notice"]),
        (&Value::Null, &Value::Null)
    );
    server.knows("0.2.0").await;
    dismiss(&ines, "available 0.2.0").await;
    dismiss(&ines, "available 0.2.0").await;
    assert_eq!(notice(&ines).await, Value::Null);
    let phone = Guest {
        token: secret().unwrap(),
        username: ines.username.clone(),
        account: ines.account,
    };
    sign_in(&server.db, phone.account, &phone.token).await;
    assert_eq!(notice(&phone).await, Value::Null);
    assert_eq!(notice(&omar).await, "available 0.2.0");
    // The next look finds the same version.
    server.looked(25.0).await;
    look_if_due(&server.db, &server.versions).await.unwrap();
    assert_eq!(notice(&phone).await, Value::Null);
    assert_eq!(server.read(&phone).await["newest"]["version"], "0.2.0");

    // A failed update is another matter. The version that it was about is not announced anew.
    let why = json!({ "error": "x", "message": "It did not start.", "next": "Read the log." });
    server.updated("returned", 100, &why);
    let failed = "failed 100";
    assert_eq!(
        (notice(&ines).await, notice(&omar).await),
        (json!(failed), json!(failed))
    );
    dismiss(&omar, failed).await;
    assert_eq!(
        (notice(&ines).await, notice(&omar).await),
        (json!(failed), Value::Null)
    );
    server.updated("returned", 200, &why);
    assert_eq!(notice(&omar).await, "failed 200");
}

/// The request is all that the server can say, and the file of the service all that it hears.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_administrator_asks_for_an_update_and_hears_how_it_ended() {
    let releases = Releases::open().await;
    let server = Server::start(&releases.address).await;
    let ines = server.administrator().await;
    let state = server.read(&ines).await;
    assert_eq!(
        (&state["updating"], &state["last"]),
        (&json!(false), &Value::Null)
    );

    // Nothing but that somebody asked. A version or an address is refused.
    let more = json!({ "version": "0.2.0" });
    assert_eq!(server.does(&ines, "/update", more).await, 400);
    assert_eq!(server.requests(), 0);
    for _ in 0..2 {
        assert_eq!(server.does(&ines, "/update", json!({})).await, 204);
        assert_eq!(server.requests(), 1);
        assert_eq!(server.read(&ines).await["updating"], true);
    }
    let began = now();
    for stage in ["looking", "downloading", "tidying"] {
        server.updated(stage, began, &Value::Null);
        assert_eq!(server.read(&ines).await["updating"], true, "{stage}");
    }
    // The service takes the request away a moment after it has written the end.
    let why = json!({ "error": "no_space", "message": "The disk is full.", "next": "Make room." });
    for (stage, problem) in [
        ("updated", Value::Null),
        ("current", Value::Null),
        ("failed", why.clone()),
        ("returned", why),
    ] {
        server.updated(stage, began, &problem);
        let state = server.read(&ines).await;
        assert_eq!(state["updating"], false, "{stage}");
        let last = json!({
            "ended": stage, "from": RUNNING, "to": "0.2.0", "began": began, "problem": problem,
        });
        assert_eq!(state["last"], last);
    }
}

/// One that fails at once is over in the second in which it began, and so is asking again.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn asking_again_at_once_is_not_answered_with_how_the_last_one_ended() {
    let server = Server::start("http://127.0.0.1:9").await;
    let ines = server.administrator().await;
    let why = json!({ "error": "no_space", "message": "The disk is full.", "next": "Make room." });
    assert_eq!(server.does(&ines, "/update", json!({})).await, 204);
    server.updated("failed", now(), &why);
    assert_eq!(server.read(&ines).await["last"]["ended"], "failed");
    assert_eq!(server.does(&ines, "/update", json!({})).await, 204);
    let state = server.read(&ines).await;
    assert_eq!(
        (&state["updating"], &state["last"]),
        (&json!(true), &Value::Null)
    );
}

/// The service does not run any more. Without this the page would wait for ever.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn it_says_when_nothing_answers_a_request() {
    let server = Server::start("http://127.0.0.1:9").await;
    let ines = server.administrator().await;
    server.updated("updated", 100, &Value::Null);
    assert_eq!(server.does(&ines, "/update", json!({})).await, 204);
    let request = std::fs::read_dir(server.folder.join("requests")).unwrap();
    let request = request.map(|found| found.unwrap().path()).next().unwrap();
    // The last update was over before somebody asked, and that is three minutes ago.
    for (file, minutes) in [(server.folder.join("update.json"), 4), (request, 3)] {
        let file = std::fs::File::options().write(true).open(file).unwrap();
        let then = SystemTime::now() - Duration::from_mins(minutes);
        file.set_modified(then).unwrap();
    }
    let state = server.read(&ines).await;
    assert_eq!(state["updating"], false);
    assert_eq!(state["last"]["ended"], "failed");
    assert_eq!(state["last"]["problem"]["error"], "nobody_updates");
    assert!(state["notice"].as_str().unwrap().starts_with("failed "));
    // Asking again is another request.
    assert_eq!(server.does(&ines, "/update", json!({})).await, 204);
    assert_eq!(server.read(&ines).await["updating"], true);
}

/// With Docker Compose only its owner can, and a server that somebody built has no releases.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_a_server_with_the_service_can_ask_for_an_update() {
    let releases = Releases::open().await;
    for (variables, by, asks) in [
        (&["SNOWBLOCKS_RUNS_IN"][..], "compose", 1),
        (&[], "nobody", 0),
    ] {
        let server = Server::start_as(&releases.address, variables).await;
        let ines = server.administrator().await;
        let before = releases.asked();
        server.looked(25.0).await;
        look_if_due(&server.db, &server.versions).await.unwrap();
        assert_eq!(releases.asked() - before, asks, "{by}");
        let state = server.read(&ines).await;
        assert_eq!(state["updated_by"], by);
        assert_eq!(state["newest"].is_null(), asks == 0, "{by}");
        let asked = server
            .ask((ines.account, &ines.token), "/update", json!({}))
            .await;
        assert_eq!(asked, (409, json!({ "error": "no_updater" })), "{by}");
        assert_eq!(server.requests(), 0);
    }
}
