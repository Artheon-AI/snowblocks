//! A server as a program, a browser or a stranger reaches it, and a program that asks it for access.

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

use crate::config::ServerConfig;
use crate::database_tests::startup::empty;
use crate::database_tests::{Person, cookie};
use crate::origin::{Origins, PublicOrigin};
use crate::platform::{Database, MIGRATOR, operator, secret};
use crate::router::{inside, router};
use crate::versions::Versions;

pub(super) const HERE: &str = "127.0.0.1:4010";
pub(super) const CALLBACK: &str = "http://127.0.0.1:49321/callback";

/// One server, as whoever knows its address reaches it.
#[derive(Clone)]
pub(super) struct Door {
    pub(super) db: Database,
    pub(super) router: Router,
    /// Behind `/mcp`, where the network does not lead.
    pub(super) inside: Router,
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
    pub(super) fn location(&self) -> &str {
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
        Self::configured(public, None).await
    }

    pub(super) async fn configured(
        public: Option<&str>,
        files: Option<std::path::PathBuf>,
    ) -> Self {
        let (place, _) = empty(&MIGRATOR).await;
        let db = operator(&place).await.unwrap();
        // Until then an instance says of nobody who they are.
        sqlx::query!("UPDATE installation SET claimed = true")
            .execute(db.pool().unwrap())
            .await
            .unwrap();
        let mut config = ServerConfig::from_vars(|_| None).unwrap();
        config.files = files;
        if config.files.is_some() {
            crate::uploads::Store::new(config.files.clone())
                .start(db.pool().unwrap())
                .await
                .unwrap();
        }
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

    pub(super) async fn answer(router: &Router, request: Request<Body>) -> Answer {
        let answer = router.clone().call(request).await.unwrap();
        let (parts, body) = answer.into_parts();
        let body = to_bytes(body, usize::MAX).await.unwrap();
        Answer {
            status: parts.status,
            headers: parts.headers,
            body: String::from_utf8_lossy(&body).into_owned(),
        }
    }

    pub(super) async fn get(&self, host: &str, path: &str) -> Answer {
        let request = Request::get(path).header(header::HOST, host);
        self.send(request.body(Body::empty()).unwrap()).await
    }

    /// What a page of the app sends for whoever is signed in with this session.
    pub(super) async fn page(&self, host: &str, path: &str, session: &str, body: &Value) -> Answer {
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
    pub(super) async fn native(&self, path: &str, bearer: &str, body: &Value) -> Answer {
        let request = Request::post(path)
            .header(header::HOST, HERE)
            .header(header::AUTHORIZATION, format!("Bearer {bearer}"))
            .header(header::CONTENT_TYPE, "application/json");
        self.send(request.body(body.to_string().into()).unwrap())
            .await
    }

    pub(super) async fn register(&self, host: &str, about: &Value) -> Answer {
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
    pub(super) client: String,
    pub(super) verifier: String,
    pub(super) redirect: String,
}

/// What a program holds after someone allowed it.
pub(super) struct Access {
    pub(super) token: String,
    pub(super) renewal: String,
}

pub(super) fn access(answer: &Answer) -> Access {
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
pub(super) fn refusal(answer: &Answer) -> String {
    assert!(answer.status.is_client_error(), "{}", answer.body);
    answer.json()["error"].as_str().unwrap().to_owned()
}

impl Program {
    pub(super) async fn start(door: &Door) -> Self {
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

    pub(super) fn resource(&self) -> String {
        let scheme = if self.host.starts_with("127.") {
            "http"
        } else {
            "https"
        };
        format!("{scheme}://{}/mcp", self.host)
    }

    /// What its link asks for, with some of it replaced or left out.
    pub(super) fn asks(&self, instead: &[(&str, Option<&str>)]) -> String {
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
    pub(super) async fn link(&self, instead: &[(&str, Option<&str>)]) -> String {
        let answer = self.door.get(self.host, &self.asks(instead)).await;
        let page = answer.location();
        let (_, link) = page.split_once("/agent/").unwrap();
        link.to_owned()
    }

    pub(super) async fn answer(&self, who: &Person, link: &str, allow: bool) -> Answer {
        let body = json!({ "actor": actor(who), "request": link, "allow": allow });
        self.door
            .page(self.host, "/api/agent-access/answer", &who.token, &body)
            .await
    }

    /// What the page shows for this link.
    pub(super) async fn preview(&self, who: &Person, link: &str) -> Answer {
        let body = json!({ "actor": actor(who), "request": link });
        self.door
            .page(self.host, "/api/agent-access/preview", &who.token, &body)
            .await
    }

    /// Where the page goes after someone answered, and what it says there.
    pub(super) async fn sent_back(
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
    pub(super) async fn allowed(&self, who: &Person) -> String {
        let link = self.link(&[]).await;
        self.sent_back(who, &link, true).await.1["code"].clone()
    }

    pub(super) async fn exchange(&self, code: &str, instead: &[(&str, &str)]) -> Answer {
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

    pub(super) async fn renew(&self, renewal: &str) -> Answer {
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

pub(super) fn actor(who: &Person) -> Value {
    let actor = &who.context.actor;
    json!({ "instance_id": actor.instance_id, "account_id": actor.account_id })
}

/// Whether `/mcp` takes this access. Anything else about the request is right.
pub(super) async fn works(door: &Door, host: &str, token: &str) -> bool {
    let answer = initialize(door, host, Some(token)).await;
    match answer.status {
        StatusCode::OK => true,
        StatusCode::UNAUTHORIZED => false,
        status => panic!("{status}: {}", answer.body),
    }
}

pub(super) async fn initialize(door: &Door, host: &str, token: Option<&str>) -> Answer {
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
