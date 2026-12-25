//! An agent that someone uses already. It connects as every agent does, and its access is thrown
//! away, so it never asks for anything here.
use reqwest::redirect::Policy;
use reqwest::{Client, Response, header};
use serde_json::{Value, json};
use snowblocks_cli::{Outcome, Problem};
use snowblocks_server::api::{AnswerAgent, AnsweredAgent};
use url::{Url, form_urlencoded};

use super::Seed;

/// As the program calls itself, with the name of its entry.
const AGENTS: [(&str, &str); 1] = [("nora", "Claude Code (snowblocks)")];

/// Nothing listens there, and nobody goes there.
const BACK: &str = "http://127.0.0.1:45999/callback";
/// The example of RFC 7636. A real program draws its own.
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

pub(super) async fn fill(seed: &Seed<'_>) -> Result<(), Outcome> {
    let http = Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .build();
    let http = http.map_err(broken)?;
    for (person, name) in AGENTS {
        connect(seed, &http, person, name).await?;
    }
    Ok(())
}

async fn connect(seed: &Seed<'_>, http: &Client, person: &str, name: &str) -> Result<(), Outcome> {
    let at = format!("http://{}", seed.app.authority());
    let program = json!({ "client_name": name, "redirect_uris": [BACK] });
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
        actor: seed.actor(person).await?,
        request: page.rsplit('/').next().unwrap_or_default().to_owned(),
        allow: true,
    };
    let answered: AnsweredAgent = seed.call("answerAgent", Some(person), &answer).await?;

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
    sent(access.send().await).map(drop)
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
        format!("No agent could be connected: {error}."),
        "Correct the seed.",
    ))
}
