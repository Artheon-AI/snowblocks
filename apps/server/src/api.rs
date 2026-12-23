use crate::accounts::{self, Claim, ClaimError, Readiness};
use crate::blocks::{
    self, AddBlock, Block, BlockChange, BlockChanges, BlockFields, Blocks, EditBlock, Effect,
    FollowBlocks, Glyph, Paint, Point, ReadBlocks, RemoveBlock,
};
use crate::clients::{
    self, ApproveClient, ClientAuthorization, ClientCode, ClientSession, ExchangeClientCode,
};
use crate::instance::Instance;
use crate::invitations::{
    self, AcceptInvitation, CreateInvitation, EmailSetup, EmailState, Invitation, InvitationEmail,
    InvitationPreview, InvitationState, Invitations, JoinWithInvitation, Joined, PreviewInvitation,
    ReplaceInvitation, ResendInvitation, RevokeInvitation, Welcome,
};
use crate::layouts::{self, ArrangeBlocks, Arrangement, Folder, Layout, LayoutEntry};
use crate::mail::EmailProblem;
use crate::members::{self, ChangeRole, Member, MemberReset, RemoveMember};
use crate::origin::Site;
use crate::ownership::{self, EndWorkspace, TransferOwnership};
use crate::passwords::{
    self, Account, AccountDetails, AccountEvent, Accounts, CancelReset, ChangePassword,
    ConfirmEmail, ForgotPassword, Happened, MadeReset, MakeReset, OpenReset, ResetPassword,
    ResetPreview, SetEmail, WaitingAddress,
};
use crate::sessions::{self, AccountContext, Failure, Revoke, Session, SignIn};
use crate::workspaces::{self, CreateWorkspace, Directory, Role, Workspace, WorkspaceContext};
use axum::Json;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use http::{HeaderMap, StatusCode, header};
use serde::{Deserialize, Serialize};
use utoipa::{OpenApi, ToSchema};

/// Reachability status reported by the running Snowblocks server.
///
/// An `ok` response confirms only that this server process answered the HTTP request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Ok,
}

/// JSON payload returned by `GET /api/health`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct HealthResponse {
    pub status: HealthStatus,
}

#[utoipa::path(
    get,
    path = "/api/health",
    operation_id = "getHealth",
    tag = "system",
    responses(
        (status = 200, description = "The running Snowblocks server answered.", body = HealthResponse)
    )
)]
pub async fn get_health() -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(HealthResponse {
            status: HealthStatus::Ok,
        }),
    )
}

fn session_name(instance: &Instance) -> String {
    format!("__Host-snowblocks-{}", instance.id)
}

fn session_token<'a>(instance: &Instance, headers: &'a HeaderMap) -> Option<&'a str> {
    // Browsers send cookies and native clients send a bearer token. Never fall
    // back from a rejected native credential to a cookie.
    if let Some(value) = headers.get(header::AUTHORIZATION) {
        return Some(
            value
                .to_str()
                .ok()
                .and_then(|v| v.strip_prefix("Bearer "))
                .unwrap_or_default(),
        );
    }
    let name = session_name(instance);
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find_map(|(key, value)| (key == name).then_some(value))
}

#[utoipa::path(
    get,
    path = "/api/readiness",
    operation_id = "getReadiness",
    tag = "system",
    responses(
        (status = 200, description = "Installation and current setup session.", body = Readiness),
        (status = 503, description = "Setup is unavailable.", body = Readiness)
    )
)]
pub async fn get_readiness(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let starting = database.starting();
    let result = match database.acquire().await {
        Some(instance) => tokio::time::timeout(
            std::time::Duration::from_secs(2),
            accounts::readiness(&instance, session_token(&instance, &headers)),
        )
        .await
        .ok()
        .and_then(Result::ok),
        None => None,
    };
    let status = if result.is_some() {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(result.unwrap_or(if starting {
            Readiness::Starting
        } else {
            Readiness::NeedsAttention
        })),
    )
}

