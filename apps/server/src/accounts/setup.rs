use std::io::Write as _;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::credentials::{valid_email, valid_password, valid_username};
use super::hashing::KNOWN;
use super::passwords::Happened;
use super::sessions::app;
use super::turn::AccountTurn;
use crate::config::ServerConfig;
use crate::platform::{Database, Failure, Write, digest, installation_at, operator, secret};

/// The database for a command on the host.
async fn database(config: &ServerConfig) -> Result<Database> {
    let socket = config.database_socket.as_deref();
    let socket = socket.context("Set SNOWBLOCKS_DATABASE_SOCKET to the folder of the socket")?;
    Ok(operator(&socket.into()).await?)
}

/// Which installation the database of an operator holds. Unlike the other commands on the host
/// this changes nothing, also when another version of Snowblocks uses the database.
///
/// # Errors
/// Fails if the database cannot be reached or holds no installation.
pub async fn installed(socket: &Path) -> Result<String> {
    Ok(installation_at(&socket.into()).await?)
}

/// Issue a code from the operator's local database connection. It works for 30 minutes.
///
/// # Errors
/// Fails if setup has closed, the database is unavailable or the file cannot be created.
pub async fn issue_setup_code(config: &ServerConfig, path: &Path) -> Result<()> {
    let db = database(config).await?;
    let (code, write) = new_setup_code(&db).await?;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?;
    let result = async {
        writeln!(file, "{code}")?;
        write.commit().await.ok().context(NOT_ISSUED)
    }
    .await;
    if result.is_err()
        && let (Ok(created), Ok(current)) = (file.metadata(), path.symlink_metadata())
        && (created.dev(), created.ino()) == (current.dev(), current.ino())
    {
        std::fs::remove_file(path)?;
    }
    result
}

/// The link that opens the first setup, with a new code. The code is behind the `#`, so a browser
/// sends it nowhere by opening the link.
///
/// # Errors
/// Fails if setup has closed or the database is unavailable.
pub async fn setup_link(config: &ServerConfig) -> Result<String> {
    let db = database(config).await?;
    let (code, write) = new_setup_code(&db).await?;
    write.commit().await.ok().context(NOT_ISSUED)?;
    let instance = db.id().context(NOT_ISSUED)?;
    Ok(format!("{}/setup#{instance}.{code}", config.page()))
}

const NOT_ISSUED: &str = "Could not issue a setup code";

/// A code in place of every earlier one. It works once the write is committed.
async fn new_setup_code(db: &Database) -> Result<(String, Write)> {
    let code = secret()?;
    let (write, issued) = store_setup_code(db, &code).await.ok().context(NOT_ISSUED)?;
    ensure!(issued == 1, "This instance has already been claimed");
    Ok((code, write))
}

/// Says how many installations wait for a code.
async fn store_setup_code(db: &Database, code: &str) -> Result<(Write, u64), Failure> {
    let mut write = Write::begin(db).await?;
    let issued = sqlx::query!(
        "UPDATE installation SET setup_code_hash = $1,
            setup_expires_at = clock_timestamp() + interval '30 minutes' WHERE NOT claimed",
        digest(code),
    )
    .execute(write.db())
    .await?;
    Ok((write, issued.rows_affected()))
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Claim {
    pub instance_id: String,
    pub code: String,
    pub username: String,
    /// Together with the username one of two names for the account. Nobody confirms it.
    pub email: String,
    pub password: String,
    /// As in `SignIn`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_proof: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "error", rename_all = "snake_case")]
pub(crate) enum ClaimError {
    InvalidRequest,
    InvalidCode,
    InvalidUsername,
    InvalidPassword,
    InvalidEmail,
    Claimed,
    /// Too much password work waits already.
    Busy,
    Unavailable,
}

impl From<sqlx::Error> for ClaimError {
    fn from(_: sqlx::Error) -> Self {
        Self::Unavailable
    }
}

impl From<Failure> for ClaimError {
    fn from(failure: Failure) -> Self {
        match failure {
            Failure::Busy => Self::Busy,
            Failure::InvalidRequest => Self::InvalidRequest,
            _ => Self::Unavailable,
        }
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Readiness {
    SetupRequired {
        instance_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(required = false)]
        files: Option<crate::FileProblem>,
    },
    Claimed {
        instance_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(required = false)]
        files: Option<crate::FileProblem>,
    },
    SessionEnded {
        instance_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(required = false)]
        files: Option<crate::FileProblem>,
    },
    SignedIn {
        instance_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(required = false)]
        files: Option<crate::FileProblem>,
        account_id: String,
        username: String,
        name: String,
    },
    ResumeSetup {
        instance_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[schema(required = false)]
        files: Option<crate::FileProblem>,
        account_id: String,
        username: String,
        name: String,
    },
    Starting,
    NeedsAttention,
    /// A new version takes over, or the one from before comes back. Nobody can use it meanwhile.
    Updating {
        database: Underneath,
    },
}

/// How it is behind the door that an update keeps closed.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Underneath {
    Ready,
    Starting,
    NeedsAttention,
}

