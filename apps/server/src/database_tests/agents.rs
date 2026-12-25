//! How an agent gets access to what a person can do, and what ends it.
//!
//! Everything here goes through the router, as a program, a browser or a stranger would send it.
//! After a change to `agents` or to the guards in `router.rs`, take each protection away once and
//! watch its test fail.
use std::collections::HashMap;

use axum::Router;
use axum::body::{Body, to_bytes};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use http::{HeaderMap, Method, Request, StatusCode, header};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::Service;
use url::{Url, form_urlencoded};

use super::{Business, Person, connect};
use crate::config::ServerConfig;
use crate::origin::{Origins, PublicOrigin};
use crate::platform::{Database, secret, session_name};
use crate::router::router;

const HERE: &str = "127.0.0.1:4010";
const CALLBACK: &str = "http://127.0.0.1:49321/callback";

/// One server, as whoever knows its address reaches it.
#[derive(Clone)]
pub(super) struct Door {
    pub(super) db: Database,
    router: Router,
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
    pub(super) async fn open(db: Database) -> Self {
        Self::at(db, None).await
    }

    /// Also at this address, which the operator set.
    pub(super) async fn at(db: Database, public: Option<&str>) -> Self {
        // Until then an instance says of nobody who they are.
        sqlx::query!("UPDATE installation SET claimed = true")
            .execute(db.pool().unwrap())
            .await
            .unwrap();
        let config = ServerConfig::from_vars(|_| None).unwrap();
        let public = public.map(|origin| PublicOrigin::parse(origin).unwrap());
        let origins = Origins::new(public, None);
        Self {
            router: router(&config, origins.clone(), db.clone()),
            db,
            origins,
        }
    }

    pub(super) async fn send(&self, request: Request<Body>) -> Answer {
        let answer = self.router.clone().call(request).await.unwrap();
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
        let cookie = format!("{}={session}", session_name(self.db.id().unwrap()));
        let request = Request::post(path)
            .header(header::HOST, host)
            .header(header::ORIGIN, format!("{scheme}://{host}"))
            .header("sec-fetch-site", "same-origin")
            .header(header::COOKIE, cookie)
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
    let door = Door::open(connect().await).await;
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
    let body = json!({ "actor": actor(&owner), "request": link });
    let shown = door
        .page(HERE, "/api/agent-access/preview", &owner.token, &body)
        .await;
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
