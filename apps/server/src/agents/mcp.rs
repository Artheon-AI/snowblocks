//! `/mcp`, where an agent works. It speaks the Model Context Protocol without sessions of its own:
//! every request brings the access of the agent, and nothing is remembered between two.
//!
//! `rmcp` knows the protocol. The address, the page a request came from and the access are checked
//! here before it sees anything, because a domain can be added while the server runs.
use std::borrow::Cow;
use std::future::ready;
use std::io;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use axum::{Json, Router};
use http::request::Parts;
use http::{HeaderMap, HeaderValue, StatusCode, header};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, Implementation, ListToolsResult,
    PaginatedRequestParams, ProtocolVersion, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde_json::Value;
use snowblocks_actions::{Operation, Outcome};

use super::access::works;
use super::http::challenge;
use super::tools::{INSTRUCTIONS, action, tools};
use crate::actions::Inside;
use crate::origin::Site;
use crate::platform::{Database, Failure, inside};

/// Agents that keep to the handshake of an earlier version are still about. All of these work
/// without a session.
const VERSIONS: &[ProtocolVersion] = &[
    ProtocolVersion::V_2025_06_18,
    ProtocolVersion::V_2025_11_25,
    ProtocolVersion::V_2026_07_28,
];

/// A call says little. Each step inside takes at most 8 KB again.
const LONGEST: usize = 64 * 1024;

#[derive(Clone)]
struct Door {
    database: Database,
    service: Arc<StreamableHttpService<Agent, NeverSessionManager>>,
}

/// `api` is the finished router with every guard, and `operations` describes it.
pub(crate) fn routes(database: Database, api: Router, operations: Arc<[Operation]>) -> Router {
    let agent = Agent {
        database: database.clone(),
        api,
        operations,
        tools: tools().into(),
    };
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .with_max_request_body_bytes(LONGEST)
        // `origin::known_host` knows the addresses of this instance.
        .disable_allowed_hosts();
    let service = move || Ok::<_, io::Error>(agent.clone());
    let service =
        StreamableHttpService::new(service, NeverSessionManager::default().into(), config);
    let door = Door {
        database,
        service: Arc::new(service),
    };
    Router::new().route("/mcp", any(enter)).with_state(door)
}

/// The access of an agent that was checked. Only `enter` puts it into a request.
#[derive(Clone)]
struct Checked(String);

/// Take only an access that was given out for this address, and only as RFC 6750 sends it. A cookie
/// is for the app, so it does not count here.
async fn enter(State(door): State<Door>, mut request: Request) -> Response {
    let Some(site) = request.extensions().get::<Site>().cloned() else {
        return Failure::Forbidden.into_response();
    };
    let given = request.headers().get(header::AUTHORIZATION);
    let token = given.and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "));
    let allowed = match token {
        Some(token) => works(&door.database, token, site.origin()).await,
        None => Ok(false),
    };
    match (allowed, token) {
        (Ok(true), Some(token)) => {
            let checked = Checked(token.to_owned());
            request.extensions_mut().insert(checked);
            let answer = door.service.handle(request).await;
            let mut answer = answer.map(Body::new);
            let headers = answer.headers_mut();
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            answer
        }
        (Ok(_), _) => (
            StatusCode::UNAUTHORIZED,
            [
                (header::CACHE_CONTROL, "no-store".to_owned()),
                (header::WWW_AUTHENTICATE, challenge(&site, given.is_some())),
            ],
            Json(Failure::Unauthorized),
        )
            .into_response(),
        (Err(failure), _) => ([(header::CACHE_CONTROL, "no-store")], failure).into_response(),
    }
}

/// What `rmcp` asks once a request was let in.
#[derive(Clone)]
struct Agent {
    database: Database,
    api: Router,
    operations: Arc<[Operation]>,
    tools: Arc<[Tool]>,
}

impl Agent {
    /// Acts for whoever allowed the agent, at the address it asked.
    fn client(&self, parts: &Parts) -> Option<Inside> {
        let Checked(token) = parts.extensions.get::<Checked>()?;
        let mut asked = HeaderMap::new();
        asked.insert(header::HOST, parts.headers.get(header::HOST)?.clone());
        let token = HeaderValue::from_str(&format!("Bearer {}", inside(token))).ok()?;
        asked.insert(header::AUTHORIZATION, token);
        let operations = Arc::clone(&self.operations);
        Some(Inside::new(self.api.clone(), operations, &asked))
    }

    /// What the agent gets to read. It is short, because every word of it costs the person
    /// something, and it leads to the app.
    fn shown(&self, outcome: Outcome, site: Option<&Site>) -> CallToolResult {
        let done = matches!(outcome, Outcome::Done(_));
        let mut answer = outcome.output(None);
        if let Some(answer) = answer.as_object_mut() {
            // Only a program that follows the changes needs the one, and only a terminal the other.
            answer.remove("position");
            answer.remove("command");
            answer.values_mut().for_each(shorten);
            let workspace = answer
                .get("workspace")
                .and_then(|it| it["workspace_id"].as_str());
            if let (Some(site), Some(instance), Some(id)) = (site, self.database.id(), workspace) {
                let mut link = format!("{}/instances/{instance}/workspaces/{id}", site.web);
                if let Some(block) = answer.get("block").and_then(|it| it["block_id"].as_str()) {
                    link = link + "?page=block-" + block;
                }
                // An invitation has a link of its own, which nobody can see again.
                answer.entry("link").or_insert(Value::String(link));
            }
        }
        if done {
            CallToolResult::structured(answer)
        } else {
            CallToolResult::structured_error(answer)
        }
    }
}

/// Leave out what says nothing, and the version of a block, which each change looks up by itself.
fn shorten(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.retain(|name, value| !value.is_null() && name != "version");
            fields.values_mut().for_each(shorten);
        }
        Value::Array(all) => all.iter_mut().for_each(shorten),
        _ => {}
    }
}

impl ServerHandler for Agent {
    fn get_info(&self) -> ServerConfig {
        let named = Implementation::new("snowblocks", env!("CARGO_PKG_VERSION"));
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(named.with_title("Snowblocks"))
            .with_instructions(INSTRUCTIONS)
    }

    fn supported_protocol_versions(&self) -> Cow<'static, [ProtocolVersion]> {
        Cow::Borrowed(VERSIONS)
    }

    fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> impl Future<Output = Result<ListToolsResult, ErrorData>> {
        ready(Ok(ListToolsResult::with_all_items(self.tools.to_vec())))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.tools.iter().find(|tool| tool.name == name).cloned()
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let Some(action) = action(&request.name) else {
            let message = format!("There is no tool {}.", request.name);
            return Err(ErrorData::invalid_params(message, None));
        };
        let parts = context.extensions.get::<Parts>();
        let client = parts.and_then(|parts| self.client(parts));
        let (Some(parts), Some(client)) = (parts, client) else {
            return Err(ErrorData::internal_error(
                "Nobody let this request in.",
                None,
            ));
        };
        let given = request.arguments.unwrap_or_default();
        let outcome = snowblocks_actions::run(&client, action, &given).await;
        Ok(self.shown(outcome, parts.extensions.get::<Site>()).into())
    }
}