impl IntoResponse for ClaimError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCode => StatusCode::FORBIDDEN,
            Self::Claimed => StatusCode::CONFLICT,
            Self::Busy => StatusCode::TOO_MANY_REQUESTS,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            _ => StatusCode::UNPROCESSABLE_ENTITY,
        };
        (status, Json(self)).into_response()
    }
}

fn json_request(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next() == Some("application/json"))
}

async fn submit(
    database: &crate::instance::Database,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<Response, ClaimError> {
    if !json_request(headers) {
        return Err(ClaimError::InvalidRequest);
    }
    let instance = database.acquire().await.ok_or(ClaimError::Unavailable)?;
    let input = serde_json::from_slice(body).map_err(|_| ClaimError::InvalidRequest)?;
    let (instance, token) = accounts::claim(database, instance, input, &device(headers)).await?;
    Ok(issued(&instance, &token))
}

fn issued(instance: &Instance, token: &str) -> Response {
    // Keep an expired proof for one extra day to explain why access ended.
    let cookie = format!(
        "{}={token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2678400",
        session_name(instance)
    );
    (StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response()
}

#[utoipa::path(
    post,
    path = "/api/claim",
    operation_id = "claimInstance",
    tag = "accounts",
    request_body = Claim,
    responses(
        (status = 204, description = "Administrator created and browser session issued."),
        (status = 400, description = "Invalid request.", body = ClaimError),
        (status = 403, description = "Invalid or expired setup code.", body = ClaimError),
        (status = 409, description = "Instance already claimed.", body = ClaimError),
        (status = 422, description = "Check the account fields.", body = ClaimError),
        (status = 429, description = "Others are waiting. Try again.", body = ClaimError),
        (status = 503, description = "Setup unavailable.", body = ClaimError)
    )
)]
pub async fn claim_instance(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    (
        [(header::CACHE_CONTROL, "no-store")],
        submit(&database, &headers, &body).await,
    )
}

// Save a coarse label, never a raw user agent or network address.
fn device(headers: &HeaderMap) -> String {
    let agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    let browser = [
        ("Snowblocks/", "Snowblocks desktop"),
        ("Edg/", "Edge"),
        ("Firefox/", "Firefox"),
        ("FxiOS/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"),
        ("Safari/", "Safari"),
    ]
    .into_iter()
    .find_map(|(marker, label)| agent.contains(marker).then_some(label))
    .unwrap_or("Browser");
    for (marker, label) in [
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Macintosh", "Mac"),
        ("Linux", "Linux"),
    ] {
        if agent.contains(marker) {
            return format!("{browser} on {label}");
        }
    }
    browser.to_owned()
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCredentials | Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::InvalidName
            | Self::InvalidDestination
            | Self::InvalidUsername
            | Self::InvalidPassword
            | Self::InvalidEmail
            | Self::WrongPassword
            | Self::InvalidCode => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::RateLimited | Self::TooManyToday | Self::Busy => StatusCode::TOO_MANY_REQUESTS,
            Self::AccessChanged
            | Self::OwnerMustTransfer
            | Self::OperationReused
            | Self::BlockChanged
            | Self::LayoutChanged
            | Self::HistoryUnavailable
            | Self::Restored
            | Self::UsernameTaken
            | Self::InvitationLimit
            | Self::EmailOff
            | Self::EmailLimit => StatusCode::CONFLICT,
            Self::BlockUnavailable | Self::InvitationUnknown | Self::ResetUnknown => {
                StatusCode::NOT_FOUND
            }
            Self::InvitationUsed
            | Self::InvitationRevoked
            | Self::InvitationReplaced
            | Self::InvitationExpired
            | Self::ResetUsed
            | Self::ResetReplaced
            | Self::ResetExpired
            | Self::CodeExpired => StatusCode::GONE,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        };
        (status, Json(self)).into_response()
    }
}

