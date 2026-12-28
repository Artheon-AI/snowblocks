//! How an agent gets access to what a person can do, and what ends it. `work` is about what it does
//! with that, `records` about records that others change as well, and `roles` about what it is
//! refused.
//!
//! Everything here goes through the router, as a program, a browser or a stranger would send it.
//! After a change to `agents` or to the guards in `router.rs`, take each protection away once and
//! watch its test fail.
mod finding;
mod records;
mod roles;
mod work;

use std::collections::HashMap;

use axum::Router;
use axum::body::{Body, to_bytes};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use http::{HeaderMap, Method, Request, StatusCode, header};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use snowblocks_local::levels::API_LEVEL;
use tower::Service;
use url::{Url, form_urlencoded};

use super::names::mark;
use super::startup::empty;
use super::{Business, Person, accounts, cookie};
use crate::accounts::tidy;
use crate::config::ServerConfig;
use crate::origin::{Origins, PublicOrigin};
use crate::platform::{
    AccountContext, Database, MIGRATOR, digest, inside as agent_inside, operator, secret,
};
use crate::router::{inside, openapi_document, router};
use crate::versions::Versions;

const HERE: &str = "127.0.0.1:4010";
const CALLBACK: &str = "http://127.0.0.1:49321/callback";

/// One server, as whoever knows its address reaches it.
#[derive(Clone)]
pub(super) struct Door {
    pub(super) db: Database,
    router: Router,
    /// Behind `/mcp`, where the network does not lead.
    inside: Router,
    pub(super) origins: Origins,
}

pub(super) struct Answer {
    pub(super) status: StatusCode,
    pub(super) headers: HeaderMap,
    pub(super) body: String,
}

impl Answer {
    pub(super) fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|_| panic!("No JSON: {}", self.body))
    }

    /// Where it sends a browser.
    fn location(&self) -> &str {
        assert_eq!(self.status, StatusCode::SEE_OTHER, "{}", self.body);
        self.headers[header::LOCATION].to_str().unwrap()
    }
}

impl Door {
    pub(super) async fn open() -> Self {
        Self::at(None).await
    }

    /// Also at this address, which the operator set. It has a database of its own, because all
    /// agents of an instance share their limits.
    pub(super) async fn at(public: Option<&str>) -> Self {
        let (place, _) = empty(&MIGRATOR).await;
        let db = operator(&place).await.unwrap();
        // Until then an instance says of nobody who they are.
        sqlx::query!("UPDATE installation SET claimed = true")
            .execute(db.pool().unwrap())
            .await
            .unwrap();
        let config = ServerConfig::from_vars(|_| None).unwrap();
        let public = public.map(|origin| PublicOrigin::parse(origin).unwrap());
        let origins = Origins::new(public, None);
        Self {
            router: router(&config, origins.clone(), Versions::new(&config), db.clone()),
            inside: inside(&config, origins.clone(), Versions::new(&config), db.clone()).0,
            db,
            origins,
        }
    }

    pub(super) async fn send(&self, request: Request<Body>) -> Answer {
        Self::answer(&self.router, request).await
    }

    async fn answer(router: &Router, request: Request<Body>) -> Answer {
        let answer = router.clone().call(request).await.unwrap();
        let (parts, body) = answer.into_parts();
        let body = to_bytes(body, usize::MAX).await.unwrap();
        Answer {
            status: parts.status,
            headers: parts.headers,
            body: String::from_utf8_lossy(&body).into_owned(),
        }
    }

    async fn get(&self, host: &str, path: &str) -> Answer {
        let request = Request::get(path).header(header::HOST, host);
        self.send(request.body(Body::empty()).unwrap()).await
    }

    /// What a page of the app sends for whoever is signed in with this session.
    async fn page(&self, host: &str, path: &str, session: &str, body: &Value) -> Answer {
        let scheme = if host.starts_with("127.") {
            "http"
        } else {
            "https"
        };
        let cookie = cookie(&self.db, host, session);
        let request = Request::post(path)
            .header(header::HOST, host)
            .header(header::ORIGIN, format!("{scheme}://{host}"))
            .header("sec-fetch-site", "same-origin")
            .header(header::COOKIE, cookie)
            .header("snowblocks-level", API_LEVEL)
            .header(header::CONTENT_TYPE, "application/json");
        self.send(request.body(body.to_string().into()).unwrap())
            .await
    }

    /// What a program sends to the API with this in place of a session.
    async fn native(&self, path: &str, bearer: &str, body: &Value) -> Answer {
        let request = Request::post(path)
            .header(header::HOST, HERE)
            .header(header::AUTHORIZATION, format!("Bearer {bearer}"))
            .header(header::CONTENT_TYPE, "application/json");
        self.send(request.body(body.to_string().into()).unwrap())
            .await
    }

    async fn register(&self, host: &str, about: &Value) -> Answer {
        let request = Request::post("/oauth/register")
            .header(header::HOST, host)
            .header(header::CONTENT_TYPE, "application/json");
        self.send(request.body(about.to_string().into()).unwrap())
            .await
    }