pub(crate) async fn readiness(
    db: &Database,
    token: Option<&str>,
    files: Option<crate::FileProblem>,
) -> Result<Readiness, Failure> {
    let instance_id = db.id().ok_or(Failure::Unavailable)?.to_owned();
    let found = sqlx::query!(
        r#"SELECT i.claimed AS "claimed!", a.id::text AS "account?", a.username AS "username?",
            a.name AS "name?",
            a.instance_admin AND NOT EXISTS (SELECT FROM workspaces) AS "resumes?"
        FROM installation i
        LEFT JOIN sessions s ON s.token_hash = $1 AND s.expires_at > now()
        LEFT JOIN accounts a ON a.id = s.account_id
        WHERE i.id::text = $2"#,
        token.map(digest),
        instance_id,
    )
    .fetch_one(db.pool()?)
    .await?;
    if !found.claimed {
        return Ok(Readiness::SetupRequired { instance_id, files });
    }
    Ok(match (found.account, found.username, found.name) {
        (Some(account_id), Some(username), Some(name)) if found.resumes == Some(true) => {
            Readiness::ResumeSetup {
                instance_id,
                files,
                account_id,
                username,
                name,
            }
        }
        (Some(account_id), Some(username), Some(name)) => Readiness::SignedIn {
            instance_id,
            files,
            account_id,
            username,
            name,
        },
        _ if token.is_some() => Readiness::SessionEnded { instance_id, files },
        _ => Readiness::Claimed { instance_id, files },
    })
}

impl Claim {
    fn validate(&self) -> Result<(), ClaimError> {
        if !valid_username(&self.username) {
            return Err(ClaimError::InvalidUsername);
        }
        if !valid_email(&self.email) {
            return Err(ClaimError::InvalidEmail);
        }
        if !valid_password(&self.password, &self.username, &self.email) {
            return Err(ClaimError::InvalidPassword);
        }
        Ok(())
    }
}

pub(crate) async fn claim(db: &Database, input: Claim, device: &str) -> Result<String, ClaimError> {
    use ClaimError::{Claimed, InvalidCode, Unavailable};
    let code = digest(input.code.trim());
    // Avoid expensive password work until a live operator code matches.
    let setup = sqlx::query!(
        "SELECT claimed, setup_code_hash = $1 AND setup_expires_at > now() AS matches
        FROM installation WHERE id::text = $2",
        code,
        input.instance_id,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(InvalidCode)?;
    if setup.claimed {
        return Err(Claimed);
    }
    if setup.matches != Some(true) {
        return Err(InvalidCode);
    }
    input.validate()?;
    let app = app(input.app_proof.as_deref())?;
    let place = KNOWN.enter()?;
    let password_hash = place.hash(input.password).await?;
    drop(place);
    let token = secret().map_err(|_| Unavailable)?;
    // The conditional update locks the singleton and rechecks the proof after
    // concurrent issuance or claim. Both inserts depend on its returned row.
    let begun = sqlx::query_file!(
        "src/accounts/claim.sql",
        input.instance_id,
        code,
        input.username,
        password_hash,
        input.email,
        digest(&token),
        device,
        app,
    )
    .execute(db.pool()?)
    .await?;
    if begun.rows_affected() == 1 {
        return Ok(token);
    }
    match readiness(db, None, None).await? {
        Readiness::Claimed { .. } => Err(Claimed),
        _ => Err(InvalidCode),
    }
}

/// Someone who can be let in again from the host.
#[derive(Serialize)]
pub struct Recoverable {
    pub username: String,
    /// They may know only this one of their two names.
    pub email: String,
}

/// Every administrator, for whoever has the operator's private database socket.
///
/// # Errors
/// Fails if the database is unavailable.
pub async fn administrators(config: &ServerConfig) -> Result<Vec<Recoverable>> {
    let db = database(config).await?;
    let all = sqlx::query_as!(
        Recoverable,
        "SELECT username, email FROM accounts WHERE instance_admin ORDER BY lower(username)",
    )
    .fetch_all(db.pool().ok().context("The database is unavailable")?)
    .await;
    all.ok().context("Could not read the administrators")
}

/// Reset one existing administrator, by username or email address, via the operator's private
/// database socket.
///
/// # Errors
/// Returns an error if the password is invalid, the administrator doesn't exist
/// or the database cannot commit both changes together.
pub async fn recover_admin(config: &ServerConfig, name: &str, password: String) -> Result<()> {
    ensure!(
        valid_password(&password, name, name),
        "Use 15–256 characters that are not a common password, the name you entered or a repeated pattern"
    );
    let db = database(config).await?;
    let hash = async { KNOWN.enter()?.hash(password).await }
        .await
        .ok()
        .context("Password hashing failed")?;
    recover(&db, name, &hash).await.ok().context(
        "Could not reset the password. Check the username or email address of the administrator",
    )
}

pub(crate) async fn recover(db: &Database, name: &str, hash: &str) -> Result<(), Failure> {
    let mut turn = AccountTurn::for_operator(db, name).await?;
    turn.set_password(hash, Happened::PasswordRecovered, None, None)
        .await?;
    turn.commit().await
}
