use axum::Json;
use axum::response::{IntoResponse, Response};
use http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug, PartialEq, Eq, Serialize, ToSchema)]
#[serde(tag = "error", rename_all = "snake_case")]
pub(crate) enum Failure {
    InvalidRequest,
    InvalidName,
    InvalidDestination,
    /// Not the name of a time zone, such as `Europe/Prague`.
    InvalidTimeZone,
    /// Not the code of a currency, such as `EUR`.
    InvalidCurrency,
    /// Not what one of a currency can be worth in another, such as `1.153`.
    InvalidRate,
    /// Nobody knows a rate between the currency that the workspace has and the one that it should get.
    NoRate,
    /// Open deals are in this currency, and without its rate nobody knows what they are worth.
    CurrencyUsed {
        deals: i64,
    },
    /// The workspace has as many other currencies as it can have.
    CurrencyLimit,
    /// No app in the list has this ID, or it is no longer offered.
    AppUnavailable,
    /// The block stands for no app, so it has no logo to show.
    NoLogo,
    Forbidden,
    Unauthorized,
    InvalidCredentials,
    AccessChanged,
    /// A handover needs a different member who may edit records.
    RecipientUnavailable,
    /// The Owner cannot leave before someone else is the Owner.
    OwnerMustTransfer,
    /// The instance keeps at least one administrator.
    LastAdministrator,
    OperationReused,
    BlockChanged,
    BlockUnavailable,
    /// Someone gave the workspace another name meanwhile.
    NameChanged,
    /// Someone else set another time zone or currency meanwhile.
    SettingsChanged,
    LayoutChanged,
    HistoryUnavailable,
    FieldUnknown,
    FieldNameTaken,
    FieldLimit,
    FieldChanged {
        now: serde_json::Value,
    },
    FieldUsed {
        records: i64,
    },
    /// The list has no such option, or the team removed it.
    OptionUnknown,
    /// Somebody made the option say something else than whoever wants to change it saw.
    OptionChanged {
        /// What the person is called. None if the history does not tell.
        by: Option<String>,
        /// What the agent called itself that did it for this person.
        agent: Option<String>,
    },
    /// Another option of the list has this name.
    OptionNameTaken,
    /// The list has as many options as it can have.
    OptionLimit {
        most: usize,
    },
    /// It is the last one, and the list cannot be without.
    LastOption,
    /// Snowblocks knows this option by what it means, so only its name changes, or nothing stands
    /// there.
    OptionFixed,
    OptionMany {
        records: usize,
    },
    /// Records have it, and nobody said which one they get.
    OptionUsed {
        records: i64,
        /// Those of them that are in the trash.
        trashed: i64,
        /// The one to offer first.
        to: Option<String>,
    },
    /// What a run or a change did to options is only taken back by whoever may change them.
    OptionsForAdmins,
    /// No change and no run of this workspace has this ID.
    ChangeUnknown,
    /// The selection is not the size the caller confirmed.
    CountChanged {
        records: i64,
    },
    /// The page was loaded before the server was updated, and has to be loaded again.
    ClientTooOld,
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
    /// No terminal asked for this sign-in, or whoever allowed it signed out since.
    SignInUnknown,
    /// Someone answered it, or the terminal has its session already.
    SignInUsed,
    SignInRefused,
    /// Nobody allowed it in time.
    SignInExpired,
    /// Not the name of a host on the internet.
    InvalidDomain,
    /// Nobody has shown that the domain leads to this instance.
    DomainUnproven,
    /// The operator of the instance did not open it at an IP address.
    DomainNeedsIp,
    /// Someone set another domain meanwhile.
    DomainChanged,
    /// Not a still PNG, JPEG or WebP image, or a damaged one.
    InvalidPicture,
    /// The file has more bytes than a picture may have.
    PictureTooLarge,
    /// The image has more pixels than the server would unpack, however small the file is.
    PictureTooManyPixels,
    /// Someone chose another picture meanwhile, or removed it.
    PictureChanged,
    /// No such picture, or none that whoever asks may see.
    PictureUnavailable,
    FileTooLarge,
    UploadIdle,
    FileUnavailable,
    FileTrashed,
    FileMissing,
    NoFileFolder,
    NoRoom,
    /// Nothing here can update this instance: its image comes from Docker Compose, or somebody
    /// built it.
    NoUpdater,
    /// Nothing answered where the releases are.
    NoReleases,
    /// What answered there is not a list of versions that we signed.
    ReleaseRefused,
    /// Too many attempts at this in the last minute.
    RateLimited,
    /// Too many attempts at this in the last day.
    TooManyToday,
    /// Too many others wait for the same work. It says nothing about whoever asks.
    Busy,
    /// The instance is being updated, so it did not even look at the request.
    Updating,
    Unavailable,
}

