use std::io::Write;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::credentials::{valid_email, valid_password, valid_username};
use super::hashing::KNOWN;
use crate::config::ServerConfig;
use crate::platform::{Database, Failure, Instance, digest, operator, secret};

/// Issue a ten-minute code from the operator's local database connection.
///
/// # Errors
/// Fails if setup has closed, the database is unavailable or the file cannot be created.
pub async fn issue_setup_code(config: &ServerConfig, path: &Path) -> Result<()> {
    let mut db = operator(config.database_socket.as_deref())
        .await
        .context("Check the local database socket and migration history")?;
    let code = secret()?;
    let txn = db.transaction().await?;
    let issued = txn
        .execute(
            "UPDATE installation SET setup_code_hash = $1,
                setup_expires_at = clock_timestamp() + interval '10 minutes' WHERE NOT claimed",
            &[&digest(&code)],
        )
        .await
        .ok()
        .context("Could not issue a setup code")?;
    ensure!(issued == 1, "This instance has already been claimed");
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?;
    let result = async {
        writeln!(file, "{code}")?;
        txn.commit().await?;
        Ok(())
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

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Claim {
    instance_id: String,
    code: String,
    username: String,
    /// Together with the username one of two names for the account. Nobody confirms it.
    email: String,
    password: String,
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

impl From<Failure> for ClaimError {
    fn from(failure: Failure) -> Self {
        match failure {
            Failure::Busy => Self::Busy,
            _ => Self::Unavailable,
        }
    }
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Readiness {
    SetupRequired {
        instance_id: String,
    },
    Claimed {
        instance_id: String,
    },
    SessionEnded {
        instance_id: String,
    },
    SignedIn {
        instance_id: String,
        account_id: String,
        username: String,
    },
    ResumeSetup {
        instance_id: String,
        account_id: String,
        username: String,
    },
    Starting,
    NeedsAttention,
}

pub(crate) async fn readiness(instance: &Instance, token: Option<&str>) -> Result<Readiness> {
    let row = instance
        .db()
        .query_one(
            "SELECT claimed, accounts.id::text, username,
                    instance_admin AND NOT EXISTS (SELECT FROM workspaces)
             FROM installation
             LEFT JOIN sessions ON token_hash = $1 AND expires_at > now()
             LEFT JOIN accounts ON accounts.id = account_id
             WHERE installation.id::text = $2",
            &[&token.map(digest), &instance.id],
        )
        .await?;
    let instance_id = instance.id.clone();
    if !row.try_get::<_, bool>(0)? {
        Ok(Readiness::SetupRequired { instance_id })
    } else if let Some(account_id) = row.try_get(1)? {
        if !row.try_get::<_, bool>(3)? {
            return Ok(Readiness::SignedIn {
                instance_id,
                account_id,
                username: row.try_get(2)?,
            });
        }
        Ok(Readiness::ResumeSetup {
            instance_id,
            account_id,
            username: row.try_get(2)?,
        })
    } else if token.is_some() {
        Ok(Readiness::SessionEnded { instance_id })
    } else {
        Ok(Readiness::Claimed { instance_id })
    }
}

impl Claim {
    fn validate(&self) -> Result<(), ClaimError> {
        if !valid_username(&self.username) {
            return Err(ClaimError::InvalidUsername);
        }
        if !valid_email(&self.email) {
            return Err(ClaimError::InvalidEmail);
        }
        if !valid_password(&self.password, &self.username) {
            return Err(ClaimError::InvalidPassword);
        }
        Ok(())
    }
}

pub(crate) async fn claim(
    database: &Database,
    instance: Instance,
    input: Claim,
    device: &str,
) -> Result<(Instance, String), ClaimError> {
    use ClaimError::{Claimed, InvalidCode, Unavailable};
    let code = digest(input.code.trim());
    // Avoid expensive password work until a live operator code matches.
    let row = instance
        .db()
        .query_opt(
            "SELECT claimed, setup_code_hash = $1 AND setup_expires_at > now()
             FROM installation WHERE id::text = $2",
            &[&code, &input.instance_id],
        )
        .await
        .map_err(|_| Unavailable)?;
    let Some(row) = row else {
        return Err(InvalidCode);
    };
    if row.get(0) {
        return Err(Claimed);
    }
    if row.get::<_, Option<bool>>(1) != Some(true) {
        return Err(InvalidCode);
    }
    input.validate()?;
    let place = KNOWN.enter()?;
    // Someone else can use the connection while this one works on the password.
    drop(instance);
    let password_hash = place.hash(input.password).await?;
    let instance = database.acquire().await.ok_or(Unavailable)?;
    let token = secret().map_err(|_| Unavailable)?;
    // The conditional update locks the singleton and rechecks the proof after
    // concurrent issuance or claim. Both inserts depend on its returned row.
    let inserted = instance
        .db()
        .execute(
            include_str!("claim.sql"),
            &[
                &input.instance_id,
                &code,
                &input.username,
                &password_hash,
                &input.email,
                &digest(&token),
                &device,
            ],
        )
        .await
        .map_err(|_| Unavailable)?;
    if inserted == 1 {
        return Ok((instance, token));
    }
    match readiness(&instance, None).await {
        Ok(Readiness::Claimed { .. }) => Err(Claimed),
        Ok(_) => Err(InvalidCode),
        Err(_) => Err(Unavailable),
    }
}

/// Reset one existing administrator via the operator's private database socket.
///
/// # Errors
/// Returns an error if the password is invalid, the administrator doesn't exist
/// or the database cannot commit both changes together.
pub async fn recover_admin(config: &ServerConfig, username: &str, password: String) -> Result<()> {
    ensure!(
        valid_password(&password, username),
        "Use 15–256 characters that are not a common password, the username or a repeated pattern"
    );
    let db = operator(config.database_socket.as_deref())
        .await
        .context("Check the local database socket and migration history")?;
    let hash = async { KNOWN.enter()?.hash(password).await }
        .await
        .ok()
        .context("Password hashing failed")?;
    let recovered: bool = db
        .query_one("SELECT recover_administrator($1,$2)", &[&username, &hash])
        .await
        .ok()
        .context("Could not reset this administrator")?
        .get(0);
    ensure!(recovered, "Could not reset this administrator");
    Ok(())
}