    async fn token(&self, host: &str, form: &[(&str, &str)]) -> Answer {
        let body = form_urlencoded::Serializer::new(String::new())
            .extend_pairs(form)
            .finish();
        let request = Request::post("/oauth/token")
            .header(header::HOST, host)
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
        self.send(request.body(body.into()).unwrap()).await
    }
}

/// A program that registered itself, as Claude Code or Codex does.
pub(super) struct Program {
    pub(super) door: Door,
    pub(super) host: &'static str,
    client: String,
    verifier: String,
    redirect: String,
}

/// What a program holds after someone allowed it.
pub(super) struct Access {
    pub(super) token: String,
    renewal: String,
}

fn access(answer: &Answer) -> Access {
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.body);
    let answer = answer.json();
    let text = |name: &str| answer[name].as_str().unwrap().to_owned();
    assert_eq!(answer["token_type"], "Bearer");
    assert_eq!(answer["expires_in"], 3600);
    Access {
        token: text("access_token"),
        renewal: text("refresh_token"),
    }
}

/// Why a request for access gave nothing.
fn refusal(answer: &Answer) -> String {
    assert!(answer.status.is_client_error(), "{}", answer.body);
    answer.json()["error"].as_str().unwrap().to_owned()
}

impl Program {
    async fn start(door: &Door) -> Self {
        Self::with(door, HERE, "Claude Code (snowblocks)", CALLBACK).await
    }

    pub(super) async fn with(door: &Door, host: &'static str, name: &str, redirect: &str) -> Self {
        let about = json!({ "client_name": name, "redirect_uris": [redirect] });
        let registered = door.register(host, &about).await;
        assert_eq!(
            registered.status,
            StatusCode::CREATED,
            "{}",
            registered.body
        );
        Self {
            door: door.clone(),
            host,
            client: registered.json()["client_id"].as_str().unwrap().to_owned(),
            verifier: secret().unwrap().repeat(2),
            redirect: redirect.to_owned(),
        }
    }

    fn resource(&self) -> String {
        let scheme = if self.host.starts_with("127.") {
            "http"
        } else {
            "https"
        };
        format!("{scheme}://{}/mcp", self.host)
    }

    /// What its link asks for, with some of it replaced or left out.
    fn asks(&self, instead: &[(&str, Option<&str>)]) -> String {
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&self.verifier));
        let resource = self.resource();
        let mut asked = HashMap::from([
            ("response_type", "code"),
            ("client_id", &self.client),
            ("redirect_uri", &self.redirect),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("state", "its own state"),
            ("resource", &resource),
        ]);
        for (name, value) in instead {
            match value {
                Some(value) => asked.insert(name, value),
                None => asked.remove(name),
            };
        }
        let query = form_urlencoded::Serializer::new(String::new())
            .extend_pairs(asked)
            .finish();
        format!("/oauth/authorize?{query}")
    }

    /// The last part of the page that its link leads to.
    async fn link(&self, instead: &[(&str, Option<&str>)]) -> String {
        let answer = self.door.get(self.host, &self.asks(instead)).await;
        let page = answer.location();
        let (_, link) = page.split_once("/agent/").unwrap();
        link.to_owned()
    }

    async fn answer(&self, who: &Person, link: &str, allow: bool) -> Answer {
        let body = json!({ "actor": actor(who), "request": link, "allow": allow });
        self.door
            .page(self.host, "/api/agent-access/answer", &who.token, &body)
            .await
    }

    /// What the page shows for this link.
    async fn preview(&self, who: &Person, link: &str) -> Answer {
        let body = json!({ "actor": actor(who), "request": link });
        self.door
            .page(self.host, "/api/agent-access/preview", &who.token, &body)
            .await
    }

    /// Where the page goes after someone answered, and what it says there.
    async fn sent_back(
        &self,
        who: &Person,
        link: &str,
        allow: bool,
    ) -> (String, HashMap<String, String>) {
        let answer = self.answer(who, link, allow).await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.body);
        let answer = answer.json();
        let url = Url::parse(answer["go_to"].as_str().unwrap()).unwrap();
        let said = url.query_pairs().into_owned().collect();
        (url[..url::Position::AfterPath].to_owned(), said)
    }

    /// The code after this person allowed it.
    async fn allowed(&self, who: &Person) -> String {
        let link = self.link(&[]).await;
        self.sent_back(who, &link, true).await.1["code"].clone()
    }

    async fn exchange(&self, code: &str, instead: &[(&str, &str)]) -> Answer {
        let resource = self.resource();
        let mut form = HashMap::from([
            ("grant_type", "authorization_code"),
            ("client_id", &self.client),
            ("code", code),
            ("code_verifier", &self.verifier),
            ("redirect_uri", &self.redirect),
            ("resource", &resource),
        ]);
        form.extend(instead.iter().copied());
        let form: Vec<_> = form.into_iter().collect();
        self.door.token(self.host, &form).await
    }

    async fn renew(&self, renewal: &str) -> Answer {
        let form = [
            ("grant_type", "refresh_token"),
            ("client_id", &self.client),
            ("refresh_token", renewal),
        ];
        self.door.token(self.host, &form).await
    }

    pub(super) async fn connect(&self, who: &Person) -> Access {
        access(&self.exchange(&self.allowed(who).await, &[]).await)
    }
}

