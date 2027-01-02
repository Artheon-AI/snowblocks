//! Which version runs, whether there is a newer one, and how an administrator gets it.
//!
//! The server looks once a day where the releases are. It says nothing about itself there, and
//! believes nothing that we did not sign. It cannot replace itself: an administrator's request is a
//! file in a folder, which the service that updates looks into. That is all the server can say to it.
//! How the update goes is in a file of that service, see `updater.rs`.
mod updater;

use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::response::IntoResponse;
use axum::{Extension, Json};
use http::{HeaderMap, StatusCode, header};
use serde::{Deserialize, Serialize};
use snowblocks_release::{ADDRESS, Refusal, Release, Releases, Version};
use tokio::sync::Mutex;
use tokio::time::{sleep, timeout};
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;
use uuid::Uuid;

use self::updater::{LastUpdate, UpdatedBy, Updater};
use crate::accounts::{AccountTurn, person};
use crate::config::ServerConfig;
use crate::platform::{AccountContext, Database, Failure, Write, request, session_token};

pub(crate) fn routes() -> OpenApiRouter<Database> {
    OpenApiRouter::new()
        .routes(routes!(get_version))
        .routes(routes!(check_version))
        .routes(routes!(set_daily_check))
        .routes(routes!(start_update))
        .routes(routes!(dismiss_version_notice))
}

/// How often the server asks itself whether a day has passed. A machine that slept has another
/// idea of time than a timer.
const ROUND: Duration = Duration::from_mins(10);
/// How long the place with the releases has to answer. Someone may be waiting for it.
const PATIENCE: Duration = Duration::from_secs(10);

/// What this server has to do with versions, whoever asks.
#[derive(Clone)]
pub(crate) struct Versions(Arc<Inner>);

