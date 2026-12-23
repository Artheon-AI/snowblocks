use std::io::Write;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

use anyhow::{Context, Result, ensure};
use email_address::{EmailAddress, Options};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use utoipa::ToSchema;

use crate::{
    ServerConfig,
    hashing::KNOWN,
    instance::{Database, Instance},
    sessions::Failure,
};

pub(super) fn secret() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| anyhow::anyhow!("Random source unavailable"))?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}

pub(super) fn digest(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

/// Issue a ten-minute code from the operator's local database connection.
///
/// # Errors
/// Fails if setup has closed, the database is unavailable or the file cannot be created.
pub async fn issue_setup_code(config: &ServerConfig, path: &Path) -> Result<()> {
    let mut db = crate::instance::operator(config.database_socket.as_deref())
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

pub(super) fn valid_username(username: &str) -> bool {
    (1..=64).contains(&username.len())
        && username
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.'))
}

/// The one check of an email address. It allows only ASCII, so that PostgreSQL compares the
/// letter case in the same way whatever its locale. Browsers write other domains that way too.
pub(super) fn valid_email(email: &str) -> bool {
    let options = Options::default()
        .with_required_tld()
        .without_domain_literal()
        .without_display_text();
    email.len() <= 254
        && email.bytes().all(|c| c.is_ascii_graphic())
        && EmailAddress::parse_with_options(email, options).is_ok()
}

/// Whether an account could have this name. A username has no `@` and every address has one,
/// so the two never stand for different accounts.
pub(super) fn possible_name(name: &str) -> bool {
    valid_username(name) || (name.len() <= 254 && name.contains('@'))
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

/// What people reach for when they have to make a password longer. Longest first.
const OBVIOUS: [&str; 22] = [
    "abcdefghijklmnopqrstuvwxyz",
    "administrator",
    "qwertyuiop",
    "1234567890",
    "snowblocks",
    "123456789",
    "asdfghjkl",
    "12345678",
    "iloveyou",
    "password",
    "passwort",
    "changeme",
    "letmein",
    "welcome",
    "zxcvbnm",
    "secret",
    "qwerty",
    "admin",
    "login",
    "1234",
    "asdf",
    "abc",
];

/// Long enough, and not made of what everyone tries first. NIST SP 800-63B-4 asks for 15
/// characters where a password is all there is, for a list of obvious ones to refuse, and
/// against rules such as one digit and one capital. What is left without the obvious parts
/// has to be six characters, and there have to be six different ones.
pub(super) fn valid_password(password: &str, username: &str) -> bool {
    if !(15..=256).contains(&password.chars().count()) {
        return false;
    }
    let lower = password.to_lowercase();
    let mut rest = lower.clone();
    let username = username.to_lowercase();
    if username.len() >= 3 {
        rest = rest.replace(&username, "");
    }
    for obvious in OBVIOUS {
        rest = rest.replace(obvious, "");
    }
    let counts = |c: &char| c.is_alphanumeric() || !c.is_ascii();
    let different: std::collections::HashSet<char> = lower.chars().filter(counts).collect();
    rest.chars().filter(counts).count() >= 6 && different.len() >= 6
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
    let db = crate::instance::operator(config.database_socket.as_deref())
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

#[cfg(test)]
mod tests {
    use super::{valid_email, valid_password};

    #[test]
    fn an_email_address_is_whole_and_nothing_else() {
        for good in [
            "erin@example.com",
            "Erin.Petersen+north@mail.example.co.uk",
            "o'brien@xn--mller-kva.example",
        ] {
            assert!(valid_email(good), "{good}");
        }
        for bad in [
            "",
            "erin",
            "erin@",
            "@example.com",
            "erin@example",
            "erin@[127.0.0.1]",
            "erin petersen@example.com",
            " erin@example.com",
            "Erin <erin@example.com>",
            "erin@example.com\n",
            "müller@example.com",
            &format!("{}@example.com", "x".repeat(250)),
        ] {
            assert!(!valid_email(bad), "{bad}");
        }
    }

    #[test]
    fn a_password_is_long_and_not_obvious() {
        for good in [
            "correct horse battery",
            "a long synthetic password",
            "Příliš žluťoučký kůň",
            "840275196304718",
            "パスワードはとても長くて安全です",
        ] {
            assert!(valid_password(good, "erin"), "{good}");
        }
        for bad in [
            "too short",
            "               ",
            "aaaaaaaaaaaaaaaaaaaa",
            "password12345678",
            "Password1234!!!!!!!",
            "qwertyuiopasdfghjkl",
            "abcababcababcababc",
            "erin.petersen erin.petersen",
            "snowblocks snowblocks",
            "................................",
            &"long and different ".repeat(20),
        ] {
            assert!(!valid_password(bad, "erin.petersen"), "{bad}");
        }
    }
}
