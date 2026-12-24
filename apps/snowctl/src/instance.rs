//! Sends one operation to the instance and reads what became of it.
use std::time::Duration;

use reqwest::header::{CONTENT_TYPE, COOKIE, SET_COOKIE};
use reqwest::{Client, Method, Url, redirect};
use serde_json::{Map, Value};

use crate::meaning;
use crate::operations::{Operation, option};
use crate::outcome::{Outcome, Problem};

/// The instance answers within twelve seconds, also when it only says that it cannot.
const PATIENCE: Duration = Duration::from_secs(30);

/// The values of one command, each where the operation expects it.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Request {
    pub(crate) path: Vec<(String, String)>,
    pub(crate) query: Vec<(String, String)>,
    pub(crate) body: Option<Value>,
}

/// What happened to the session of whoever ran the command.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum SessionChange {
    Began(String),
    Ended,
}

pub(crate) struct Instance {
    url: Url,
    client: Client,
}

impl Instance {
    /// Only on this computer, because a password would cross a network in the clear.
    pub(crate) fn at(address: &str) -> Result<Self, Problem> {
        let next = "Use an address such as http://127.0.0.1:3001, with --url, SNOWBLOCKS_API_URL \
                    or SNOWBLOCKS_PORT.";
        let refuse = |message| Problem::new("invalid_address", message, next);
        let authority = address
            .strip_prefix("http://")
            .map(|rest| rest.trim_end_matches('/'))
            .filter(|authority| snowblocks_local::is_local_authority("http", authority))
            .ok_or_else(|| {
                refuse("snowctl only reaches an instance over HTTP on this computer.")
            })?;
        let url = Url::parse(&format!("http://{authority}"))
            .map_err(|_| refuse("This address cannot be read."))?;
        let client = Client::builder()
            .no_proxy()
            .redirect(redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(PATIENCE)
            .user_agent("snowctl")
            .build()
            .map_err(|error| Problem::new("no_client", error.to_string(), "Try again."))?;
        Ok(Self { url, client })
    }

    pub(crate) fn authority(&self) -> &str {
        self.url.authority()
    }

    pub(crate) async fn send(
        &self,
        operation: &Operation,
        request: &Request,
        cookie: Option<&str>,
    ) -> (Outcome, Option<SessionChange>) {
        let method = Method::from_bytes(operation.method.as_bytes()).unwrap_or(Method::POST);
        let mut call = self
            .client
            .request(method, self.address(operation, request));
        if let Some(cookie) = cookie {
            call = call.header(COOKIE, cookie);
        }
        if let Some(body) = &request.body {
            call = call
                .header(CONTENT_TYPE, "application/json")
                .body(body.to_string());
        }
        let response = match call.send().await {
            Ok(response) => response,
            Err(error) if error.is_connect() || error.is_builder() => {
                return (Outcome::NotRun(self.nobody()), None);
            }
            Err(_) => return (unknown(operation, "The answer never came."), None),
        };
        // It counts even if the rest of the answer is lost.
        let session = response
            .headers()
            .get(SET_COOKIE)
            .and_then(|value| value.to_str().ok())
            .and_then(session_change);
        let status = response.status().as_u16();
        let outcome = match response.text().await {
            Ok(body) => read(operation, status, &body, cookie.is_some()),
            Err(_) => unknown(operation, "The answer broke off."),
        };
        (outcome, session)
    }

    fn address(&self, operation: &Operation, request: &Request) -> Url {
        let mut url = self.url.clone();
        if let Ok(mut path) = url.path_segments_mut() {
            path.clear();
            for part in operation.path.split('/').skip(1) {
                let value = request
                    .path
                    .iter()
                    .find(|(name, _)| part == format!("{{{name}}}"));
                path.push(value.map_or(part, |(_, value)| value));
            }
        }
        if !request.query.is_empty() {
            url.query_pairs_mut().extend_pairs(&request.query);
        }
        url
    }

    fn nobody(&self) -> Problem {
        Problem::new(
            "no_instance",
            format!("Nobody answers at {}, so nothing was sent.", self.url),
            "Start the instance of this checkout with just dev, or name another one with --url.",
        )
    }
}

/// Only a reason from the instance is a refusal. A server error or an answer that this operation
/// never gives says nothing about what was done.
fn read(operation: &Operation, status: u16, body: &str, signed_in: bool) -> Outcome {
    let json = serde_json::from_str::<Value>(body).ok();
    if (200..300).contains(&status) {
        let expected = operation.answers.get(&status);
        return match (expected.map(|answer| answer.has_body), json) {
            (Some(true), Some(answer)) => Outcome::Done(without_session(answer)),
            (Some(false), _) if body.is_empty() => Outcome::Done(Value::Null),
            _ => unknown(operation, "Something else than this app answered."),
        };
    }
    let reason = json.as_ref().and_then(|answer| answer["error"].as_str());
    match reason {
        Some(reason) if (400..500).contains(&status) => Outcome::Refused {
            reason: reason.to_owned(),
            status,
            next: after_refusal(operation, reason, status, signed_in),
            more: Map::new(),
        },
        _ => {
            let said = reason.map(|reason| format!(", with the reason {reason}"));
            let said = said.unwrap_or_default();
            unknown(operation, &format!("The answer was HTTP {status}{said}."))
        }
    }
}

/// The session of a desktop app opens the account, so it is never shown.
fn without_session(mut answer: Value) -> Value {
    if let Some(token) = answer.get_mut("token") {
        *token = "(hidden)".into();
    }
    answer
}

fn unknown(operation: &Operation, message: &str) -> Outcome {
    let secrets = operation.fields.iter().map(|field| field.name.as_str());
    let secrets: Vec<_> = secrets
        .filter(|name| meaning::left_out(name))
        .map(option)
        .collect();
    let next = if operation.reads() {
        "Run it again. It changes nothing.".to_owned()
    } else if operation.repeatable() {
        let first = if secrets.is_empty() {
            "Run the command in repeat.".to_owned()
        } else {
            let secrets = secrets.join(" and ");
            format!("Run the command in repeat, with the same {secrets} as before.")
        };
        format!(
            "{first} It sends exactly the same again, which is never done twice, and the answer \
             says what became of it."
        )
    } else {
        "It may have been done. Read the current state before you run it again.".to_owned()
    };
    Outcome::Unknown(Problem::new("no_answer", message, next))
}

fn after_refusal(operation: &Operation, reason: &str, status: u16, signed_in: bool) -> String {
    let described = operation
        .answers
        .get(&status)
        .map_or("", |answer| answer.description.as_str());
    let help = format!("snowctl {} --help shows what it takes.", operation.id);
    let advice = match reason {
        "unauthorized" if signed_in => {
            "The session ended or the account is another one. Sign in again with snowctl signIn, \
             and check the instance and account IDs."
        }
        "unauthorized" => "Say who does it with --as, after snowctl signIn.",
        "invalid_credentials" => "Check the username, the password and the instance ID.",
        "forbidden" => "This person may not do it here. Use --as with someone who may.",
        "rate_limited" | "busy" => "Wait a minute and run it again.",
        "too_many_today" => "Wait until tomorrow, or start from a new database.",
        "invalid_request" => "The values do not fit together or have another form.",
        _ if status == 409 => "Read the current state and decide again from there.",
        _ => "Check the values.",
    };
    [described, advice, &help]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Keep what a browser would keep: the cookie without its attributes. An empty one ends it.
fn session_change(header: &str) -> Option<SessionChange> {
    let cookie = header.split(';').next()?.trim();
    let (_, value) = cookie.split_once('=')?;
    Some(if value.is_empty() {
        SessionChange::Ended
    } else {
        SessionChange::Began(cookie.to_owned())
    })
}
