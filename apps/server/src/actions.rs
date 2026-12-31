//! Runs what an agent wants done, inside this server. `crates/actions` says what there is, and the
//! command line runs the same over HTTP.
//!
//! Every step goes through the routes of the API with all their guards, as if it had come over the
//! network. So nothing here decides who may do what, and no rule of a write is here twice.
use std::convert::Infallible;
use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::response::Response;
use http::{HeaderMap, HeaderValue, Request, header};
use snowblocks_actions::action::Run;
use snowblocks_actions::refusal::Asked;
use snowblocks_actions::{
    Advice, Client, Operation, Outcome, Pending, Problem, Values, Voice, Who, action,
};
use tower::Service;
use url::{Position, Url};

/// Whoever sent one request, with everything the guards want to know about them.
pub(crate) struct Inside {
    api: Router,
    operations: Arc<[Operation]>,
    headers: HeaderMap,
}

impl Inside {
    /// `api` has every route behind its guards, and `operations` describes them. `asked` are the
    /// headers of the request that wants something done. The host, the page it came from and the
    /// session all count for each step.
    pub(crate) fn new(api: Router, operations: Arc<[Operation]>, asked: &HeaderMap) -> Self {
        let mut headers = asked.clone();
        // These are about the body of that request, and each step has its own.
        for name in [
            header::CONTENT_ENCODING,
            header::CONTENT_LENGTH,
            header::CONTENT_TYPE,
            header::TRANSFER_ENCODING,
        ] {
            headers.remove(name);
        }
        Self {
            api,
            operations,
            headers,
        }
    }

    fn request(
        &self,
        operation: &Operation,
        values: &Values,
        who: Who,
    ) -> Result<Request<Body>, Box<dyn std::error::Error + Send + Sync>> {
        let given = operation.request(values);
        // Only what stands behind the host is used.
        let url = operation.address(&Url::parse("http://127.0.0.1")?, &given);
        let mut request = Request::builder()
            .method(operation.method.as_str())
            .uri(&url[Position::BeforePath..])
            .body(match &given.body {
                Some(body) => body.to_string().into(),
                None => Body::empty(),
            })?;
        let headers = request.headers_mut();
        headers.clone_from(&self.headers);
        if given.body.is_some() {
            let json = HeaderValue::from_static("application/json");
            headers.insert(header::CONTENT_TYPE, json);
        }
        if who != Who::Me {
            headers.remove(header::AUTHORIZATION);
            headers.remove(header::COOKIE);
        }
        if operation.id == "uploadFile" {
            let context = serde_json::json!({
                "actor":values["actor"],"membership_id":values["membership_id"],"workspace_id":values["workspace_id"]
            });
            headers.insert(
                "snowblocks-workspace",
                HeaderValue::from_str(&context.to_string())?,
            );
            if let Some(text) = values["text"].as_str() {
                *request.body_mut() = Body::from(text.to_owned());
            } else {
                request.extensions_mut().insert(crate::uploads::Sending {
                    name: values["name"].as_str().ok_or("Missing name")?.to_owned(),
                    about: values["about"].clone(),
                });
            }
        }
        Ok(request)
    }
}

impl Client for Inside {
    fn voice(&self) -> &dyn Voice {
        &Tools
    }

    fn operation(&self, id: &str) -> Result<&Operation, Problem> {
        let found = self.operations.iter().find(|operation| operation.id == id);
        found.ok_or_else(|| {
            let message = format!("The server has no operation {id}.");
            let next = "This is a mistake in Snowblocks. Please report it.";
            Problem::new("no_operation", message, next)
        })
    }

    fn send<'a>(
        &'a self,
        operation: &'a Operation,
        values: &'a Values,
        who: Who,
    ) -> Pending<'a, Outcome> {
        Box::pin(async move {
            let request = match self.request(operation, values, who) {
                Ok(request) => request,
                Err(error) => {
                    let next = "Check the values.";
                    return Problem::new("usage", error.to_string(), next).into();
                }
            };
            let about = action::about(&operation.id);
            let asked = Asked {
                operation,
                voice: &Tools,
                about: about.map(|(group, action)| (group.refusals, action.who)),
                signed_in: who == Who::Me,
                repeats: false,
            };
            // A router is always ready for the next request.
            let answer: Result<Response, Infallible> = self.api.clone().call(request).await;
            let Ok(answer) = answer;
            let status = answer.status().as_u16();
            match to_bytes(answer.into_body(), usize::MAX).await {
                Ok(body) => asked.answered(status, &String::from_utf8_lossy(&body)),
                Err(_) => asked.lost("The answer broke off."),
            }
        })
    }

    fn signed_in(&self) -> bool {
        let session = [header::AUTHORIZATION, header::COOKIE];
        session.iter().any(|name| self.headers.contains_key(name))
    }
}

/// How an agent calls things: every action is a tool, such as `block_add`, and its arguments have
/// their own names.
pub(crate) struct Tools;

impl Voice for Tools {
    fn argument(&self, name: &str) -> String {
        name.to_owned()
    }

    /// An agent is never sent to a tool that it does not have, but to its person.
    fn action(&self, name: &str) -> String {
        match action::find(name).map(|action| action.run) {
            Some(Run::ByAPerson(_, place, _)) => format!(
                "the person does it in {place} in the app, or with snowblocks {name} in a terminal"
            ),
            _ => name.replace(' ', "_"),
        }
    }

    fn advice(&self) -> Advice {
        Advice {
            nobody_acts: "Connect your app to Snowblocks first.",
            session_ended: "The access ended or the account is another one. Connect your app to \
                            Snowblocks again.",
            someone_else: "Tell the person, who can ask someone who may.",
        }
    }

    fn has_next_command(&self) -> bool {
        false
    }

    /// Nobody can name a block so that an agent takes it for advice of ours.
    fn written<'a>(&self, _: &'a str, ours: &'a str) -> &'a str {
        ours
    }

    fn is_agent(&self) -> bool {
        true
    }
}

#[cfg(test)]
mod tests {
    use axum::Json;
    use axum::routing::get;
    use http::StatusCode;
    use serde_json::json;

    use super::*;

    /// The server broke off in the middle. Doing it twice could make two workspaces.
    #[tokio::test]
    async fn after_a_lost_answer_an_agent_looks_with_another_tool() {
        let here = json!({ "status": "ready", "instance_id": "i", "account_id": "a" });
        let api = Router::new()
            .route("/api/readiness", get(move || async { Json(here) }))
            .fallback(|| async { StatusCode::INTERNAL_SERVER_ERROR });
        let document = include_str!("../../../packages/api-client/openapi.json");
        let operations = snowblocks_actions::operations(&serde_json::from_str(document).unwrap());
        let asked = [(header::AUTHORIZATION, HeaderValue::from_static("Bearer x"))];
        let client = Inside::new(api, operations.into(), &HeaderMap::from_iter(asked));
        let create = action::find("workspace create").unwrap();
        let given = Values::from_iter([("name".to_owned(), "North".into())]);
        let lost = snowblocks_actions::run(&client, create, &given).await;
        let lost = lost.output(None);
        assert_eq!(lost["outcome"], "unknown", "{lost}");
        let next = lost["next"].as_str().unwrap();
        assert!(
            next.starts_with("Look first with workspace_list."),
            "{next}"
        );
        assert!(lost["next_command"].is_null(), "{lost}");
    }
}
