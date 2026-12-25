//! Change a password or an address and reset a forgotten password.
//! `docs/adr/0004-accounts-and-sign-in.md` says why. Each change holds the account and looks
//! again at what it relies on, see `turn.rs`. Passwords are checked and hashed before that.
use serde::{Deserialize, Serialize};
use sqlx::PgExecutor;
use utoipa::ToSchema;
use uuid::Uuid;

use super::credentials::{valid_email, valid_password};
use super::hashing::KNOWN;
use super::limits::{self, ADDRESSES_OF_A_PERSON, PASSWORDS_OF_A_PERSON, PASSWORDS_WITH_A_LINK};
use super::names::Named;
use super::turn::{AccountTurn, Person, person};
use crate::platform::{AccountContext, Database, Failure, digest, id, is_secret};

/// Whoever sits at an open session has to know the password as well.
async fn confirm(db: &Database, person: &Person, password: String) -> Result<(), Failure> {
    let place = KNOWN.enter()?;
    let attempt = limits::reserve(db, PASSWORDS_OF_A_PERSON, &person.id.to_string()).await?;
    let hash = Some(person.password_hash.clone());
    let checked = place.matches(hash, password).await;
    drop(place);
    attempt.settle(db, checked, Failure::WrongPassword).await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangePassword {
    actor: AccountContext,
    current: String,
    password: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this one form and
    /// repeated when it is sent again. Only with them is a request known as the one before.
    form: String,
}

/// Every other session of the account ends. A request that is repeated after its answer got
/// lost hears that it happened, for as long as its password is the one in place.
pub(crate) async fn change(
    db: &Database,
    input: ChangePassword,
    token: &str,
) -> Result<(), Failure> {
    let actor = &input.actor;
    let seen = person(db, actor, token).await?;
    if !is_secret(&input.form) {
        return Err(Failure::InvalidRequest);
    }
    let form = digest(&input.form);
    if changed_with(db.pool()?, seen.id, &form).await? {
        return Ok(());
    }
    if !valid_password(&input.password, &seen.username, &seen.email) {
        return Err(Failure::InvalidPassword);
    }
    confirm(db, &seen, input.current).await?;
    let place = KNOWN.enter()?;
    let hash = place.hash(input.password).await?;
    drop(place);

    let (mut turn, now) = AccountTurn::take(db, actor, token).await?;
    if changed_with(turn.db(), now.id, &form).await? {
        // The same request was sent twice, and the other one was faster.
        return Ok(());
    }
    if now.password_hash != seen.password_hash {
        // What they entered is not the current one any more.
        return Err(Failure::WrongPassword);
    }
    turn.set_password(&hash, Happened::PasswordChanged, None, Some(&form))
        .await?;
    turn.commit().await
}

/// Whether the password in place is the one that this form set.
async fn changed_with(
    db: impl PgExecutor<'_>,
    account: Uuid,
    form: &[u8],
) -> Result<bool, Failure> {
    let same = sqlx::query_scalar!(r#"SELECT changed_with($1, $2) AS "same!""#, account, form)
        .fetch_one(db)
        .await?;
    Ok(same)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeEmail {
    actor: AccountContext,
    /// The current password.
    password: String,
    /// The address that this replaces, as the person saw it.
    from: String,
    email: String,
}

/// The new address signs in from now on, and the one before does not. Repeating it changes
/// nothing more.
pub(crate) async fn change_email(
    db: &Database,
    input: ChangeEmail,
    token: &str,
) -> Result<(), Failure> {
    let seen = person(db, &input.actor, token).await?;
    if !valid_email(&input.email) {
        return Err(Failure::InvalidEmail);
    }
    confirm(db, &seen, input.password.clone()).await?;
    let attempt = limits::reserve(db, ADDRESSES_OF_A_PERSON, &seen.id.to_string()).await?;
    let changed = set_email(db, &input, token, &seen).await;
    // Only asking for a taken address counts. An unknown outcome may have been one.
    if !matches!(changed, Err(Failure::EmailTaken | Failure::Unavailable)) {
        attempt.forget(db).await?;
    }
    changed
}

/// No session ends, because the password stays.
async fn set_email(
    db: &Database,
    input: &ChangeEmail,
    token: &str,
    seen: &Person,
) -> Result<(), Failure> {
    let email = &input.email;
    let (mut turn, now) = AccountTurn::take(db, &input.actor, token).await?;
    if now.password_hash != seen.password_hash {
        // What they entered is not the current one any more.
        return Err(Failure::WrongPassword);
    }
    if now.email == *email {
        // They have that address. It is a retry after a lost reply.
        return Ok(());
    }
    if now.email != input.from {
        // A late retry would take back what they chose after it.
        return Err(Failure::AccessChanged);
    }
    let changed = sqlx::query!(
        "UPDATE accounts SET email = $2 WHERE id = $1",
        now.id,
        email
    )
    .execute(turn.db())
    .await;
    // An update cannot ask for this conflict, so here an error of the database is a refusal.
    // Nothing more can happen in this turn then.
    if let Err(sqlx::Error::Database(error)) = &changed
        && error.constraint() == Some("account_email")
    {
        return Err(Failure::EmailTaken);
    }
    changed?;
    turn.note(now.id, Happened::EmailChanged, None, None)
        .await?;
    turn.commit().await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct OpenReset {
    instance_id: String,
    secret: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ResetPreview {
    username: String,
    name: String,
    expires_at: String,
}

fn refusal(state: &str) -> Failure {
    match state {
        "unknown" => Failure::ResetUnknown,
        "used" => Failure::ResetUsed,
        "replaced" | "cancelled" => Failure::ResetReplaced,
        "expired" => Failure::ResetExpired,
        _ => Failure::Unavailable,
    }
}

/// A link as it is now. With the digest of the form that used it, if it was used.
struct Found {
    state: String,
    username: String,
    name: String,
    email: String,
    expires_at: String,
    form: Option<Vec<u8>>,
}

async fn find(db: &Database, intended: &str, secret: &str) -> Result<Found, Failure> {
    let found = if Some(intended) == db.id() && is_secret(secret) {
        sqlx::query_as!(
            Found,
            r#"SELECT reset_state(r) AS "state!", a.username, a.name, a.email,
                to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                    AS "expires_at!",
                r.form_hash AS form
            FROM password_resets r JOIN accounts a ON a.id = r.account_id
            WHERE r.secret_hash = $1"#,
            digest(secret),
        )
        .fetch_optional(db.pool()?)
        .await?
    } else {
        None
    };
    match found {
        Some(found) => Ok(found),
        None => Err(limits::guessed(db, Failure::ResetUnknown).await),
    }
}

/// Say whose password a link sets. That changes nothing, however often anyone asks, because
/// mail programs and scanners open links too.
pub(crate) async fn preview(db: &Database, input: &OpenReset) -> Result<ResetPreview, Failure> {
    let found = find(db, &input.instance_id, &input.secret).await?;
    if found.state == "open" {
        Ok(ResetPreview {
            username: found.username,
            name: found.name,
            expires_at: found.expires_at,
        })
    } else {
        Err(refusal(&found.state))
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ResetPassword {
    instance_id: String,
    secret: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this one form and
    /// repeated when it is sent again. Only with them does a used link say that it worked.
    form: String,
    password: String,
}

/// Set a new password with a link. Every session of the account ends, and none begins.
pub(crate) async fn reset(db: &Database, input: ResetPassword) -> Result<(), Failure> {
    // Avoid password work until there is a link that works, as in `setup::claim`.
    let found = find(db, &input.instance_id, &input.secret).await?;
    if !is_secret(&input.form) {
        return Err(Failure::InvalidRequest);
    }
    let form = digest(&input.form);
    if used_by(&found.state, found.form.as_deref(), &form)? {
        return Ok(());
    }
    if !valid_password(&input.password, &found.username, &found.email) {
        return Err(Failure::InvalidPassword);
    }
    let place = KNOWN.enter()?;
    let attempt = limits::reserve(db, PASSWORDS_WITH_A_LINK, &input.secret).await?;
    let hash = place.hash(input.password).await;
    drop(place);
    // It is no guess, so it only counts while it works.
    attempt.forget(db).await?;
    let hash = hash?;

    let mut turn = AccountTurn::for_link(db, &input.secret).await?;
    let link = sqlx::query!(
        r#"SELECT id, made_by, form_hash, reset_state(r) AS "state!"
        FROM password_resets r WHERE secret_hash = $1 FOR UPDATE"#,
        digest(&input.secret),
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::ResetUnknown)?;
    if used_by(&link.state, link.form_hash.as_deref(), &form)? {
        // The same form was sent twice, and the other one was faster.
        return Ok(());
    }
    // Before the password, which ends every link that is still open.
    sqlx::query!(
        "UPDATE password_resets SET ended = 'used', ended_at = clock_timestamp(), form_hash = $2
        WHERE id = $1",
        link.id,
        form,
    )
    .execute(turn.db())
    .await?;
    turn.set_password(&hash, Happened::PasswordReset, Some(link.made_by), None)
        .await?;
    turn.commit().await
}

/// Whether this very form used the link before. Refuses a link that does not work any more.
fn used_by(state: &str, used: Option<&[u8]>, form: &[u8]) -> Result<bool, Failure> {
    match state {
        "open" => Ok(false),
        "used" if used == Some(form) => Ok(true),
        state => Err(refusal(state)),
    }
}

/// What happened to the ways into an account.
#[derive(Clone, Copy, Debug, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum Happened {
    PasswordChanged,
    /// With a link. `by` is the administrator who made it.
    PasswordReset,
    /// By whoever runs the host.
    PasswordRecovered,
    EmailChanged,
    LinkMade,
    LinkCancelled,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AccountEvent {
    what: Happened,
    /// The instance administrator who did it, if it was one.
    by: Option<Named>,
    /// The last time on that day.
    at: String,
    /// How often it happened on that day.
    times: i64,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AccountDetails {
    username: String,
    /// What the person is called, as everyone sees it.
    name: String,
    /// Another name to sign in with. Nobody confirmed that it is theirs.
    email: String,
    /// All of the last 30 days and at least the last ten, newest first. What the same person
    /// did several times on one day is one of them, so nobody can push out anything.
    events: Vec<AccountEvent>,
}

/// What the person who is signed in can see about their own account.
pub(crate) async fn details(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<AccountDetails, Failure> {
    let rows = sqlx::query!(
        r#"SELECT a.username AS "username!", a.name AS "name!", a.email AS "email!",
            v.what AS "what?: Happened", maker.username AS "by?",
            maker.name AS "by_name?",
            to_char(v.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "at?",
            v.times AS "times?"
        FROM active_session($1,$2,$3) actor JOIN accounts a ON a.id = actor.account_id
        LEFT JOIN LATERAL (SELECT o.what, o.by, max(o.at) AS at, max(o.id) AS last,
                count(*) AS times, row_number() OVER (ORDER BY max(o.id) DESC) AS place
            FROM account_events o WHERE o.account_id = a.id
            GROUP BY o.what, o.by, (o.at AT TIME ZONE 'UTC')::date) v
            ON v.place <= 10 OR v.at > now() - interval '30 days'
        LEFT JOIN accounts maker ON maker.id = v.by
        ORDER BY v.last DESC"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_all(db.pool()?)
    .await?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    let (username, name) = (first.username.clone(), first.name.clone());
    let email = first.email.clone();
    // One row without an event is an account to which nothing happened.
    let events = rows.into_iter().filter_map(|row| {
        Some(AccountEvent {
            what: row.what?,
            by: Named::found(row.by, row.by_name),
            at: row.at?,
            times: row.times?,
        })
    });
    Ok(AccountDetails {
        username,
        name,
        email,
        events: events.collect(),
    })
}

/// An account as an instance administrator sees it.
#[derive(Serialize, ToSchema)]
pub(crate) struct Account {
    #[serde(rename = "account_id")]
    id: String,
    username: String,
    name: String,
    instance_admin: bool,
    /// Until when a link works that an administrator made for them.
    link_until: Option<String>,
    /// Tells that link from the next one, and opens nothing.
    link_id: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Accounts {
    /// Where people open a link. The client adds the instance and the secret after `#`.
    pub(crate) reset_address: String,
    accounts: Vec<Account>,
}

pub(crate) async fn list(
    db: &Database,
    actor: &AccountContext,
    token: &str,
    reset_address: String,
) -> Result<Accounts, Failure> {
    if !person(db, actor, token).await?.instance_admin {
        return Err(Failure::Forbidden);
    }
    let accounts = sqlx::query_as!(
        Account,
        r#"SELECT a.id::text AS "id!", a.username AS "username!", a.name AS "name!",
            a.instance_admin AS "instance_admin!",
            to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "link_until?",
            r.id::text AS "link_id?"
        FROM active_session($1,$2,$3) actor
        JOIN accounts own ON own.id = actor.account_id AND own.instance_admin
        CROSS JOIN accounts a
        LEFT JOIN password_resets r ON r.account_id = a.id AND reset_state(r) = 'open'
        ORDER BY lower(a.username)"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_all(db.pool()?)
    .await?;
    // Whoever asks has an account too, so without any the session ended in between.
    if accounts.is_empty() {
        return Err(Failure::Unauthorized);
    }
    Ok(Accounts {
        reset_address,
        accounts,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct MakeReset {
    actor: AccountContext,
    /// The administrator's own password.
    password: String,
    /// Whose password the link sets.
    account_id: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this link and
    /// repeated on every retry. Only a digest is kept, and no answer contains it.
    secret: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CancelReset {
    actor: AccountContext,
    account_id: String,
}

/// The link that was made.
#[derive(Serialize, ToSchema)]
pub(crate) struct MadeReset {
    link_id: String,
}

/// Hold the account of an instance administrator and then the one they do something about.
/// Administrators do that neither to each other nor to themselves, so no two of them wait for
/// each other. `checked` is the hash that their password was right for, if they entered it.
async fn hold_target(
    db: &Database,
    actor: &AccountContext,
    token: &str,
    target: &str,
    checked: Option<&str>,
) -> Result<(AccountTurn, Uuid), Failure> {
    let (mut turn, now) = AccountTurn::take(db, actor, token).await?;
    if !now.instance_admin {
        return Err(Failure::Forbidden);
    }
    if checked.is_some_and(|hash| hash != now.password_hash) {
        return Err(Failure::AccessChanged);
    }
    let target = sqlx::query_scalar!(
        "SELECT id FROM accounts WHERE id = $1 AND NOT instance_admin FOR NO KEY UPDATE",
        id(target),
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::Forbidden)?;
    Ok((turn, target))
}

pub(crate) async fn make_link(
    db: &Database,
    input: MakeReset,
    token: &str,
) -> Result<MadeReset, Failure> {
    let seen = person(db, &input.actor, token).await?;
    if !seen.instance_admin {
        return Err(Failure::Forbidden);
    }
    if !is_secret(&input.secret) {
        return Err(Failure::InvalidRequest);
    }
    confirm(db, &seen, input.password).await?;

    let checked = Some(&*seen.password_hash);
    let (mut turn, target) =
        hold_target(db, &input.actor, token, &input.account_id, checked).await?;
    let administrator = turn.account;
    let secret = digest(&input.secret);
    // A retry after a lost reply finds the link it made, whatever became of it since.
    let made = sqlx::query!(
        r#"SELECT id, account_id, made_by, reset_state(r) AS "state!"
        FROM password_resets r WHERE secret_hash = $1"#,
        secret,
    )
    .fetch_optional(turn.db())
    .await?;
    if let Some(made) = made {
        return if made.account_id != target || made.made_by != administrator {
            Err(Failure::OperationReused)
        } else if made.state == "open" {
            Ok(MadeReset {
                link_id: made.id.to_string(),
            })
        } else {
            Err(Failure::AccessChanged)
        };
    }
    turn.end_link(target, "replaced").await?;
    let link = sqlx::query_scalar!(
        "INSERT INTO password_resets (account_id, made_by, secret_hash, expires_at)
        VALUES ($1, $2, $3, clock_timestamp() + interval '1 day') RETURNING id",
        target,
        administrator,
        secret,
    )
    .fetch_one(turn.db())
    .await?;
    turn.note(target, Happened::LinkMade, Some(administrator), None)
        .await?;
    turn.commit().await?;
    Ok(MadeReset {
        link_id: link.to_string(),
    })
}

pub(crate) async fn cancel_link(
    db: &Database,
    input: &CancelReset,
    token: &str,
) -> Result<(), Failure> {
    let (mut turn, target) = hold_target(db, &input.actor, token, &input.account_id, None).await?;
    if turn.end_link(target, "cancelled").await? {
        let administrator = turn.account;
        turn.note(target, Happened::LinkCancelled, Some(administrator), None)
            .await?;
    }
    turn.commit().await
}