struct Inner {
    files: crate::uploads::Store,
    running: Version,
    updater: Updater,
    releases: String,
    /// Held while the server looks, so that it never asks twice at once.
    looking: Mutex<()>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct VersionState {
    /// The version that runs, such as `0.1.0`.
    running: String,
    /// What an administrator should tell the operator if uploads are unavailable.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(required = false)]
    files: Option<FileWarning>,
    updated_by: UpdatedBy,
    /// Whether the server looks for a newer version once a day.
    daily: bool,
    /// Missing if the server knows of none that is newer than the one that runs.
    newest: Option<NewerVersion>,
    /// Whether someone asked for an update that is not over.
    updating: bool,
    /// How the last update ended. Missing if there was none.
    last: Option<LastUpdate>,
    /// What to tell this administrator, once: `available` and the version, or `failed` and when that
    /// update began. Missing once they dismissed it.
    notice: Option<String>,
}

#[derive(Serialize, ToSchema)]
struct FileWarning {
    reason: crate::FileProblem,
    advice: String,
}

/// A version that somebody could update to. All of it is from a list that we signed.
#[derive(Serialize, ToSchema)]
pub(crate) struct NewerVersion {
    version: String,
    /// What is new, a sentence of plain text for each thing.
    notes: Vec<String>,
    /// Where we say more about it.
    page: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AboutVersion {
    actor: AccountContext,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetDailyCheck {
    actor: AccountContext,
    daily: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DismissVersionNotice {
    actor: AccountContext,
    /// The one that they saw. Another one stays.
    notice: String,
}

impl Versions {
    pub(crate) fn new(config: &ServerConfig) -> Self {
        #[expect(clippy::expect_used, reason = "Cargo does not build another one")]
        let running = env!("CARGO_PKG_VERSION").parse().expect("a version");
        Self::of(running, config)
    }

    /// As if this version ran, so that a test can have a list with a newer one.
    pub(crate) fn of(running: Version, config: &ServerConfig) -> Self {
        Self(Arc::new(Inner {
            running,
            updater: Updater::new(config),
            files: crate::uploads::Store::new(config.files.clone()),
            releases: config.releases.clone().unwrap_or_else(|| ADDRESS.into()),
            looking: Mutex::default(),
        }))
    }

    /// The newest version, if whoever answers can prove that it is ours.
    async fn newest(&self) -> Result<Option<Release>, Failure> {
        let Ok(_alone) = self.0.looking.try_lock() else {
            return Err(Failure::Busy);
        };
        let asked = async {
            Releases::at(&self.0.releases)?
                .newest(&self.0.running)
                .await
        };
        match timeout(PATIENCE, asked).await {
            Ok(Ok(newest)) => Ok(Some(newest)),
            Ok(Err(Refusal::Older { .. })) => Ok(None),
            Err(_) | Ok(Err(Refusal::NoAnswer(_))) => Err(Failure::NoReleases),
            Ok(Err(refusal)) => {
                tracing::warn!("The list of versions was refused: {refusal}");
                Err(Failure::ReleaseRefused)
            }
        }
    }
}

/// Look once a day, until the server stops.
pub(crate) async fn look_daily(db: Database, versions: Versions) {
    if !versions.0.updater.has_releases() {
        return;
    }
    let looking = async {
        loop {
            // Without a database or the internet the next round or the next day comes to it.
            let _ = look_if_due(&db, &versions).await;
            sleep(ROUND).await;
        }
    };
    tokio::select! {
        () = looking => {}
        () = db.live.stopped() => {}
    }
}

/// Look, if the last look was a day ago and somebody could have turned this off. One that finds
/// nothing out counts too, and nobody hears of it.
pub(crate) async fn look_if_due(db: &Database, versions: &Versions) -> Result<(), Failure> {
    if !versions.0.updater.has_releases() {
        return Ok(());
    }
    let mut write = Write::begin(db).await?;
    let due = sqlx::query!(
        "UPDATE installation SET looked_at = clock_timestamp()
        WHERE claimed AND looks_daily AND looked_at < clock_timestamp() - interval '1 day'",
    )
    .execute(write.db())
    .await?;
    if due.rows_affected() == 0 {
        return Ok(());
    }
    write.commit().await?;
    if let Ok(Some(newest)) = versions.newest().await {
        save(db, &newest).await?;
    }
    Ok(())
}

async fn save(db: &Database, newest: &Release) -> Result<(), Failure> {
    let mut write = Write::begin(db).await?;
    sqlx::query!(
        "UPDATE installation SET looked_at = clock_timestamp(), newest_version = $1,
            newest_notes = $2",
        newest.version.to_string(),
        &newest.notes,
    )
    .execute(write.db())
    .await?;
    write.commit().await
}

/// Which account asks, if it administers the instance. Nobody else hears that there is a version.
async fn administrator(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<Uuid, Failure> {
    let person = person(db, actor, token).await?;
    person
        .instance_admin
        .then_some(person.id)
        .ok_or(Failure::Forbidden)
}

/// The same for a change, during which they stay an administrator.
async fn turn(db: &Database, actor: &AccountContext, token: &str) -> Result<AccountTurn, Failure> {
    let (turn, person) = AccountTurn::take(db, actor, token).await?;
    person
        .instance_admin
        .then_some(turn)
        .ok_or(Failure::Forbidden)
}

async fn read(db: &Database, versions: &Versions, account: Uuid) -> Result<VersionState, Failure> {
    let known = sqlx::query!(
        r#"SELECT looks_daily, newest_version, newest_notes,
            (SELECT about FROM dismissed_notices WHERE account_id = $1 AND kind = 'available')
                AS available,
            (SELECT about FROM dismissed_notices WHERE account_id = $1 AND kind = 'failed')
                AS failed
        FROM installation"#,
        account,
    )
    .fetch_one(db.pool()?)
    .await?;
    let Inner {
        running, updater, ..
    } = &*versions.0;
    let (updating, last) = updater.state();
    let newest = known
        .newest_version
        .zip(known.newest_notes)
        .and_then(|(version, notes)| Some((version.parse::<Version>().ok()?, notes)))
        .filter(|(version, _)| updater.has_releases() && version > running);
    let failed = last.as_ref().filter(|last| last.problem.is_some());
    let notice = if updating {
        None
    } else if let Some(began) = failed.map(|last| last.began.to_string())
        && known.failed.as_ref() != Some(&began)
    {
        Some(format!("{FAILED} {began}"))
    } else {
        // Whoever heard that the update to a version failed knows of that version.
        let tried = failed.and_then(|last| last.to.clone());
        newest
            .as_ref()
            .map(|(version, _)| version.to_string())
            .filter(|version| {
                known.looks_daily
                    && known.available.as_ref() != Some(version)
                    && tried.as_ref() != Some(version)
            })
            .map(|version| format!("{AVAILABLE} {version}"))
    };
    let files = versions
        .0
        .files
        .problem(db.id().ok_or(Failure::Unavailable)?)
        .await
        .map(|reason| FileWarning {
            reason,
            advice: reason.instructions(updater.kind() == UpdatedBy::Compose),
        });
    Ok(VersionState {
        files,
        running: running.to_string(),
        updated_by: updater.kind(),
        daily: known.looks_daily,
        newest: newest.map(|(version, notes)| NewerVersion {
            page: format!("{ADDRESS}/tag/v{version}"),
            version: version.to_string(),
            notes,
        }),
        updating,
        last,
        notice,
    })
}

/// The kinds of notices, as in `021_versions.sql`.
const AVAILABLE: &str = "available";
const FAILED: &str = "failed";

/// Shows an instance administrator which version runs, a newer one, and how the last update went.
#[utoipa::path(
    post,
    path = "/api/version",
    operation_id = "getVersion",
    tag = "version",
    request_body = AboutVersion,
    responses(
        (status = 200, body = VersionState),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn get_version(
    State(database): State<Database>,
    Extension(versions): Extension<Versions>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, AboutVersion { actor }) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let account = administrator(&database, &actor, token).await?;
        Ok::<_, Failure>(Json(read(&database, &versions, account).await?))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Looks for a newer version now, for an instance administrator, also when the daily look is off.
#[utoipa::path(
    post,
    path = "/api/version/check",
    operation_id = "checkVersion",
    tag = "version",
    request_body = AboutVersion,
    responses(
        (status = 200, body = VersionState),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "Nothing answered where the releases are, or it was not signed by us, or this server has no releases.", body = Failure),
        (status = 429, description = "The server is looking already.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn check_version(
    State(database): State<Database>,
    Extension(versions): Extension<Versions>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, AboutVersion { actor }) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let account = administrator(&database, &actor, token).await?;
        if !versions.0.updater.has_releases() {
            return Err(Failure::NoUpdater);
        }
        if let Some(newest) = versions.newest().await? {
            save(&database, &newest).await?;
        }
        Ok(Json(read(&database, &versions, account).await?))
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Turns the daily look for a newer version on or off, for an instance administrator.
#[utoipa::path(
    post,
    path = "/api/version/daily",
    operation_id = "setDailyCheck",
    tag = "version",
    request_body = SetDailyCheck,
    responses(
        (status = 204, description = "The server looks once a day, or not."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn set_daily_check(
    State(database): State<Database>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, SetDailyCheck { actor, daily }) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let mut turn = turn(&database, &actor, token).await?;
        sqlx::query!("UPDATE installation SET looks_daily = $1", daily)
            .execute(turn.db())
            .await?;
        turn.commit().await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Asks the service on the machine to update to the newest version, for an instance administrator.
#[utoipa::path(
    post,
    path = "/api/version/update",
    operation_id = "startUpdate",
    tag = "version",
    request_body = AboutVersion,
    responses(
        (status = 204, description = "The service was asked. `getVersion` says how it goes. Nobody can use the instance for about a minute, and `getReadiness` says `updating` meanwhile."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 409, description = "No service updates this instance. With Docker Compose its owner does.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn start_update(
    State(database): State<Database>,
    Extension(versions): Extension<Versions>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, AboutVersion { actor }) = request(database.id(), &headers, &body)?;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let turn = turn(&database, &actor, token).await?;
        versions.0.updater.ask()?;
        turn.commit().await?;
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}

/// Dismisses a notice about a version for an instance administrator, on all their devices.
#[utoipa::path(
    post,
    path = "/api/version/dismiss",
    operation_id = "dismissVersionNotice",
    tag = "version",
    request_body = DismissVersionNotice,
    responses(
        (status = 204, description = "It does not come back. If there is another one by now, that stays."),
        (status = 400, body = Failure),
        (status = 401, body = Failure),
        (status = 403, description = "Only for an instance administrator.", body = Failure),
        (status = 503, body = Failure)
    )
)]
async fn dismiss_version_notice(
    State(database): State<Database>,
    Extension(versions): Extension<Versions>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let result = async {
        let (instance, input) = request(database.id(), &headers, &body)?;
        let DismissVersionNotice { actor, notice } = input;
        let token = session_token(instance, &headers).ok_or(Failure::Unauthorized)?;
        let account = administrator(&database, &actor, token).await?;
        let shown = read(&database, &versions, account).await?.notice;
        // Only what they were shown is written down, so nobody fills the table with anything else.
        if shown.as_ref() == Some(&notice)
            && let Some((kind, about)) = notice.split_once(' ')
        {
            let mut turn = turn(&database, &actor, token).await?;
            sqlx::query!(
                "INSERT INTO dismissed_notices (account_id, kind, about) VALUES ($1, $2, $3)
                ON CONFLICT (account_id, kind) DO UPDATE SET about = excluded.about",
                turn.account,
                kind,
                about,
            )
            .execute(turn.db())
            .await?;
            turn.commit().await?;
        }
        Ok::<_, Failure>(StatusCode::NO_CONTENT)
    }
    .await;
    ([(header::CACHE_CONTROL, "no-store")], result)
}