/// Someone may only read this once a test is certain that it was refused.
fn gone(answer: &Answer) -> (StatusCode, Value) {
    (answer.status, answer.json())
}

fn actor(who: &Person) -> Value {
    let actor = &who.context.actor;
    json!({ "instance_id": actor.instance_id, "account_id": actor.account_id })
}

/// Whether `/mcp` takes this access. Anything else about the request is right.
async fn works(door: &Door, host: &str, token: &str) -> bool {
    let answer = initialize(door, host, Some(token)).await;
    match answer.status {
        StatusCode::OK => true,
        StatusCode::UNAUTHORIZED => false,
        status => panic!("{status}: {}", answer.body),
    }
}

async fn initialize(door: &Door, host: &str, token: Option<&str>) -> Answer {
    let body = json!({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {
            "protocolVersion": "2025-11-25",
            "capabilities": {},
            "clientInfo": { "name": "test", "version": "1" },
        },
    });
    let mut request = Request::builder()
        .method(Method::POST)
        .uri("/mcp")
        .header(header::HOST, host)
        .header(header::ACCEPT, "application/json, text/event-stream")
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(token) = token {
        request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    door.send(request.body(body.to_string().into()).unwrap())
        .await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_program_finds_its_way_from_the_address_to_an_access() {
    let door = Door::open().await;
    let owner = Business::start(&door.db).await.owner;

    // It knows only the address, and hears where to go on.
    let refused = initialize(&door, HERE, None).await;
    assert_eq!(refused.status, StatusCode::UNAUTHORIZED);
    let about = format!("http://{HERE}/.well-known/oauth-protected-resource/mcp");
    assert_eq!(
        refused.headers[header::WWW_AUTHENTICATE],
        format!("Bearer resource_metadata=\"{about}\"")
    );
    for path in ["", "/mcp"] {
        let path = format!("/.well-known/oauth-protected-resource{path}");
        let about = door.get(HERE, &path).await.json();
        assert_eq!(about["resource"], format!("http://{HERE}/mcp"));
        assert_eq!(
            about["authorization_servers"],
            json!([format!("http://{HERE}")])
        );
    }
    let server = door
        .get(HERE, "/.well-known/oauth-authorization-server")
        .await;
    let server = server.json();
    assert_eq!(server["issuer"], format!("http://{HERE}"));
    for (name, path) in [
        ("authorization_endpoint", "/oauth/authorize"),
        ("token_endpoint", "/oauth/token"),
        ("registration_endpoint", "/oauth/register"),
    ] {
        assert_eq!(server[name], format!("http://{HERE}{path}"));
    }
    assert_eq!(server["code_challenge_methods_supported"], json!(["S256"]));
    assert_eq!(
        server["token_endpoint_auth_methods_supported"],
        json!(["none"])
    );
    assert_eq!(
        server["authorization_response_iss_parameter_supported"],
        true
    );

    let program = Program::start(&door).await;
    let link = program.link(&[]).await;
    let shown = program.preview(&owner, &link).await;
    assert_eq!(shown.status, StatusCode::OK, "{}", shown.body);
    let shown = shown.json();
    assert_eq!(shown["name"], "Claude Code (snowblocks)");
    assert_eq!(shown["address"], HERE);
    assert_eq!(
        shown["goes_to"],
        Value::Null,
        "It is a program on this machine"
    );

    let (to, said) = program.sent_back(&owner, &link, true).await;
    assert_eq!(to, CALLBACK);
    assert_eq!(said["state"], "its own state");
    assert_eq!(said["iss"], format!("http://{HERE}"));
    let first = access(&program.exchange(&said["code"], &[]).await);
    assert!(works(&door, HERE, &first.token).await);

    // An hour later it renews quietly.
    let second = access(&program.renew(&first.renewal).await);
    assert!(works(&door, HERE, &second.token).await);
    assert_ne!(first.token, second.token);
    let third = access(&program.renew(&second.renewal).await);
    assert!(works(&door, HERE, &third.token).await);
}

/// It is no session for anything else, whatever form it comes in.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_access_works_only_where_agents_work() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = &business.owner;
    let access = Program::start(&door).await.connect(owner).await;
    assert!(works(&door, HERE, &access.token).await);

    let blocks = format!("/api/workspaces/{}/blocks", business.workspace);
    let asks = [
        ("/api/workspaces", actor(owner)),
        ("/api/sessions", actor(owner)),
        ("/api/account", actor(owner)),
        (&*blocks, owner.asks::<Value>(json!({ "seen": [] }))),
    ];
    let named = agent_inside(&access.token);
    for (path, body) in &asks {
        // The person themselves gets an answer, so this is what is asked.
        let answer = door.page(HERE, path, &owner.token, body).await;
        assert_eq!(answer.status, StatusCode::OK, "{path}: {}", answer.body);
        for token in [&access.token, &access.renewal, &named] {
            for answer in [
                door.native(path, token, body).await,
                door.page(HERE, path, token, body).await,
            ] {
                assert_eq!(answer.status, StatusCode::UNAUTHORIZED, "{path}");
            }
        }
    }
    // It is not one of the devices where the person is signed in.
    let (path, body) = &asks[1];
    let sessions = door.page(HERE, path, &owner.token, body).await.json();
    assert_eq!(sessions.as_array().unwrap().len(), 1);
    // Nor does anything else open `/mcp`.
    for token in [&owner.token, &access.renewal, &named, ""] {
        assert!(!works(&door, HERE, token).await);
    }
    let cookie = cookie(&door.db, HERE, &access.token);
    let request = Request::post("/mcp")
        .header(header::HOST, HERE)
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json");
    let answer = door.send(request.body("{}".into()).unwrap()).await;
    assert_eq!(answer.status, StatusCode::UNAUTHORIZED);
}

async fn administers(db: &Database, person: &Person) {
    sqlx::query!(
        "UPDATE accounts SET instance_admin = true WHERE id = $1",
        person.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

/// It can do what the person can, and not decide who can sign in as them, nor give or take a whole
/// workspace away. That holds inside as well, for whatever becomes a tool one day.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_is_refused_what_only_its_person_does() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = &business.owner;
    // Otherwise some of it would be refused to the person as well.
    administers(&door.db, owner).await;
    let program = Program::start(&door).await;
    let access = program.connect(owner).await;
    let link = program.link(&[]).await;

    let named = agent_inside(&access.token);
    let send = async |path: &str, body: &Value| {
        let request = Request::post(path)
            .header(header::HOST, HERE)
            .header(header::AUTHORIZATION, format!("Bearer {named}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string().into())
            .unwrap();
        Door::answer(&door.inside, request).await.status
    };
    assert_eq!(send("/api/workspaces", &actor(owner)).await, StatusCode::OK);
    let (actor, form) = (actor(owner), secret().unwrap());
    let to = business.admin.membership.to_string();
    for (path, body) in [
        (
            "/api/workspaces/{workspace_id}/transfer",
            owner.asks(
                json!({ "operation_id": secret().unwrap(), "membership_id": to, "from": "admin" }),
            ),
        ),
        (
            "/api/workspaces/{workspace_id}/delete",
            owner.asks(json!({ "operation_id": secret().unwrap() })),
        ),
        (
            "/api/workspaces/{workspace_id}/records/erase",
            owner.asks(json!({ "operation_id": secret().unwrap(), "ids": [to] })),
        ),
        (
            "/api/agent-access/answer",
            json!({ "actor": actor, "request": link, "allow": true }),
        ),
        (
            "/api/agent-access/preview",
            json!({ "actor": actor, "request": link }),
        ),
        (
            "/api/terminal-sign-in/answer",
            json!({ "actor": actor, "request": link, "allow": true }),
        ),
        (
            "/api/client-authorization/approve",
            json!({ "actor": actor, "challenge": "ab".repeat(32), "port": 49321 }),
        ),
        (
            "/api/account/password",
            json!({ "actor": actor, "current": "x", "password": "y", "form": form }),
        ),
        (
            "/api/accounts/reset",
            json!({ "actor": actor, "password": "x", "account_id": owner.account.to_string(), "secret": form }),
        ),
        (
            "/api/account/email",
            json!({ "actor": actor, "password": "x", "from": "one@example.com", "email": "other@example.com" }),
        ),
        (
            "/api/accounts/administrators",
            json!({ "actor": actor, "password": "x", "account_id": owner.account.to_string() }),
        ),
        (
            "/api/accounts/administrators/remove",
            json!({ "actor": actor, "password": "x", "account_id": owner.account.to_string() }),
        ),
    ] {
        let known = openapi_document().paths.paths.contains_key(path);
        assert!(known, "There is no {path}");
        let path = path.replace("{workspace_id}", &business.workspace.to_string());
        assert_eq!(send(&path, &body).await, StatusCode::FORBIDDEN, "{path}");
    }
}

/// Whoever comes second shows that two have it, and nobody can tell which one is the agent.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_code_or_a_renewal_that_comes_twice_ends_the_access() {
    let door = Door::open().await;
    let owner = Business::start(&door.db).await.owner;
    let program = Program::start(&door).await;

    let code = program.allowed(&owner).await;
    let first = access(&program.exchange(&code, &[]).await);
    let renewed = access(&program.renew(&first.renewal).await);
    assert!(works(&door, HERE, &renewed.token).await);
    let again = program.exchange(&code, &[]).await;
    assert_eq!(refusal(&again), "invalid_grant");
    for token in [&first.token, &renewed.token] {
        assert!(!works(&door, HERE, token).await);
    }
    assert_eq!(
        refusal(&program.renew(&renewed.renewal).await),
        "invalid_grant"
    );

    // Also one from long ago, and also from the only one who has it.
    let first = program.connect(&owner).await;
    let second = access(&program.renew(&first.renewal).await);
    let third = access(&program.renew(&second.renewal).await);
    let other = program.connect(&owner).await;
    assert!(works(&door, HERE, &third.token).await);
    assert_eq!(
        refusal(&program.renew(&first.renewal).await),
        "invalid_grant"
    );
    for token in [&first.token, &second.token, &third.token] {
        assert!(!works(&door, HERE, token).await);
    }
    assert_eq!(
        refusal(&program.renew(&third.renewal).await),
        "invalid_grant"
    );
    assert!(works(&door, HERE, &other.token).await);

    // At the same moment too.
    let code = program.allowed(&owner).await;
    let (one, two) = tokio::join!(program.exchange(&code, &[]), program.exchange(&code, &[]));
    ends(&door, one, two).await;
    let held = program.connect(&owner).await;
    let (one, two) = tokio::join!(program.renew(&held.renewal), program.renew(&held.renewal));
    ends(&door, one, two).await;
    assert!(!works(&door, HERE, &held.token).await);
}

/// One of the two got something, and it is worth nothing any more.
async fn ends(door: &Door, one: Answer, two: Answer) {
    let (given, refused) = if one.status == StatusCode::OK {
        (one, two)
    } else {
        (two, one)
    };
    assert_eq!(refusal(&refused), "invalid_grant");
    assert!(!works(door, HERE, &access(&given).token).await);
}

/// Whoever reads a code on its way cannot use it, and it is spent after one attempt.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_code_is_only_for_the_program_that_asked() {
    let door = Door::open().await;
    let owner = Business::start(&door.db).await.owner;
    let program = Program::start(&door).await;
    let other = Program::start(&door).await;
    for wrong in [
        ("code_verifier", other.verifier.as_str()),
        ("client_id", &other.client),
        ("redirect_uri", "http://127.0.0.1:49322/callback"),
    ] {
        let code = program.allowed(&owner).await;
        let refused = program.exchange(&code, &[wrong]).await;
        assert_eq!(refusal(&refused), "invalid_grant", "{wrong:?}");
        let spent = program.exchange(&code, &[]).await;
        assert_eq!(refusal(&spent), "invalid_grant", "{wrong:?}");
    }
    // The program did not collect it in time.
    let code = program.allowed(&owner).await;
    sqlx::query!(
        "UPDATE agent_requests SET code_expires_at = clock_timestamp() WHERE code_hash = $1",
        digest(&code),
    )
    .execute(door.db.pool().unwrap())
    .await
    .unwrap();
    let late = program.exchange(&code, &[]).await;
    assert_eq!(refusal(&late), "invalid_grant");
    // Only the program that has it renews it.
    let held = program.connect(&owner).await;
    assert_eq!(refusal(&other.renew(&held.renewal).await), "invalid_grant");
    assert!(works(&door, HERE, &held.token).await);
}

/// Otherwise a link of this instance could send someone anywhere, with or without a code.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_redirect_that_was_not_registered_gets_nothing() {
    let door = Door::open().await;
    let owner = Business::start(&door.db).await.owner;
    let program = Program::start(&door).await;
    let nowhere = format!("http://{HERE}/agent/invalid");
    for (name, value) in [
        ("redirect_uri", Some("http://127.0.0.1:49321/elsewhere")),
        ("redirect_uri", Some("https://evil.example/callback")),
        ("redirect_uri", None),
        ("client_id", Some("00000000-0000-4000-8000-000000000000")),
        ("client_id", Some("x")),
        ("client_id", None),
        ("response_type", Some("token")),
        ("code_challenge", None),
        ("code_challenge", Some("short")),
        ("code_challenge_method", Some("plain")),
        ("code_challenge_method", None),
        ("resource", Some("https://elsewhere.example/mcp")),
    ] {
        let answer = door.get(HERE, &program.asks(&[(name, value)])).await;
        assert_eq!(answer.location(), nowhere, "{name} {value:?}");
    }
    let twice = format!(
        "{}&redirect_uri=https%3A%2F%2Fevil.example",
        program.asks(&[])
    );
    assert_eq!(door.get(HERE, &twice).await.location(), nowhere);
    let shown = program.preview(&owner, "invalid").await;
    assert_eq!(shown.status, StatusCode::NOT_FOUND);

    // Some leave out what there is only one of here.
    assert_ne!(program.link(&[("resource", None)]).await, "invalid");
    // Its port is another one each time.
    let port = ("redirect_uri", Some("http://127.0.0.1:50111/callback"));
    let link = program.link(&[port]).await;
    let (to, _) = program.sent_back(&owner, &link, true).await;
    assert_eq!(to, "http://127.0.0.1:50111/callback");

    for redirects in [
        json!([]),
        json!(["http://evil.example/callback"]),
        json!([CALLBACK, "javascript:alert(1)"]),
        json!(vec![CALLBACK; 11]),
        json!([format!("https://a.example/{}", "x".repeat(1000))]),
    ] {
        let about = json!({ "client_name": "Chat", "redirect_uris": redirects });
        let refused = door.register(HERE, &about).await;
        assert_eq!(refusal(&refused), "invalid_redirect_uri", "{redirects}");
    }
}

const IP: &str = "203.0.113.24";
const DOMAIN: &str = "crm.example.com";

/// An address can end up with someone else, so none of them speaks for another.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_access_for_one_address_does_not_work_at_another() {
    let door = Door::at(Some("https://203.0.113.24")).await;
    let owner = Business::start(&door.db).await.owner;

    // Added while the server runs.
    assert_eq!(
        initialize(&door, DOMAIN, None).await.status,
        StatusCode::MISDIRECTED_REQUEST
    );
    door.origins.set_domain(PublicOrigin::of_domain(DOMAIN));
    let mut all = Vec::new();
    for host in [HERE, IP, DOMAIN] {
        let program = Program::with(&door, host, "Codex", CALLBACK).await;
        let held = program.connect(&owner).await;
        let held = access(&program.renew(&held.renewal).await);
        all.push((program, held));
    }
    for (program, held) in &all {
        for host in [HERE, IP, DOMAIN] {
            let own = host == program.host;
            assert_eq!(works(&door, host, &held.token).await, own, "{host}");
            if own {
                continue;
            }
            // Nor does what comes before an access, or after it.
            let elsewhere = Program {
                door: door.clone(),
                host,
                client: program.client.clone(),
                verifier: program.verifier.clone(),
                redirect: program.redirect.clone(),
            };
            assert_eq!(elsewhere.link(&[]).await, "invalid");
            let code = program.allowed(&owner).await;
            assert_eq!(
                refusal(&elsewhere.exchange(&code, &[]).await),
                "invalid_client"
            );
            assert_eq!(
                refusal(&elsewhere.renew(&held.renewal).await),
                "invalid_client"
            );
            // It says itself that it means another one.
            let resource = program.resource();
            let meant = elsewhere.exchange(&code, &[("resource", &resource)]).await;
            assert_eq!(refusal(&meant), "invalid_target");
        }
        assert!(works(&door, program.host, &held.token).await);
    }

    // No other name gets an answer, whatever it leads to, and no page of another site.
    let (program, held) = &all[1];
    for host in ["evil.example", "localhost.evil.example", "203.0.113.25"] {
        let answer = initialize(&door, host, Some(&held.token)).await;
        assert_eq!(answer.status, StatusCode::MISDIRECTED_REQUEST, "{host}");
    }
    for (path, kind) in [
        ("/mcp", "application/json"),
        ("/oauth/token", "application/x-www-form-urlencoded"),
        ("/oauth/register", "application/json"),
    ] {
        let request = Request::post(path)
            .header(header::HOST, program.host)
            .header(header::ORIGIN, "https://evil.example")
            .header(header::AUTHORIZATION, format!("Bearer {}", held.token))
            .header(header::CONTENT_TYPE, kind);
        let answer = door.send(request.body("{}".into()).unwrap()).await;
        assert_eq!(answer.status, StatusCode::FORBIDDEN, "{path}");
    }

    door.origins.set_domain(None);
    let answer = initialize(&door, DOMAIN, Some(&all[2].1.token)).await;
    assert_eq!(answer.status, StatusCode::MISDIRECTED_REQUEST);
}

