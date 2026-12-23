use axum::Json;
use axum::response::{IntoResponse, Response};
use http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
#[serde(tag = "error", rename_all = "snake_case")]
pub(crate) enum Failure {
    InvalidRequest,
    InvalidName,
    InvalidDestination,
    Forbidden,
    Unauthorized,
    InvalidCredentials,
    AccessChanged,
    /// The Owner cannot leave before someone else is the Owner.
    OwnerMustTransfer,
    OperationReused,
    BlockChanged,
    BlockUnavailable,
    LayoutChanged,
    HistoryUnavailable,
    Restored,
    InvalidUsername,
    InvalidEmail,
    InvalidPassword,
    UsernameTaken,
    EmailTaken,
    InvitationUnknown,
    InvitationUsed,
    InvitationRevoked,
    InvitationReplaced,
    InvitationExpired,
    /// The workspace has as many open invitations as it can have.
    InvitationLimit,
    /// Not the current password of the person who is signed in.
    WrongPassword,
    /// No link of this instance to set a new password.
    ResetUnknown,
    ResetUsed,
    /// A newer link was made, this one was cancelled, or the password changed since.
    ResetReplaced,
    ResetExpired,
    /// Too many attempts at this in the last minute.
    RateLimited,
    /// Too many attempts at this in the last day.
    TooManyToday,
    /// Too many others wait for the same work. It says nothing about whoever asks.
    Busy,
    Unavailable,
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCredentials | Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::InvalidName
            | Self::InvalidDestination
            | Self::InvalidUsername
            | Self::InvalidEmail
            | Self::InvalidPassword
            | Self::WrongPassword => StatusCode::UNPROCESSABLE_ENTITY,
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
            | Self::EmailTaken
            | Self::InvitationLimit => StatusCode::CONFLICT,
            Self::BlockUnavailable | Self::InvitationUnknown | Self::ResetUnknown => {
                StatusCode::NOT_FOUND
            }
            Self::InvitationUsed
            | Self::InvitationRevoked
            | Self::InvitationReplaced
            | Self::InvitationExpired
            | Self::ResetUsed
            | Self::ResetReplaced
            | Self::ResetExpired => StatusCode::GONE,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        };
        (status, Json(self)).into_response()
    }
}
