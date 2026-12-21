use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use anyhow::{Context, Result, ensure};
use argon2::{Argon2, password_hash::PasswordHasher};
use email_address::{EmailAddress, Options};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use utoipa::ToSchema;

use crate::{ServerConfig, instance::Instance};

fn secret() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| anyhow::anyhow!("Random source unavailable"))?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}

fn digest(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

/// Issue a ten-minute code from the operator's local database connection.
///
/// # Errors
/// Fails if setup has closed, the database is unavailable or the file cannot be created.
pub async fn issue_setup_code(config: &ServerConfig, path: &Path) -> Result<()> {
    let instance = Instance::open(config.database_socket.as_deref())
        .await
        .context("Check the local database socket and migration history")?;
    let code = secret()?;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?;
    let issued = instance
        .db()
        .execute(
            "UPDATE installation SET setup_code_hash = $1,
                setup_expires_at = clock_timestamp() + interval '10 minutes' WHERE NOT claimed",
            &[&digest(&code)],
        )
        .await
        .ok()
        .context("Could not issue a setup code")?;
    ensure!(issued == 1, "This instance has already been claimed");
    writeln!(file, "{code}")?;
    Ok(())
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Claim {
    instance_id: String,
    code: String,
    username: String,
    password: String,
    email: Option<String>,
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
    Unavailable,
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
    ResumeSetup {
        instance_id: String,
        account_id: String,
        username: String,
    },
    NeedsAttention,
}

pub(crate) async fn readiness(instance: &Instance, token: Option<&str>) -> Result<Readiness> {
    let row = instance
        .db()
        .query_one(
            "SELECT claimed, accounts.id::text, username FROM installation
             LEFT JOIN sessions ON token_hash = $1 AND expires_at > now()
             LEFT JOIN accounts ON accounts.id = account_id AND instance_admin
             WHERE installation.id::text = $2",
            &[&token.map(digest), &instance.id],
        )
        .await?;
    let instance_id = instance.id.clone();
    if !row.try_get::<_, bool>(0)? {
        Ok(Readiness::SetupRequired { instance_id })
    } else if let Some(account_id) = row.try_get(1)? {
        Ok(Readiness::ResumeSetup {
            instance_id,
            account_id,
            username: row.try_get(2)?,
        })
    } else {
        Ok(Readiness::Claimed { instance_id })
    }
}

impl Claim {
    fn validate(&self) -> Result<(), ClaimError> {
        if !(1..=64).contains(&self.username.len())
            || !self
                .username
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.'))
        {
            return Err(ClaimError::InvalidUsername);
        }
        if !(15..=256).contains(&self.password.chars().count()) || self.password.trim().is_empty() {
            return Err(ClaimError::InvalidPassword);
        }
        if let Some(email) = &self.email
            && (email.len() > 254
                || email.chars().any(char::is_control)
                || EmailAddress::parse_with_options(
                    email,
                    Options::default().without_display_text(),
                )
                .is_err())
        {
            return Err(ClaimError::InvalidEmail);
        }
        Ok(())
    }
}

pub(crate) async fn claim(instance: &Instance, mut input: Claim) -> Result<String, ClaimError> {
    use ClaimError::{Claimed, InvalidCode, Unavailable};
    let db = instance.db();
    let code = digest(input.code.trim());
    // Avoid expensive password work until a live operator code matches.
    let row = db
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
    input.email = input.email.filter(|v| !v.is_empty());
    input.validate()?;
    let password_hash = tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(input.password.as_bytes())
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| Unavailable)?
    .map_err(|_| Unavailable)?;
    let token = secret().map_err(|_| Unavailable)?;
    // The conditional update locks the singleton and rechecks the proof after
    // concurrent issuance or claim. Both inserts depend on its returned row.
    let inserted = db
        .execute(
            include_str!("claim.sql"),
            &[
                &input.instance_id,
                &code,
                &input.username,
                &password_hash,
                &input.email,
                &digest(&token),
            ],
        )
        .await
        .map_err(|_| Unavailable)?;
    if inserted == 1 {
        return Ok(token);
    }
    match readiness(instance, None).await {
        Ok(Readiness::Claimed { .. }) => Err(Claimed),
        Ok(_) => Err(InvalidCode),
        Err(_) => Err(Unavailable),
    }
}
