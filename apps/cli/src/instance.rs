//! Sends one operation to the instance and reads what became of it.
use std::time::Duration;

use reqwest::header::{CONTENT_TYPE, COOKIE, SET_COOKIE};
use reqwest::{Certificate, Client, Method, Url, redirect};
use serde_json::{Map, Value};
use snowblocks_local::{AddressError, InstanceAddress};

use crate::operations::{Operation, option};
use crate::outcome::{Outcome, Problem};
use crate::program::Words;
use crate::session::Session;
use crate::{meaning, refusal};

/// The instance answers within twelve seconds, also when it only says that it cannot.
const PATIENCE: Duration = Duration::from_secs(30);
/// The same for a request that brings a picture, which takes a while on a slow connection. The
/// instance gives up a little earlier.
const PICTURE_PATIENCE: Duration = Duration::from_secs(65);
/// No other request is longer than this.
const TEXT: usize = 8 * 1024;

/// The values of one command, each where the operation expects it.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Request {
    pub(crate) path: Vec<(String, String)>,
    pub(crate) query: Vec<(String, String)>,
    pub(crate) body: Option<Value>,
}

/// The server waits for its database, and goes on by itself once it is there.
pub const STARTING: &str = "starting";
/// Its database cannot be used, and no waiting changes that.
pub const NEEDS_ATTENTION: &str = "needs_attention";
/// It is being updated, and goes on by itself with this version or another.
pub(crate) const UPDATING: &str = "updating";
/// Something in front of the instance answers, and the instance does not. It may be starting anew.
pub(crate) const AWAY: &str = "away";
/// Nobody answers at the address at all.
pub(crate) const NOBODY: &str = "no_instance";

pub(crate) struct Instance {
    pub(crate) address: InstanceAddress,
    url: Url,
    client: Client,
    words: &'static Words,
}