fn request<T: serde::de::DeserializeOwned>(
    instance: Option<Instance>,
    headers: &HeaderMap,
    body: &[u8],
) -> Result<(Instance, T), Failure> {
    if !json_request(headers) {
        return Err(Failure::InvalidRequest);
    }
    Ok((
        instance.ok_or(Failure::Unavailable)?,
        serde_json::from_slice(body).map_err(|_| Failure::InvalidRequest)?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/sign-in",
    operation_id = "signIn",
    tag = "accounts",
    request_body = SignIn,
    responses(
        (status = 204, description = "Browser session issued."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 409, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn sign_in(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let current = session_token(&instance, &headers);
        let device = device(&headers);
        let (instance, token) =
            sessions::sign_in(&database, instance, input, current, &device).await?;
        Ok::<_, Failure>(issued(&instance, &token))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/sessions",
    operation_id = "listSessions",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = [Session]),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_sessions(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        sessions::list(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces",
    operation_id = "listWorkspaces",
    tag = "workspaces",
    request_body = AccountContext,
    responses(
        (status = 200, body = Directory),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_workspaces(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        workspaces::list(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/open",
    params(("workspace_id" = String, Path)),
    operation_id = "openWorkspace",
    tag = "workspaces",
    request_body = WorkspaceContext,
    responses(
        (status = 200, body = Workspace),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn open_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        workspaces::open(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks",
    params(("workspace_id" = String, Path)),
    operation_id = "listBlocks",
    tag = "blocks",
    request_body = ReadBlocks,
    responses(
        (status = 200, description = "The blocks and the position they match.", body = Blocks),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let mut input: ReadBlocks = input;
        input.workspace = input.workspace.at(&workspace_id)?;
        blocks::list(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/changes",
    params(("workspace_id" = String, Path)),
    operation_id = "followBlocks",
    tag = "blocks",
    request_body = FollowBlocks,
    responses(
        (status = 200, description = "Every change since and the reader's role, or nothing new after a quiet wait. Ask again from the new position.", body = BlockChanges),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The changes after this position cannot all be told, because they are too many or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn follow_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let mut waiting = database.live.wait();
        let mut last = false;
        let mut shown = None;
        loop {
            // Hold the turn and the connection only while reading. Whether this
            // reader may still have the answer is checked every time.
            let turn = database.live.turn().await;
            let (instance, mut input) =
                request::<FollowBlocks>(database.acquire().await, &headers, &body)?;
            let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
            input.workspace = input.workspace.at(&workspace_id)?;
            let news = blocks::changes(&instance, &input, token).await?;
            drop((instance, turn));
            let (role, people) = shown.get_or_insert_with(|| {
                let people = input.people.take().unwrap_or_else(|| news.people.clone());
                (input.role.unwrap_or(news.role), people)
            });
            let same = news.role == *role && news.people == *people;
            if last || !input.wait || !news.changes.is_empty() || !same {
                return Ok::<_, Failure>(Json(news));
            }
            let WorkspaceContext { actor, .. } = &input.workspace;
            last = !waiting.hint([&workspace_id, &actor.account_id]).await;
        }
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/add",
    params(("workspace_id" = String, Path)),
    operation_id = "addBlock",
    tag = "blocks",
    request_body = AddBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "This operation ID already stands for something else, or `seen` is not in this history and nothing was saved. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the name and the destination.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub async fn add_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        blocks::add(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/edit",
    params(("workspace_id" = String, Path)),
    operation_id = "editBlock",
    tag = "blocks",
    request_body = EditBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "This workspace has no such block.", body = Failure),
        (status = 409, description = "Someone saved another value for the same field, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the name and the destination.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub async fn edit_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        blocks::edit(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/blocks/remove",
    params(("workspace_id" = String, Path)),
    operation_id = "removeBlock",
    tag = "blocks",
    request_body = RemoveBlock,
    responses(
        (status = 200, description = "What this operation did, also when it is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 404, description = "This workspace has no such block.", body = Failure),
        (status = 409, description = "The block changed since this version, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub async fn remove_block(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        blocks::remove(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/layout",
    params(("workspace_id" = String, Path)),
    operation_id = "arrangeBlocks",
    tag = "blocks",
    request_body = ArrangeBlocks,
    responses(
        (status = 200, description = "Your own layout as it is saved now, also when the operation is repeated.", body = BlockChange),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "Another client of yours saved a layout since this version, the operation ID already stands for something else, or `seen` is not in this history. Read the blocks again.", body = Failure),
        (status = 422, description = "Check the names of the folders.", body = Failure),
        (status = 503, description = "The outcome is unknown. Repeat the same operation.", body = Failure)
    )
)]
pub async fn arrange_blocks(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        layouts::arrange(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members",
    params(("workspace_id" = String, Path)),
    operation_id = "listMembers",
    tag = "workspaces",
    request_body = WorkspaceContext,
    responses(
        (status = 200, description = "Members, for the Owner and Admins.", body = [Member]),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_members(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        members::list(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members/role",
    params(("workspace_id" = String, Path)),
    operation_id = "changeMemberRole",
    tag = "workspaces",
    request_body = ChangeRole,
    responses(
        (status = 204, description = "The member has the requested role."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The member left or their role changed. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn change_member_role(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        members::change_role(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/members/remove",
    params(("workspace_id" = String, Path)),
    operation_id = "removeMember",
    tag = "workspaces",
    request_body = RemoveMember,
    responses(
        (status = 204, description = "That membership ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That membership already ended. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn remove_member(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        members::remove(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/transfer",
    params(("workspace_id" = String, Path)),
    operation_id = "transferOwnership",
    tag = "workspaces",
    request_body = TransferOwnership,
    responses(
        (status = 204, description = "That member is the Owner now, and the person asking an Admin."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That member left or has another role by now. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn transfer_ownership(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::transfer(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/leave",
    params(("workspace_id" = String, Path)),
    operation_id = "leaveWorkspace",
    tag = "workspaces",
    request_body = EndWorkspace,
    responses(
        (status = 204, description = "The person asking is no longer a member."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The Owner has to transfer ownership first.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn leave_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::leave(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/delete",
    params(("workspace_id" = String, Path)),
    operation_id = "deleteWorkspace",
    tag = "workspaces",
    request_body = EndWorkspace,
    responses(
        (status = 204, description = "The workspace and everything in it is gone, for everyone."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "That operation was another request.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn delete_workspace(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        ownership::delete(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations",
    params(("workspace_id" = String, Path)),
    operation_id = "listInvitations",
    tag = "invitations",
    request_body = WorkspaceContext,
    responses(
        (status = 200, description = "Open and lately ended invitations, for the Owner and Admins.", body = Invitations),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_invitations(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    axum::Extension(site): axum::Extension<Site>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let input = WorkspaceContext::at(input, &workspace_id)?;
        let address = format!("{}/join", site.shared);
        invitations::list(&instance, input, token, address)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/create",
    params(("workspace_id" = String, Path)),
    operation_id = "createInvitation",
    tag = "invitations",
    request_body = CreateInvitation,
    responses(
        (status = 200, description = "The invitation this operation made, also when it is repeated.", body = Invitation),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The operation ID or the secret already stands for something else, or too many invitations are open. Also if email was asked for and is off, or the workspace asked for too many today.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn create_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::create(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/replace",
    params(("workspace_id" = String, Path)),
    operation_id = "replaceInvitation",
    tag = "invitations",
    request_body = ReplaceInvitation,
    responses(
        (status = 200, description = "The new invitation, also when the operation is repeated. The earlier link stopped working.", body = Invitation),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The invitation already ended, the operation ID or the secret stands for something else, too many invitations are open, email was asked for and is off, or the workspace asked for too many today. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn replace_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::replace(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/resend",
    params(("workspace_id" = String, Path)),
    operation_id = "resendInvitation",
    tag = "invitations",
    request_body = ResendInvitation,
    responses(
        (status = 200, description = "The invitation, whose email is waiting to be sent again. Repeating the operation sends nothing more.", body = Invitation),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The email did not fail or is not the last one, the invitation ended, email is off, or the workspace asked for too many today. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn resend_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::resend(&instance, input, token, &workspace_id)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/{workspace_id}/invitations/revoke",
    params(("workspace_id" = String, Path)),
    operation_id = "revokeInvitation",
    tag = "invitations",
    request_body = RevokeInvitation,
    responses(
        (status = 204, description = "The link does not work any more."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, description = "The invitation was used or replaced. Read the list again.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn revoke_invitation(
    axum::extract::Path(workspace_id): axum::extract::Path<String>,
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::revoke(&instance, input, token, &workspace_id).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/invitations/preview",
    operation_id = "previewInvitation",
    tag = "invitations",
    request_body = PreviewInvitation,
    responses(
        (status = 200, description = "Where the invitation leads. Asking changes nothing.", body = InvitationPreview),
        (status = 400, body = Failure),
        (status = 401, description = "`actor` is not signed in here.", body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn preview_invitation(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers);
        invitations::preview(&instance, input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/invitations/accept",
    operation_id = "acceptInvitation",
    tag = "invitations",
    request_body = AcceptInvitation,
    responses(
        (status = 200, description = "The membership this account has in the workspace, also when it is repeated.", body = Joined),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn accept_invitation(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        invitations::accept(&instance, &input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/invitations/join",
    operation_id = "joinWithInvitation",
    tag = "invitations",
    request_body = JoinWithInvitation,
    responses(
        (status = 200, description = "Account made, joined and signed in, also when the same person repeats it.", body = Joined),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, description = "No such invitation on this instance.", body = Failure),
        (status = 409, description = "The username is taken, or this browser is already signed in.", body = Failure),
        (status = 410, description = "The invitation was used, revoked, replaced or has expired.", body = Failure),
        (status = 422, description = "Check the username and the password.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn join_with_invitation(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let current = session_token(&instance, &headers).map(str::to_owned);
        let device = device(&headers);
        let Welcome {
            instance,
            token,
            joined,
        } = invitations::join(&database, instance, input, current, &device).await?;
        let mut response = issued(&instance, &token);
        *response.status_mut() = StatusCode::OK;
        let (head, _) = response.into_parts();
        Ok::<_, Failure>((head.headers, Json(joined)))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/workspaces/create",
    operation_id = "createWorkspace",
    tag = "workspaces",
    request_body = CreateWorkspace,
    responses(
        (status = 200, body = Workspace),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, body = Failure),
        (status = 409, body = Failure),
        (status = 422, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn create_workspace(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        workspaces::create(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/sessions/revoke",
    operation_id = "revokeSession",
    tag = "accounts",
    request_body = Revoke,
    responses(
        (status = 204, description = "Session ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn revoke_session(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let mut response = StatusCode::NO_CONTENT.into_response();
        if sessions::revoke(&instance, input, token).await? {
            let cookie = format!(
                "{}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
                session_name(&instance)
            );
            response.headers_mut().insert(
                header::SET_COOKIE,
                cookie.parse().map_err(|_| Failure::Unavailable)?,
            );
        }
        Ok::<_, Failure>(response)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    get,
    path = "/api/client-authorization",
    operation_id = "getClientAuthorization",
    tag = "clients",
    responses(
        (status = 200, body = ClientAuthorization),
        (status = 503, body = Failure)
    )
)]
pub async fn get_client_authorization(
    State(database): State<crate::instance::Database>,
    axum::Extension(site): axum::Extension<Site>,
) -> impl IntoResponse {
    let result = database
        .acquire()
        .await
        .map(|instance| {
            Json(ClientAuthorization {
                instance_id: instance.id.clone(),
                authorize_url: format!("{}/authorize", site.web),
            })
        })
        .ok_or(Failure::Unavailable);
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/client-authorization/approve",
    operation_id = "approveClient",
    tag = "clients",
    request_body = ApproveClient,
    responses(
        (status = 200, body = ClientCode),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only a browser session may approve a client.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn approve_client(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        clients::approve(&instance, input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/client-authorization/exchange",
    operation_id = "exchangeClientCode",
    tag = "clients",
    request_body = ExchangeClientCode,
    responses(
        (status = 200, description = "Session for the native client that started the request.", body = ClientSession),
        (status = 400, body = Failure),
        (status = 403, description = "The code is spent or was not issued to this client. Repeating a proven code also ends its session.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn exchange_client_code(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        // Browsers always identify themselves here. Keep the credential out of pages.
        if headers.contains_key(header::ORIGIN) || headers.contains_key("sec-fetch-site") {
            return Err(Failure::InvalidRequest);
        }
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        clients::exchange(&instance, input, &device(&headers))
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/account",
    operation_id = "getAccount",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = AccountDetails),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn get_account(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let input: AccountContext = input;
        passwords::details(&instance, &input, token).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/account/password",
    operation_id = "changePassword",
    tag = "accounts",
    request_body = ChangePassword,
    responses(
        (status = 204, description = "Changed. Every other session of the account ended."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, body = Failure),
        (status = 422, description = "The current password is wrong, or the new one is not allowed.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn change_password(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::change(&database, instance, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/account/email",
    operation_id = "setEmail",
    tag = "accounts",
    request_body = SetEmail,
    responses(
        (status = 204, description = "A code is on its way, or the address was removed."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 409, description = "This instance sends no email, or was asked to too often.", body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn set_email(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::set_email(&database, instance, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/account/email/confirm",
    operation_id = "confirmEmail",
    tag = "accounts",
    request_body = ConfirmEmail,
    responses(
        (status = 204, description = "The address belongs to the account."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 410, description = "There is no code to type any more.", body = Failure),
        (status = 422, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn confirm_email(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::confirm_email(&instance, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/accounts",
    operation_id = "listAccounts",
    tag = "accounts",
    request_body = AccountContext,
    responses(
        (status = 200, body = Accounts),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator, and not about another one.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn list_accounts(
    State(database): State<crate::instance::Database>,
    axum::Extension(site): axum::Extension<Site>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        let input: AccountContext = input;
        let address = format!("{}/reset", site.shared);
        passwords::list(&instance, &input, token, address)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/accounts/reset",
    operation_id = "makeResetLink",
    tag = "accounts",
    request_body = MakeReset,
    responses(
        (status = 200, description = "The link works, and earlier ones do not.", body = MadeReset),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator, and not about another one.", body = Failure),
        (status = 409, body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn make_reset_link(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::make_link(&database, instance, input, token)
            .await
            .map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/accounts/reset/cancel",
    operation_id = "cancelResetLink",
    tag = "accounts",
    request_body = CancelReset,
    responses(
        (status = 204, description = "No link that an administrator made works."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator, and not about another one.", body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn cancel_reset_link(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        let token = session_token(&instance, &headers).ok_or(Failure::Unauthorized)?;
        passwords::cancel_link(&instance, input, token).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/password/forgot",
    operation_id = "forgotPassword",
    tag = "accounts",
    request_body = ForgotPassword,
    responses(
        (status = 204, description = "Heard. Says nothing about whether there is such an account."),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 409, description = "This instance sends no email.", body = Failure),
        (status = 422, description = "No username looks like this.", body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn forgot_password(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        passwords::forgot(&instance, input).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/password/link",
    operation_id = "previewReset",
    tag = "accounts",
    request_body = OpenReset,
    responses(
        (status = 200, body = ResetPreview),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn preview_reset(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        passwords::preview(&instance, input).await.map(Json)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[utoipa::path(
    post,
    path = "/api/password/reset",
    operation_id = "resetPassword",
    tag = "accounts",
    request_body = ResetPassword,
    responses(
        (status = 204, description = "Set. Every session of the account ended, and none began."),
        (status = 400, body = Failure),
        (status = 403, description = "Not available to a native client.", body = Failure),
        (status = 404, body = Failure),
        (status = 410, body = Failure),
        (status = 422, body = Failure),
        (status = 429, body = Failure),
        (status = 503, body = Failure)
    )
)]
pub async fn reset_password(
    State(database): State<crate::instance::Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.acquire().await, &headers, &body)?;
        passwords::reset(&database, instance, input).await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Snowblocks API",
        version = "0.1.0",
        description = "HTTP API exposed by the standalone Snowblocks server."
    ),
    paths(
        get_health,
        get_readiness,
        claim_instance,
        sign_in,
        list_sessions,
        revoke_session,
        create_workspace,
        open_workspace,
        list_workspaces,
        list_blocks,
        follow_blocks,
        add_block,
        edit_block,
        remove_block,
        arrange_blocks,
        list_members,
        change_member_role,
        remove_member,
        transfer_ownership,
        leave_workspace,
        delete_workspace,
        list_invitations,
        create_invitation,
        replace_invitation,
        revoke_invitation,
        resend_invitation,
        preview_invitation,
        accept_invitation,
        join_with_invitation,
        get_client_authorization,
        approve_client,
        exchange_client_code,
        get_account,
        change_password,
        set_email,
        confirm_email,
        list_accounts,
        make_reset_link,
        cancel_reset_link,
        forgot_password,
        preview_reset,
        reset_password
    ),
    components(schemas(
        HealthResponse,
        HealthStatus,
        Readiness,
        Claim,
        ClaimError,
        SignIn,
        Failure,
        AccountContext,
        Revoke,
        CreateWorkspace,
        WorkspaceContext,
        Session,
        Directory,
        Role,
        Workspace,
        Blocks,
        ReadBlocks,
        Point,
        FollowBlocks,
        BlockChanges,
        Block,
        Paint,
        Glyph,
        AddBlock,
        EditBlock,
        BlockFields,
        RemoveBlock,
        BlockChange,
        Effect,
        ArrangeBlocks,
        Arrangement,
        Layout,
        LayoutEntry,
        Folder,
        Member,
        ChangeRole,
        RemoveMember,
        TransferOwnership,
        EndWorkspace,
        Invitations,
        Invitation,
        InvitationState,
        InvitationEmail,
        EmailState,
        EmailProblem,
        EmailSetup,
        CreateInvitation,
        ReplaceInvitation,
        ResendInvitation,
        RevokeInvitation,
        PreviewInvitation,
        InvitationPreview,
        AcceptInvitation,
        Joined,
        JoinWithInvitation,
        ClientAuthorization,
        ApproveClient,
        ClientCode,
        ExchangeClientCode,
        ClientSession,
        AccountDetails,
        AccountEvent,
        Happened,
        WaitingAddress,
        ChangePassword,
        SetEmail,
        ConfirmEmail,
        Accounts,
        Account,
        MakeReset,
        MadeReset,
        CancelReset,
        ForgotPassword,
        OpenReset,
        ResetPreview,
        ResetPassword,
        MemberReset
    ))
)]
struct ApiDoc;

/// Builds the deterministic `OpenAPI` document for the server's HTTP operations.
#[must_use]
pub fn openapi_document() -> utoipa::openapi::OpenApi {
    ApiDoc::openapi()
}

/// Renders the server's `OpenAPI` document as pretty-printed JSON with a trailing newline.
///
/// # Errors
///
/// Returns [`serde_json::Error`] if serialization fails.
pub fn openapi_json() -> Result<String, serde_json::Error> {
    let mut json = serde_json::to_string_pretty(&openapi_document())?;
    json.push('\n');
    Ok(json)
}