/// Whoever refuses or does nothing leaves a program with nothing, and everyone hears how it ended.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_request_ends_clearly_whatever_someone_does() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let program = Program::start(&door).await;

    // A program on this machine waits, so it hears of it.
    let link = program.link(&[]).await;
    let (to, said) = program.sent_back(owner, &link, false).await;
    assert_eq!(to, CALLBACK);
    assert_eq!(said["error"], "access_denied");
    assert_eq!(said["state"], "its own state");
    assert!(!said.contains_key("code"));
    // The same answer again, because the first may have got lost.
    program.sent_back(owner, &link, false).await;
    let refused = (StatusCode::GONE, json!({ "error": "sign_in_refused" }));
    assert_eq!(gone(&program.answer(owner, &link, true).await), refused);
    assert_eq!(gone(&program.preview(owner, &link).await), refused);

    // A website could be anything, so nobody goes there after they refused it.
    let website = Program::with(&door, HERE, "Chat", "https://chat.example/back").await;
    let link = website.link(&[]).await;
    let shown = website.preview(owner, &link).await.json();
    assert_eq!(shown["goes_to"], "chat.example");
    let answer = website.answer(owner, &link, false).await;
    assert_eq!(answer.json(), json!({ "go_to": null }));
    let link = website.link(&[]).await;
    let (to, _) = website.sent_back(owner, &link, true).await;
    assert_eq!(to, "https://chat.example/back");

    // Whoever closes the page allowed nothing, and the link is over soon.
    let link = program.link(&[]).await;
    for _ in 0..2 {
        assert_eq!(program.preview(owner, &link).await.status, StatusCode::OK);
    }
    sqlx::query!(
        "UPDATE agent_requests SET expires_at = clock_timestamp() WHERE link_hash = $1",
        digest(&link),
    )
    .execute(door.db.pool().unwrap())
    .await
    .unwrap();
    let expired = (StatusCode::GONE, json!({ "error": "sign_in_expired" }));
    assert_eq!(gone(&program.preview(owner, &link).await), expired);
    assert_eq!(gone(&program.answer(owner, &link, true).await), expired);

    // Allowed twice from the same page, because the first answer got lost. The last code counts.
    let link = program.link(&[]).await;
    let before = program.sent_back(owner, &link, true).await.1["code"].clone();
    let code = program.sent_back(owner, &link, true).await.1["code"].clone();
    let used = (StatusCode::GONE, json!({ "error": "sign_in_used" }));
    assert_eq!(gone(&program.answer(admin, &link, true).await), used);
    let stale = program.exchange(&before, &[]).await;
    assert_eq!(refusal(&stale), "invalid_grant");
    let held = access(&program.exchange(&code, &[]).await);
    // The program was faster than the page.
    let answer = program.answer(owner, &link, true).await;
    assert_eq!(answer.json(), json!({ "go_to": null }));
    assert_eq!(gone(&program.answer(admin, &link, true).await), used);
    assert!(works(&door, HERE, &held.token).await);

    // This one could not prove that it asked, so nobody says that it is connected.
    let link = program.link(&[]).await;
    let code = program.sent_back(owner, &link, true).await.1["code"].clone();
    let refused = program.exchange(&code, &[("code_verifier", "wrong")]).await;
    assert_eq!(refusal(&refused), "invalid_grant");
    assert_eq!(gone(&program.answer(owner, &link, true).await), used);

    let unknown = program.preview(owner, &secret().unwrap()).await;
    assert_eq!(
        gone(&unknown),
        (StatusCode::NOT_FOUND, json!({ "error": "sign_in_unknown" }))
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_password_and_time_end_an_access() {
    let door = Door::open().await;
    let pool = door.db.pool().unwrap();
    let program = Program::start(&door).await;
    let someone = accounts::Person::start(&door.db).await;
    let actor: AccountContext = accounts::read(someone.actor.clone());
    let owner = Business::start(&door.db).await.owner;
    let other = program.connect(&owner).await;
    // They need no workspace to allow an agent.
    let person = Person {
        account: someone.account,
        membership: someone.account,
        token: someone.token.clone(),
        context: super::context(
            &actor.instance_id,
            someone.account,
            someone.account,
            someone.account,
        ),
    };
    let held = program.connect(&person).await;
    let allowed = program.allowed(&person).await;
    let body = json!({
        "actor": someone.actor, "current": accounts::OLD, "password": accounts::NEW,
        "form": secret().unwrap(),
    });
    let changed = door
        .page(HERE, "/api/account/password", &someone.token, &body)
        .await;
    assert_eq!(changed.status, StatusCode::NO_CONTENT, "{}", changed.body);
    assert!(!works(&door, HERE, &held.token).await);
    assert_eq!(
        refusal(&program.renew(&held.renewal).await),
        "invalid_grant"
    );
    // The browser that changed it stays, and what it had allowed before does not.
    assert_eq!(
        refusal(&program.exchange(&allowed, &[]).await),
        "invalid_grant"
    );
    assert!(works(&door, HERE, &other.token).await);

    // It outlives the browser, and ends by itself only after nobody used it for long.
    sqlx::query!("DELETE FROM sessions WHERE kind = 'browser'")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query!("UPDATE sessions SET expires_at = clock_timestamp()")
        .execute(pool)
        .await
        .unwrap();
    assert!(!works(&door, HERE, &other.token).await, "The hour is over");
    let renewed = access(&program.renew(&other.renewal).await);
    assert!(works(&door, HERE, &renewed.token).await);
    let unused = async |days: i32| {
        sqlx::query!(
            "UPDATE agents SET used_at = clock_timestamp() - make_interval(days => $1)",
            days,
        )
        .execute(pool)
        .await
        .unwrap();
    };
    unused(89).await;
    assert!(works(&door, HERE, &renewed.token).await);
    // That counted as use.
    let fresh = sqlx::query_scalar!(
        r#"SELECT used_at > clock_timestamp() - interval '1 minute' AS "fresh!" FROM agents"#
    );
    assert!(fresh.fetch_one(pool).await.unwrap());
    unused(91).await;
    let refused = program.renew(&renewed.renewal).await;
    assert_eq!(refusal(&refused), "invalid_grant");
    assert!(!works(&door, HERE, &renewed.token).await);
}

/// Someone sees what works for them and ends it at once, and nobody else sees or ends it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn only_the_person_sees_and_disconnects_their_agents() {
    let door = Door::open().await;
    let Business { owner, admin, .. } = Business::start(&door.db).await;
    // Whoever runs the instance is told no more than anyone else.
    administers(&door.db, &admin).await;
    let list = async |who: &Person| {
        let answer = door
            .page(HERE, "/api/agents", &who.token, &actor(who))
            .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.body);
        answer.json().as_array().unwrap().clone()
    };
    let disconnect = async |who: &Person, id: &str| {
        let body = json!({ "actor": actor(who), "agent_id": id });
        let answer = door
            .page(HERE, "/api/agents/disconnect", &who.token, &body)
            .await;
        assert_eq!(answer.status, StatusCode::NO_CONTENT, "{}", answer.body);
    };
    assert_eq!(list(&owner).await, [] as [Value; 0]);
    let marks = async || (mark(&door.db, &owner).await, mark(&door.db, &admin).await);
    let before = marks().await;

    let code = Program::start(&door).await;
    let chat = "https://chat.example/back";
    let chat = Program::with(&door, HERE, "Chat", chat).await;
    let (first, second) = (code.connect(&owner).await, chat.connect(&owner).await);
    // A page of theirs reads the list again, and one of somebody else hears nothing.
    let connected = marks().await;
    assert_ne!(connected.0, before.0);
    assert_eq!(connected.1, before.1);
    let theirs = code.connect(&admin).await;

    // The latest comes first.
    let mine = list(&owner).await;
    let shown = |agent: &Value| [agent["name"].clone(), agent["goes_to"].clone()];
    assert_eq!(
        mine.iter().map(shown).collect::<Vec<_>>(),
        [
            [json!("Chat"), json!("chat.example")],
            [json!("Claude Code (snowblocks)"), Value::Null],
        ]
    );
    for agent in &mine {
        for time in ["created_at", "used_at"] {
            assert!(agent[time].as_str().unwrap().ends_with('Z'), "{agent}");
        }
        assert_eq!(agent["current"], false, "A browser asks");
    }
    let others = list(&admin).await;
    assert_eq!(others.len(), 1, "{others:?}");

    let id = mine[1]["id"].as_str().unwrap();
    for (who, id) in [
        (&admin, id),
        (&owner, others[0]["id"].as_str().unwrap()),
        (&owner, "none"),
    ] {
        disconnect(who, id).await;
    }
    for access in [&first, &second, &theirs] {
        assert!(works(&door, HERE, &access.token).await);
    }

    // Its access is new, and good for an hour.
    let fresh = access(&code.renew(&first.renewal).await);
    disconnect(&owner, id).await;
    for access in [&first, &fresh] {
        assert!(!works(&door, HERE, &access.token).await);
    }
    let refused = code.renew(&fresh.renewal).await;
    assert_eq!(refusal(&refused), "invalid_grant");
    assert_eq!(list(&owner).await.len(), 1);
    assert_ne!(marks().await.0, connected.0);
    disconnect(&owner, id).await;
    for access in [&second, &theirs] {
        assert!(works(&door, HERE, &access.token).await);
    }

    // One that can never renew its access again is not called connected.
    for (days, shown) in [(89, 1), (91, 0)] {
        sqlx::query!(
            "UPDATE agents SET used_at = clock_timestamp() - make_interval(days => $1)",
            days,
        )
        .execute(door.db.pool().unwrap())
        .await
        .unwrap();
        assert_eq!(list(&owner).await.len(), shown, "{days} days");
    }
}