impl Instance {
    /// Another machine needs HTTPS, because a session would cross a network in the clear. There is
    /// no way around the check of its certificate.
    pub(crate) fn at(address: &str, words: &'static Words) -> Result<Self, Problem> {
        let address = self::address(address)?;
        let no_client =
            |error: reqwest::Error| Problem::new("no_client", error.to_string(), "Try again.");
        let url = Url::parse(&address.origin).map_err(|_| {
            let message = "This address cannot be read.";
            Problem::new("invalid_address", message, "Check it for a mistake.")
        })?;
        let mut client = Client::builder()
            .redirect(redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(PATIENCE)
            .user_agent("snowblocks");
        if address.local {
            client = client.no_proxy();
        }
        if url.scheme() == "https" {
            for certificate in more_certificates()? {
                client = client.add_root_certificate(certificate);
            }
        }
        Ok(Self {
            client: client.build().map_err(no_client)?,
            address,
            url,
            words,
        })
    }

    pub(crate) fn authority(&self) -> &str {
        self.url.authority()
    }

    /// What became of it, and the session if one began. That is never in the outcome.
    pub(crate) async fn send(
        &self,
        operation: &Operation,
        request: &Request,
        session: Option<&Session>,
    ) -> (Outcome, Option<Session>) {
        let method = Method::from_bytes(operation.method.as_bytes()).unwrap_or(Method::POST);
        let mut call = self
            .client
            .request(method, self.address(operation, request));
        call = match session {
            Some(Session::Cookie(cookie)) => call.header(COOKIE, cookie),
            Some(Session::Token(token)) => call.bearer_auth(token),
            None => call,
        };
        if let Some(body) = &request.body {
            let body = body.to_string();
            if body.len() > TEXT {
                call = call.timeout(PICTURE_PATIENCE);
            }
            call = call.header(CONTENT_TYPE, "application/json").body(body);
        }
        let response = match call.send().await {
            Ok(response) => response,
            Err(error) if error.is_connect() || error.is_builder() => {
                return (Outcome::NotRun(self.nobody(&error)), None);
            }
            Err(_) => return (unknown(operation, "The answer never came."), None),
        };
        // It counts even if the rest of the answer is lost.
        let cookie = response
            .headers()
            .get(SET_COOKIE)
            .and_then(|value| value.to_str().ok())
            .and_then(new_session)
            .map(Session::Cookie);
        let status = response.status().as_u16();
        let mut outcome = match response.text().await {
            Ok(body) => read(self.words, operation, status, &body, session.is_some()),
            Err(_) => unknown(operation, "The answer broke off."),
        };
        let token = match &mut outcome {
            Outcome::Done(answer) => hide_token(answer).map(Session::Token),
            _ => None,
        };
        (outcome, cookie.or(token))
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

    fn nobody(&self, error: &reqwest::Error) -> Problem {
        let origin = &self.address.origin;
        if let Some(why) = insecure(error) {
            return Problem::new(
                "no_secure_connection",
                format!("There is no secure connection to {origin}, so nothing was sent. {why}"),
                "Check the address and the certificate of the instance. A certificate that this \
                 machine does not know can be named with SSL_CERT_FILE.",
            );
        }
        Problem::new(
            NOBODY,
            format!("Nobody answers at {origin}, so nothing was sent."),
            self.words.nothing_answers,
        )
    }
}

/// Where an instance is, as someone typed it.
pub(crate) fn address(typed: &str) -> Result<InstanceAddress, Problem> {
    InstanceAddress::parse(typed).map_err(|error| match error {
        AddressError::Insecure => Problem::new(
            "insecure_address",
            "Another machine can only be reached over HTTPS, so nothing was sent.",
            "Use its address with https://.",
        ),
        AddressError::Invalid => Problem::new(
            "invalid_address",
            "This is no address of an instance.",
            "Use one such as https://blocks.example.com or http://127.0.0.1:3001, without \
             anything behind it.",
        ),
    })
}

/// What the system says about the certificate, if that is why there is no connection.
fn insecure(error: &reqwest::Error) -> Option<String> {
    let mut cause = std::error::Error::source(error);
    while let Some(error) = cause {
        if let Some(refused) = error.downcast_ref::<native_tls::Error>() {
            return Some(plainly(&refused.to_string()));
        }
        cause = error.source();
    }
    None
}

/// Linux tells where in its code it noticed. What it noticed is in the last brackets.
fn plainly(why: &str) -> String {
    let noticed = why
        .starts_with("error:")
        .then(|| why.strip_suffix(')')?.rsplit_once('('));
    let why = match noticed.flatten() {
        Some((_, noticed)) => &format!("The certificate does not count: {noticed}"),
        None => why,
    };
    format!("{}.", why.trim_end_matches('.'))
}

/// Certificates that are trusted beside those of the system, in the file that other programs
/// read as well. For an instance whose certificate is the company's own.
fn more_certificates() -> Result<Vec<Certificate>, Problem> {
    let Some(file) = std::env::var_os("SSL_CERT_FILE").filter(|file| !file.is_empty()) else {
        return Ok(Vec::new());
    };
    let text = std::fs::read(&file).map_err(|error| error.to_string());
    let read = text.and_then(|text| {
        Certificate::from_pem_bundle(&text).map_err(|_| "It holds something else.".to_owned())
    });
    read.map_err(|why| {
        Problem::new(
            "no_certificates",
            format!("The certificates in SSL_CERT_FILE cannot be read. {why}"),
            "Correct the setting or remove it.",
        )
    })
}

/// Only a reason from the instance is a refusal. A server error or an answer that this operation
/// never gives says nothing about what was done.
fn read(words: &Words, operation: &Operation, status: u16, body: &str, signed_in: bool) -> Outcome {
    // The first question of every command is one that only reads. After a change was sent this says
    // nothing about it, because something in between can answer too.
    if status == 421 && operation.reads() {
        return Outcome::NotRun(Problem::new(
            "wrong_address",
            "The server says that this is not its address, so nothing was done.",
            "Ask the person who runs the instance for the right one, and sign in there. Then \
             instance use chooses it for every command.",
        ));
    }
    let json = serde_json::from_str::<Value>(body).ok();
    if (200..300).contains(&status) {
        let expected = operation.answers.get(&status);
        return match (expected.map(|answer| answer.has_body), json) {
            (Some(true), Some(answer)) => Outcome::Done(answer),
            (Some(false), _) if body.is_empty() => Outcome::Done(Value::Null),
            _ => unknown(operation, "Something other than Snowblocks answered."),
        };
    }
    if status == 503
        && operation.id == "getReadiness"
        && let Some(problem) = json.as_ref().and_then(not_ready)
    {
        return Outcome::NotRun(problem);
    }
    if operation.path == "/api/health" && [502, 504].contains(&status) {
        return Outcome::NotRun(Problem::new(
            AWAY,
            "Snowblocks does not answer behind its address, so nothing was done.",
            "Try again in a minute, because it may be starting. If it stays like this, ask the \
             person who runs the instance.",
        ));
    }
    let reason = json.as_ref().and_then(|answer| answer["error"].as_str());
    match reason {
        // It says so before it looks at anything else, so this try did nothing.
        Some(UPDATING) if status == 503 => Outcome::NotRun(updating()),
        Some(reason) if (400..500).contains(&status) => {
            let (message, next) = refusal::explained(words, operation, reason, status, signed_in);
            Outcome::Refused {
                reason: reason.to_owned(),
                status,
                message,
                next,
                more: Map::new(),
            }
        }
        _ => {
            let said = reason.map(|reason| format!(", with the reason {reason}"));
            let said = said.unwrap_or_default();
            unknown(operation, &format!("The answer was HTTP {status}{said}."))
        }
    }
}

/// Why the instance cannot do anything now, as it says itself. Commands ask this before they send
/// anything.
fn not_ready(readiness: &Value) -> Option<Problem> {
    match readiness["status"].as_str()? {
        STARTING => Some(Problem::new(
            STARTING,
            "Snowblocks is starting. It waits for its database, so nothing was done.",
            "Try again in a moment. It goes on by itself once PostgreSQL answers. If it stays like \
             this, check on the server that PostgreSQL runs.",
        )),
        UPDATING => Some(updating()),
        NEEDS_ATTENTION => Some(Problem::new(
            NEEDS_ATTENTION,
            "Snowblocks needs attention. It cannot use its database, so nothing was done.",
            "Waiting does not help. The log of the server says why and what to do. Ask the person \
             who runs the instance.",
        )),
        _ => None,
    }
}

pub(crate) fn updating() -> Problem {
    Problem::new(
        UPDATING,
        "Snowblocks is being updated, so nothing was done.",
        "Try again in a minute. It goes on by itself.",
    )
}

/// The session of a client opens the account, so it is never shown.
fn hide_token(answer: &mut Value) -> Option<String> {
    let token = answer.get_mut("token")?;
    match std::mem::replace(token, "(hidden)".into()) {
        Value::String(token) => Some(token),
        _ => None,
    }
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

/// Keep what a browser would keep: the cookie without its attributes. An empty one means that a
/// session ended. Its file stays, so that the instance is asked and can say so.
fn new_session(header: &str) -> Option<String> {
    let cookie = header.split(';').next()?.trim();
    let (_, value) = cookie.split_once('=')?;
    (!value.is_empty()).then(|| cookie.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whatever stands between the two can answer that too, after the instance did it.
    #[test]
    fn a_wrong_address_proves_nothing_once_a_change_was_sent() {
        let operations = crate::operations(&crate::document().unwrap());
        let answered = |id: &str| {
            let operation = operations.iter().find(|one| one.id == id).unwrap();
            read(
                crate::Program::words(&crate::Released),
                operation,
                421,
                "",
                true,
            )
        };
        assert!(matches!(answered("getHealth"), Outcome::NotRun(_)));
        assert!(matches!(answered("renameWorkspace"), Outcome::Unknown(_)));
    }

    #[test]
    fn a_certificate_is_refused_in_plain_words() {
        let linux = "error:0A000086:SSL routines:tls_post_process_server_certificate:certificate \
                     verify failed:../ssl/statem/statem_clnt.c:1889: (self-signed certificate)";
        assert_eq!(
            plainly(linux),
            "The certificate does not count: self-signed certificate."
        );
        let mac = "The certificate was not trusted.";
        assert_eq!(plainly(mac), mac);
    }
}
