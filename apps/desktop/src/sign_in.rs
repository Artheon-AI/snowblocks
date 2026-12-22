//! One browser sign-in. Follows RFC 8252 with a temporary listener on the
//! loopback IP and binds the answer to this app with PKCE and a random state.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use http::{HeaderMap, Method, StatusCode, Uri, header};
use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri::Url;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::{sleep, timeout};

use crate::connections::Connection;
use crate::host::{Host, HostError};

const ATTEMPT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Connected,
    Denied,
    Cancelled,
    Expired,
    Failed,
    /// The system vault refused the credential, so the session was ended.
    Storage,
}

#[derive(Debug, Serialize)]
pub struct Started {
    pub id: String,
    /// Shown in the app and the browser so a person can match them.
    pub check: String,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut text, byte| {
        let _ = write!(text, "{byte:02x}");
        text
    })
}

pub(crate) fn random<const N: usize>() -> Result<String, HostError> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| HostError::Unavailable)?;
    Ok(hex(&bytes))
}

/// Held while the person is in the browser. Dropping it cancels the listener.
pub(crate) struct Attempt {
    id: String,
    /// The connection it signs in to.
    connection: String,
    check: String,
    url: String,
    result: watch::Receiver<Option<Outcome>>,
    _open: oneshot::Sender<()>,
}

pub(crate) struct Waiting(watch::Receiver<Option<Outcome>>);

impl Waiting {
    pub(crate) async fn wait(mut self) -> Outcome {
        self.0
            .wait_for(Option::is_some)
            .await
            .ok()
            .and_then(|outcome| *outcome)
            .unwrap_or(Outcome::Cancelled)
    }
}

impl Attempt {
    pub(crate) async fn prepare(
        connection: &Connection,
        instance: &str,
        page: &Url,
    ) -> Result<(Self, Listener), HostError> {
        let id = random::<16>()?;
        let state = random::<16>()?;
        let verifier = random::<32>()?;
        let challenge = hex(&Sha256::digest(verifier.as_bytes()));
        let socket = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|_| HostError::Unavailable)?;
        let port = socket
            .local_addr()
            .map_err(|_| HostError::Unavailable)?
            .port();
        let mut url = page.clone();
        url.query_pairs_mut()
            .append_pair("instance", instance)
            .append_pair("challenge", &challenge)
            .append_pair("state", &state)
            .append_pair("port", &port.to_string());
        let (outcome, result) = watch::channel(None);
        let (open, closed) = oneshot::channel();
        let attempt = Self {
            id: id.clone(),
            connection: connection.id.clone(),
            check: format!("{} {}", &challenge[..4], &challenge[4..8]).to_uppercase(),
            url: url.into(),
            result,
            _open: open,
        };
        let listener = Listener {
            id,
            socket,
            port,
            state,
            verifier,
            connection: connection.clone(),
            instance: instance.to_owned(),
            page: page.clone(),
            outcome,
            closed,
        };
        Ok((attempt, listener))
    }

    pub(crate) fn started(&self) -> Started {
        Started {
            id: self.id.clone(),
            check: self.check.clone(),
        }
    }

    pub(crate) fn is(&self, id: &str) -> bool {
        self.id == id
    }

    pub(crate) fn is_for(&self, connection: &str) -> bool {
        self.connection == connection
    }

    pub(crate) fn url(&self) -> &str {
        &self.url
    }

    pub(crate) fn result(&self) -> Waiting {
        Waiting(self.result.clone())
    }
}

pub(crate) struct Listener {
    id: String,
    socket: TcpListener,
    port: u16,
    state: String,
    verifier: String,
    connection: Connection,
    instance: String,
    page: Url,
    outcome: watch::Sender<Option<Outcome>>,
    closed: oneshot::Receiver<()>,
}

enum Decision {
    Approved(String),
    Declined,
}

struct Answer {
    decision: Decision,
    reply: oneshot::Sender<Outcome>,
}

