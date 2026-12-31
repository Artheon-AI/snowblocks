//! An agent that someone uses already. It connects as every agent does. Its access is thrown away
//! at the end of the seed, so later it never asks for anything here.
use reqwest::redirect::Policy;
use reqwest::{Client, Response, header};
use serde_json::{Value, json};
use snowblocks_cli::{Outcome, Problem};
use snowblocks_server::api::{AnswerAgent, AnsweredAgent};
use url::{Url, form_urlencoded};

use super::Seed;

/// Whose it is, and what the program calls itself, with the name of its entry.
pub(super) const PERSON: &str = "nora";
pub(super) const NAME: &str = "Claude Code (snowblocks)";

/// The version of the Model Context Protocol that it speaks.
const PROTOCOL: &str = "2026-07-28";

/// Nothing listens there, and nobody goes there.
const BACK: &str = "http://127.0.0.1:45999/callback";
/// The example of RFC 7636. A real program draws its own.
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

pub(super) struct Agent {
    http: Client,
    at: String,
    access: String,
}

impl Agent {
    /// Use one tool, as the program would.
    pub(super) async fn call(&self, tool: &str, arguments: Value) -> Result<String, Outcome> {
        let method = "tools/call";
        let body = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": method,
            "params": {
                "name": tool,
                "arguments": arguments,
                "_meta": {
                    "io.modelcontextprotocol/protocolVersion": PROTOCOL,
                    "io.modelcontextprotocol/clientInfo": { "name": NAME, "version": "1" },
                    "io.modelcontextprotocol/clientCapabilities": {},
                },
            },
        });
        let asked = self
            .http
            .post(format!("{}/mcp", self.at))
            .bearer_auth(&self.access)
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::CONTENT_TYPE, "application/json")
            .header("mcp-protocol-version", PROTOCOL)
            .header("mcp-method", method)
            .header("mcp-name", tool)
            .body(body.to_string());
        let said = json_of(sent(asked.send().await)?).await?;
        if said["result"]["structuredContent"].is_null() || said["result"]["isError"] == true {
            return Err(broken(format!("{tool} answered {said}")));
        }
        said["result"]["structuredContent"]["change"]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| broken("it made no change"))
    }
}

pub(super) async fn fill(seed: &Seed<'_>) -> Result<Agent, Outcome> {
    let http = Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .build();
    let http = http.map_err(broken)?;
    let at = format!("http://{}", seed.app.authority());
    let program = json!({ "client_name": NAME, "redirect_uris": [BACK] });
    let made = http
        .post(format!("{at}/oauth/register"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(program.to_string());
    let made = json_of(sent(made.send().await)?).await?;
    let id = made["client_id"].as_str().unwrap_or_default();

    let asked = form(&[
        ("response_type", "code"),
        ("client_id", id),
        ("redirect_uri", BACK),
        ("code_challenge", CHALLENGE),
        ("code_challenge_method", "S256"),
    ]);
    let asked = http.get(format!("{at}/oauth/authorize?{asked}"));
    let page = sent(asked.send().await)?;
    let page = page.headers().get(header::LOCATION);
    let page = page.and_then(|page| page.to_str().ok()).unwrap_or_default();
    let answer = AnswerAgent {
        actor: seed.actor(PERSON).await?,
        request: page.rsplit('/').next().unwrap_or_default().to_owned(),
        allow: true,
    };
    let answered: AnsweredAgent = seed.call("answerAgent", Some(PERSON), &answer).await?;

    let back = answered.go_to.and_then(|back| Url::parse(&back).ok());
    let code = back.and_then(|back| {
        let mut all = back.query_pairs();
        all.find_map(|(name, value)| (name == "code").then(|| value.into_owned()))
    });
    let given = form(&[
        ("grant_type", "authorization_code"),
        ("client_id", id),
        ("redirect_uri", BACK),
        ("code", &code.unwrap_or_default()),
        ("code_verifier", VERIFIER),
    ]);
    let access = http
        .post(format!("{at}/oauth/token"))
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(given);
    let mut access = json_of(sent(access.send().await)?).await?;
    let Value::String(access) = access["access_token"].take() else {
        return Err(broken("it got no access"));
    };
    Ok(Agent { http, at, access })
}

fn form(fields: &[(&str, &str)]) -> String {
    form_urlencoded::Serializer::new(String::new())
        .extend_pairs(fields)
        .finish()
}

fn sent(answer: reqwest::Result<Response>) -> Result<Response, Outcome> {
    answer.and_then(Response::error_for_status).map_err(broken)
}

async fn json_of(answer: Response) -> Result<Value, Outcome> {
    serde_json::from_slice(&answer.bytes().await.map_err(broken)?).map_err(broken)
}

fn broken(error: impl std::fmt::Display) -> Outcome {
    Outcome::Unknown(Problem::new(
        "seed_unfinished",
        format!("The agent could not do its part: {error}."),
        "Correct the seed.",
    ))
}
