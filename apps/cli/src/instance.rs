//! Sends one operation to the instance and reads what became of it.
use std::time::Duration;

use reqwest::header::{CONTENT_TYPE, COOKIE, SET_COOKIE};
use reqwest::{Certificate, Client, Method, Url, redirect};
use serde_json::Value;
use snowblocks_actions::operations::{Operation, Request};
use snowblocks_actions::refusal::Asked;
use snowblocks_actions::{Effect, action};
use snowblocks_local::{AddressError, InstanceAddress};

use crate::client::Spoken;
use crate::outcome::{Outcome, Problem};
use crate::program::Words;
use crate::session::Session;

/// The instance answers within twelve seconds, also when it only says that it cannot.
const PATIENCE: Duration = Duration::from_secs(30);
/// The same for a request that brings a picture, which takes a while on a slow connection, and for
/// one that removes or brings back much at once. The instance gives up a little earlier.
const LONG_PATIENCE: Duration = Duration::from_secs(65);
const REMOVE_MUCH: [&str; 4] = [
    "eraseRecords",
    "deleteWorkspace",
    "changeOption",
    "undoRecords",
];
/// No other request is longer than this.
const TEXT: usize = 8 * 1024;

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

    fn request(
        &self,
        operation: &Operation,
        request: &Request,
        session: Option<&Session>,
    ) -> reqwest::RequestBuilder {
        let method = Method::from_bytes(operation.method.as_bytes()).unwrap_or(Method::POST);
        let call = self
            .client
            .request(method, operation.address(&self.url, request));
        match session {
            Some(Session::Cookie(cookie)) => call.header(COOKIE, cookie),
            Some(Session::Token(token)) => call.bearer_auth(token),
            None => call,
        }
    }

    /// The same address and credentials as a JSON request, without a total deadline.
    pub(crate) async fn transfer(
        &self,
        operation: &Operation,
        session: &Session,
        context: &Value,
        id: Option<&Value>,
        file: Option<tokio::fs::File>,
    ) -> Result<reqwest::Response, Outcome> {
        let values = snowblocks_actions::Values::from_iter([
            ("workspace_id".to_owned(), context["workspace_id"].clone()),
            ("workspace".to_owned(), context.clone()),
            ("id".to_owned(), id.cloned().unwrap_or_default()),
        ]);
        let request = operation.request(&values);
        let call = self.request(operation, &request, Some(session));
        let call = if let Some(file) = file {
            call.header("snowblocks-workspace", context.to_string())
                .header(CONTENT_TYPE, "application/octet-stream")
                .body(file)
        } else {
            call.header(CONTENT_TYPE, "application/json")
                .body(request.body.unwrap_or_default().to_string())
        };
        let response = call.send().await.map_err(|error| {
            if error.is_connect() || error.is_builder() {
                self.nobody(&error)
            } else {
                Problem::new(
                    "transfer_failed",
                    "The connection broke off.",
                    "Check the connection and try again.",
                )
            }
        })?;
        let status = response.status().as_u16();
        if status == 200 {
            return Ok(response);
        }
        let voice = Spoken::about(self.words, &operation.id);
        let asked = asked(&voice, operation, true);
        let body = response.text().await.unwrap_or_default();
        Err(read(&asked, status, &body))
    }

    /// What became of it, and the session if one began. That is never in the outcome.
    pub(crate) async fn send(
        &self,
        operation: &Operation,
        request: &Request,
        session: Option<&Session>,
    ) -> (Outcome, Option<Session>) {
        let voice = Spoken::about(self.words, &operation.id);
        let asked = asked(&voice, operation, session.is_some());
        let mut call = self.request(operation, request, session).timeout(PATIENCE);
        if let Some(body) = &request.body {
            let body = body.to_string();
            if body.len() > TEXT || REMOVE_MUCH.contains(&&*operation.id) {
                call = call.timeout(LONG_PATIENCE);
            }
            call = call.header(CONTENT_TYPE, "application/json").body(body);
        }
        let response = match call.send().await {
            Ok(response) => response,
            Err(error) if error.is_connect() || error.is_builder() => {
                return (Outcome::NotRun(self.nobody(&error)), None);
            }
            Err(_) => return (asked.lost("The answer never came."), None),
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
            Ok(body) => read(&asked, status, &body),
            Err(_) => asked.lost("The answer broke off."),
        };
        let token = match &mut outcome {
            Outcome::Done(answer) => hide_token(answer).map(Session::Token),
            _ => None,
        };
        (outcome, cookie.or(token))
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

/// What is known about whoever asked, to say what the answer means.
fn asked<'a>(voice: &'a Spoken, operation: &'a Operation, signed_in: bool) -> Asked<'a> {
    Asked {
        operation,
        voice,
        about: action::about(&operation.id).map(|(group, action)| (group.refusals, action.who)),
        signed_in,
        repeats: true,
    }
}

fn read(asked: &Asked<'_>, status: u16, body: &str) -> Outcome {
    // The first question of every command is one that only reads. After a change was sent this says
    // nothing about it, because something in between can answer too.
    if status == 421 && asked.operation.reads() {
        return Outcome::NotRun(Problem::new(
            "wrong_address",
            "The server says that this is not its address, so nothing was done.",
            "Ask the person who runs the instance for the right one, and sign in there. Then \
             instance use chooses it for every command.",
        ));
    }
    // What only reads changed nothing, whoever answered in place of the instance.
    if [502, 504].contains(&status) && only_reads(asked.operation) {
        return Outcome::NotRun(Problem::new(
            AWAY,
            "Snowblocks does not answer behind its address, so nothing was done.",
            "Try again in a minute, because it may be starting. If it stays like this, ask the \
             person who runs the instance.",
        ));
    }
    asked.answered(status, body)
}

fn only_reads(operation: &Operation) -> bool {
    let action = action::about(&operation.id).map(|(_, action)| action.effect);
    operation.reads() || action == Some(Effect::Reads)
}

/// The session of a client opens the account, so it is never shown.
fn hide_token(answer: &mut Value) -> Option<String> {
    let token = answer.get_mut("token")?;
    match std::mem::replace(token, "(hidden)".into()) {
        Value::String(token) => Some(token),
        _ => None,
    }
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
            let voice = Spoken::about(crate::Program::words(&crate::Released), id);
            read(&asked(&voice, operation, true), 421, "")
        };
        assert!(matches!(answered("getHealth"), Outcome::NotRun(_)));
        assert!(matches!(answered("renameWorkspace"), Outcome::Unknown(_)));
    }

    /// A proxy says it while the server restarts. A command that only asks can wait for it then.
    #[test]
    fn a_question_that_a_proxy_answered_changed_nothing() {
        let operations = crate::operations(&crate::document().unwrap());
        let answered = |id: &str| {
            let operation = operations.iter().find(|one| one.id == id).unwrap();
            let voice = Spoken::about(crate::Program::words(&crate::Released), id);
            read(&asked(&voice, operation, true), 502, "")
        };
        for id in ["getHealth", "getVersion", "listBlocks"] {
            let Outcome::NotRun(problem) = answered(id) else {
                panic!("{id} could have done something");
            };
            assert_eq!(problem.error, AWAY);
        }
        for id in ["startUpdate", "renameWorkspace"] {
            assert!(matches!(answered(id), Outcome::Unknown(_)), "{id}");
        }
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