/// `Unavailable` hides why, which can hold what somebody wrote. A test that fails says it.
#[cfg(test)]
pub(super) fn explain(why: &dyn std::fmt::Debug) {
    eprintln!("Unavailable: {why:?}");
}

/// A database error is never a refusal. It says that nobody knows the outcome, and the client
/// repeats the same operation. What a constraint refuses on purpose is asked for with
/// `ON CONFLICT`, and our own code decides what that means.
impl From<sqlx::Error> for Failure {
    #[cfg_attr(not(test), expect(unused_variables, reason = "only a test says it"))]
    fn from(error: sqlx::Error) -> Self {
        #[cfg(test)]
        explain(&error);
        Self::Unavailable
    }
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let status = match self {
            Self::InvalidRequest => StatusCode::BAD_REQUEST,
            Self::InvalidCredentials | Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::InvalidName
            | Self::InvalidDestination
            | Self::InvalidTimeZone
            | Self::InvalidCurrency
            | Self::InvalidRate
            | Self::AppUnavailable
            | Self::NoLogo
            | Self::InvalidUsername
            | Self::InvalidEmail
            | Self::InvalidPassword
            | Self::InvalidDomain
            | Self::InvalidPicture
            | Self::PictureTooManyPixels
            | Self::WrongPassword => StatusCode::UNPROCESSABLE_ENTITY,
            Self::UploadIdle => StatusCode::REQUEST_TIMEOUT,
            Self::PictureTooLarge | Self::FileTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            Self::Forbidden | Self::OptionsForAdmins => StatusCode::FORBIDDEN,
            Self::RateLimited | Self::TooManyToday | Self::Busy => StatusCode::TOO_MANY_REQUESTS,
            Self::AccessChanged
            | Self::RecipientUnavailable
            | Self::OwnerMustTransfer
            | Self::LastAdministrator
            | Self::OperationReused
            | Self::BlockChanged
            | Self::NameChanged
            | Self::SettingsChanged
            | Self::NoRate
            | Self::CurrencyUsed { .. }
            | Self::CurrencyLimit
            | Self::OptionChanged { .. }
            | Self::FieldNameTaken
            | Self::FieldLimit
            | Self::FieldChanged { .. }
            | Self::FieldUsed { .. }
            | Self::OptionNameTaken
            | Self::OptionLimit { .. }
            | Self::LastOption
            | Self::OptionMany { .. }
            | Self::OptionFixed
            | Self::OptionUsed { .. }
            | Self::LayoutChanged
            | Self::HistoryUnavailable
            | Self::ClientTooOld
            | Self::Restored
            | Self::UsernameTaken
            | Self::EmailTaken
            | Self::DomainUnproven
            | Self::DomainNeedsIp
            | Self::DomainChanged
            | Self::PictureChanged
            | Self::NoUpdater
            | Self::NoReleases
            | Self::ReleaseRefused
            | Self::CountChanged { .. }
            | Self::InvitationLimit => StatusCode::CONFLICT,
            Self::BlockUnavailable
            | Self::FileUnavailable
            | Self::FileTrashed
            | Self::FileMissing
            | Self::PictureUnavailable
            | Self::ChangeUnknown
            | Self::FieldUnknown
            | Self::OptionUnknown
            | Self::InvitationUnknown
            | Self::ResetUnknown
            | Self::SignInUnknown => StatusCode::NOT_FOUND,
            Self::InvitationUsed
            | Self::InvitationRevoked
            | Self::InvitationReplaced
            | Self::InvitationExpired
            | Self::ResetUsed
            | Self::ResetReplaced
            | Self::ResetExpired
            | Self::SignInUsed
            | Self::SignInRefused
            | Self::SignInExpired => StatusCode::GONE,
            Self::NoRoom | Self::NoFileFolder | Self::Updating | Self::Unavailable => {
                StatusCode::SERVICE_UNAVAILABLE
            }
        };
        (status, Json(self)).into_response()
    }
}