struct Expected {
    host: String,
    state: String,
    instance: String,
    page: Url,
    answers: mpsc::Sender<Answer>,
}

impl Expected {
    fn check(&self, method: &Method, uri: &Uri, headers: &HeaderMap) -> Option<Decision> {
        if method != Method::GET
            || uri.path() != "/callback"
            || headers.get(header::HOST)?.to_str().ok()? != self.host
        {
            return None;
        }
        let url = Url::parse(&format!("http://{}{uri}", self.host)).ok()?;
        let one = |name: &str| {
            let mut found = url.query_pairs().filter(|(key, _)| key == name);
            let value = found.next()?.1.into_owned();
            found.next().is_none().then_some(value)
        };
        if one("state")? != self.state || one("instance")? != self.instance {
            return None;
        }
        match (one("code"), one("error")) {
            (Some(code), None) if !code.is_empty() => Some(Decision::Approved(code)),
            (None, Some(error)) if error == "access_denied" => Some(Decision::Declined),
            _ => None,
        }
    }
}

async fn callback(
    State(expected): State<Arc<Expected>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
) -> Response {
    let mut outcome = None;
    if let Some(decision) = expected.check(&method, &uri, &headers) {
        let (reply, answer) = oneshot::channel();
        // The listener takes one answer. A repeated callback loses its reply.
        if expected
            .answers
            .try_send(Answer { decision, reply })
            .is_ok()
        {
            outcome = answer.await.ok();
        }
    }
    let common = [
        (header::CACHE_CONTROL, "no-store"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'"),
    ];
    let Some(outcome) = outcome else {
        return (
            StatusCode::BAD_REQUEST,
            common,
            "This sign-in link is no longer valid. Return to Snowblocks and try again.",
        )
            .into_response();
    };
    // Finish on the instance's own page, which also drops the spent code from
    // the address bar.
    let result = match outcome {
        Outcome::Connected => "connected",
        Outcome::Denied | Outcome::Cancelled => "cancelled",
        _ => "failed",
    };
    let mut page = expected.page.clone();
    page.query_pairs_mut().append_pair("result", result);
    (
        StatusCode::SEE_OTHER,
        common,
        [(header::LOCATION, String::from(page))],
    )
        .into_response()
}

impl Listener {
    pub(crate) fn run(self, host: Host) {
        tokio::spawn(async move {
            let (answers, mut received) = mpsc::channel(1);
            let expected = Arc::new(Expected {
                host: format!("127.0.0.1:{}", self.port),
                state: self.state,
                instance: self.instance.clone(),
                page: self.page,
                answers,
            });
            let (stop, stopped) = oneshot::channel::<()>();
            let router = Router::new().fallback(callback).with_state(expected);
            let mut server = tokio::spawn(async move {
                axum::serve(self.socket, router)
                    .with_graceful_shutdown(async {
                        let _ = stopped.await;
                    })
                    .await
            });
            let answer = tokio::select! {
                _ = self.closed => Err(Outcome::Cancelled),
                () = sleep(ATTEMPT) => Err(Outcome::Expired),
                answer = received.recv() => answer.ok_or(Outcome::Failed),
            };
            let outcome = match answer {
                Err(outcome) => outcome,
                Ok(Answer { decision, reply }) => {
                    let outcome = match decision {
                        Decision::Declined => Outcome::Denied,
                        Decision::Approved(code) => {
                            let request = json!({
                                "instance_id": self.instance,
                                "code": code,
                                "verifier": self.verifier,
                                "port": self.port,
                            });
                            host.exchange(&self.id, &self.connection, &self.instance, request)
                                .await
                        }
                    };
                    let _ = reply.send(outcome);
                    outcome
                }
            };
            let _ = stop.send(());
            host.finished(&self.id, outcome);
            // Let the browser read its answer, but never keep the port for an
            // idle connection.
            if timeout(Duration::from_secs(1), &mut server).await.is_err() {
                server.abort();
            }
            let _ = self.outcome.send(Some(outcome));
        });
    }
}