/// Strangers can register and ask as often as they like, and leave nothing behind.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn registrations_and_requests_have_limits_and_old_ones_go() {
    let door = Door::open().await;
    let pool = door.db.pool().unwrap();
    let owner = Business::start(&door.db).await.owner;
    let used = Program::start(&door).await;
    let held = used.connect(&owner).await;
    let asked = Program::start(&door).await;
    let link = asked.link(&[]).await;
    let idle = Program::start(&door).await;
    // Someone disconnected this one. It keeps the ID that it registered with.
    let ended = Program::start(&door).await;
    let code = ended.allowed(&owner).await;
    access(&ended.exchange(&code, &[]).await);
    ended.exchange(&code, &[]).await;

    let about = json!({ "client_name": "Flood", "redirect_uris": [CALLBACK] });
    let mut made = 4;
    let limited = loop {
        let answer = door.register(HERE, &about).await;
        if answer.status != StatusCode::CREATED || made > 60 {
            break answer;
        }
        made += 1;
    };
    assert_eq!(made, 60);
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.json()["error"], "temporarily_unavailable");
    let mut made = 3;
    let limited = loop {
        let answer = door.get(HERE, &idle.asks(&[])).await;
        if answer.status != StatusCode::SEE_OTHER || made > 60 {
            break answer;
        }
        made += 1;
    };
    assert_eq!(made, 60);
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    // Whoever has an access already does not notice.
    let held = access(&used.renew(&held.renewal).await);

    // What is old and without access goes, and the rest stays.
    sqlx::query!("UPDATE agent_clients SET created_at = created_at - interval '25 hours'")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query!(
        "UPDATE agent_requests SET expires_at = expires_at - interval '2 hours'
        WHERE link_hash <> $1",
        digest(&link),
    )
    .execute(pool)
    .await
    .unwrap();
    let recent = Program::with(&door, HERE, "Recent", CALLBACK);
    // The limit counts for a minute.
    sqlx::query!("DELETE FROM attempts")
        .execute(pool)
        .await
        .unwrap();
    let recent = recent.await;
    let tidying = tokio::spawn(tidy(door.db.clone()));
    let left = async || {
        sqlx::query_scalar!("SELECT id::text AS \"id!\" FROM agent_clients")
            .fetch_all(pool)
            .await
            .unwrap()
    };
    let started = tokio::time::Instant::now();
    while left().await.len() > 4 {
        assert!(started.elapsed().as_secs() < 4, "They are still there");
        tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    }
    tidying.abort();
    let mut left = left().await;
    left.sort();
    let mut expected = [
        used.client.clone(),
        asked.client.clone(),
        recent.client,
        ended.client.clone(),
    ];
    expected.sort();
    assert_eq!(left, expected);
    assert!(works(&door, HERE, &held.token).await);
    assert_eq!(asked.preview(&owner, &link).await.status, StatusCode::OK);
    // So it can connect again with it.
    let again = ended.connect(&owner).await;
    assert!(works(&door, HERE, &again.token).await);
}
