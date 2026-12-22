//! Change a password, reset a forgotten one and say which address is someone's own.
//! `docs/adr/0004-accounts-and-sign-in.md` says why, and `migrations/022_passwords.sql` does
//! what has to happen together.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    accounts::{HASH_SLOTS, digest, hash_password, valid_password, valid_username},
    instance::{Database, Instance},
    invitations::{EmailSetup, EmailState, is_secret},
    limits::{self, PASSWORDS_OF_A_PERSON},
    mail::{EmailProblem, valid_address},
    sessions::{AccountContext, Failure, check_password},
};

/// How long after one link another one can be asked for by email, in seconds.
const PAUSE: f64 = 300.0;
/// The most links by email for one account in a day.
const MOST_LINKS: i64 = 10;
/// Wrong tries before a code is worth nothing.
const MOST_TRIES: i32 = 5;
/// The most requests for a link by email that wait for their turn.
static ASKING: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(32);

/// Someone who is signed in, and the password their session was checked against.
struct Person {
    username: String,
    password_hash: String,
    instance_admin: bool,
}

async fn person(
    instance: &Instance,
    actor: &AccountContext,
    token: &str,
) -> Result<Person, Failure> {
    let row = instance
        .db()
        .query_opt(
            "SELECT a.username, a.password_hash, a.instance_admin
             FROM active_session($1,$2,$3) actor JOIN accounts a ON a.id = actor.account_id",
            &[&digest(token), &actor.instance_id, &actor.account_id],
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Unauthorized)?;
    Ok(Person {
        username: row.get(0),
        password_hash: row.get(1),
        instance_admin: row.get(2),
    })
}

type Slot = tokio::sync::SemaphorePermit<'static>;

/// Taken before an attempt is counted, so that only passwords that are checked count.
fn slot() -> Result<Slot, Failure> {
    HASH_SLOTS.try_acquire().map_err(|_| Failure::RateLimited)
}

async fn matches(slot: Slot, hash: &str, password: &str) -> Result<bool, Failure> {
    check_password(slot, Some(hash.to_owned()), password.to_owned()).await
}

async fn hashed(password: String) -> Result<String, Failure> {
    hash_password(password)
        .await
        .map_err(|_| Failure::Unavailable)
}

/// Whoever sits at an open session has to know the password as well.
async fn confirm(
    instance: &Instance,
    actor: &AccountContext,
    person: &Person,
    password: &str,
) -> Result<(), Failure> {
    let slot = slot()?;
    let attempt = limits::reserve(instance, PASSWORDS_OF_A_PERSON, &actor.account_id).await?;
    if !matches(slot, &person.password_hash, password).await? {
        return Err(Failure::WrongPassword);
    }
    attempt.forget(instance).await
}

fn outcome(state: &str) -> Result<(), Failure> {
    Err(match state {
        "ok" => return Ok(()),
        "unauthorized" => Failure::Unauthorized,
        "forbidden" => Failure::Forbidden,
        "changed" => Failure::AccessChanged,
        "reused" => Failure::OperationReused,
        "cannot_send" => Failure::EmailOff,
        "email_limit" => Failure::EmailLimit,
        "wrong" => Failure::InvalidCode,
        _ => Failure::Unavailable,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangePassword {
    actor: AccountContext,
    current: String,
    password: String,
}

/// Every other session of the account ends. A request that is repeated after its answer got
/// lost finds the new password in place and says so.
pub(crate) async fn change(
    instance: &Instance,
    input: ChangePassword,
    token: &str,
) -> Result<(), Failure> {
    let actor = &input.actor;
    // The second time is for the same request, sent again while the first was at work.
    for _ in 0..2 {
        let person = person(instance, actor, token).await?;
        if !valid_password(&input.password, &person.username) {
            return Err(Failure::InvalidPassword);
        }
        let first = slot()?;
        let attempt = limits::reserve(instance, PASSWORDS_OF_A_PERSON, &actor.account_id).await?;
        if !matches(first, &person.password_hash, &input.current).await? {
            if matches(slot()?, &person.password_hash, &input.password).await? {
                return attempt.forget(instance).await;
            }
            return Err(Failure::WrongPassword);
        }
        attempt.forget(instance).await?;
        let hash = hashed(input.password.clone()).await?;
        let row = instance
            .db()
            .query_one(
                "SELECT change_password($1,$2,$3,$4,$5,$6)",
                &[
                    &digest(token),
                    &actor.instance_id,
                    &actor.account_id,
                    &person.password_hash,
                    &hash,
                    &instance.outbox.can_send(),
                ],
            )
            .await
            .map_err(|_| Failure::Unavailable)?;
        match row.get(0) {
            "changed" => {}
            state => return outcome(state),
        }
    }
    Err(Failure::AccessChanged)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ForgotPassword {
    instance_id: String,
    username: String,
}

/// Ask for a link by email. The answer is given before anyone looks for the account, so
/// neither what it says nor how long it takes depends on whether there is one, or on whether
/// it has an address.
pub(crate) fn forgot(
    database: &Database,
    instance: Instance,
    input: ForgotPassword,
) -> Result<(), Failure> {
    if input.instance_id != instance.id || !valid_username(&input.username) {
        return Err(Failure::InvalidRequest);
    }
    if !instance.outbox.can_send() {
        return Err(Failure::EmailOff);
    }
    drop(instance);
    let turn = ASKING.try_acquire().map_err(|_| Failure::RateLimited)?;
    let database = database.clone();
    tokio::spawn(async move {
        let _turn = turn;
        let saved = async {
            database
                .acquire()
                .await?
                .db()
                .execute(
                    "SELECT request_reset($1, make_interval(secs => $2), $3)",
                    &[&input.username, &PAUSE, &MOST_LINKS],
                )
                .await
                .ok()
        };
        if saved.await.is_none() {
            tracing::error!("Could not save a request for a link to reset a password.");
        }
    });
    Ok(())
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
    preview: ResetPreview,
    form: Option<Vec<u8>>,
}

async fn find(instance: &Instance, intended: &str, secret: &str) -> Result<Found, Failure> {
    if intended != instance.id || !is_secret(secret) {
        return Err(limits::guessed(instance, Failure::ResetUnknown).await);
    }
    let row = instance
        .db()
        .query_opt(
            "SELECT reset_state(r), a.username,
                    to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),
                    r.form_hash
             FROM password_resets r JOIN accounts a ON a.id = r.account_id
             WHERE r.id = reset_behind($1)",
            &[&digest(secret)],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row {
        Some(row) => Ok(Found {
            state: row.get(0),
            preview: ResetPreview {
                username: row.get(1),
                expires_at: row.get(2),
            },
            form: row.get(3),
        }),
        None => Err(limits::guessed(instance, Failure::ResetUnknown).await),
    }
}

/// Say whose password a link sets. That changes nothing, however often anyone asks, because
/// mail programs and scanners open links too.
pub(crate) async fn preview(
    instance: &Instance,
    input: OpenReset,
) -> Result<ResetPreview, Failure> {
    let found = find(instance, &input.instance_id, &input.secret).await?;
    if found.state == "open" {
        Ok(found.preview)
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
pub(crate) async fn reset(
    database: &Database,
    instance: Instance,
    input: ResetPassword,
) -> Result<(), Failure> {
    // Avoid password work until there is a link that works, as in `accounts::claim`.
    let found = find(&instance, &input.instance_id, &input.secret).await?;
    if !is_secret(&input.form) {
        return Err(Failure::InvalidRequest);
    }
    let form = digest(&input.form);
    match &*found.state {
        "open" => {}
        "used" if found.form.as_ref() == Some(&form) => return Ok(()),
        state => return Err(refusal(state)),
    }
    if !valid_password(&input.password, &found.preview.username) {
        return Err(Failure::InvalidPassword);
    }
    // Someone else can use the connection while this one works on the password.
    drop(instance);
    let hash = hashed(input.password).await?;
    let instance = database.acquire().await.ok_or(Failure::Unavailable)?;
    let row = instance
        .db()
        .query_one(
            "SELECT reset_password($1,$2,$3,$4)",
            &[
                &digest(&input.secret),
                &form,
                &hash,
                &instance.outbox.can_send(),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "ok" => Ok(()),
        state => Err(refusal(state)),
    }
}

/// What happened to the ways into an account.
#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Happened {
    PasswordChanged,
    /// With a link. `by` is the administrator who made it, if one did.
    PasswordReset,
    /// By whoever runs the host.
    PasswordRecovered,
    /// Someone asked for a link by email.
    LinkSent,
    LinkMade,
    LinkCancelled,
    EmailConfirmed,
    EmailRemoved,
}

impl Happened {
    fn read(what: &str) -> Result<Self, Failure> {
        Ok(match what {
            "password_changed" => Self::PasswordChanged,
            "password_reset" => Self::PasswordReset,
            "password_recovered" => Self::PasswordRecovered,
            "link_sent" => Self::LinkSent,
            "link_made" => Self::LinkMade,
            "link_cancelled" => Self::LinkCancelled,
            "email_confirmed" => Self::EmailConfirmed,
            "email_removed" => Self::EmailRemoved,
            _ => return Err(Failure::Unavailable),
        })
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AccountEvent {
    what: Happened,
    /// The username of the instance administrator who did it, if it was one.
    by: Option<String>,
    at: String,
}

/// An address that waits for the code that was sent there.
#[derive(Serialize, ToSchema)]
pub(crate) struct WaitingAddress {
    address: String,
    /// Tells one code from the next.
    code_id: String,
    state: EmailState,
    problem: Option<EmailProblem>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AccountDetails {
    email: Option<String>,
    /// Whether its owner proved that it is theirs. Links go nowhere else.
    email_confirmed: bool,
    waiting: Option<WaitingAddress>,
    /// Whether this instance sends email.
    sending: EmailSetup,
    /// The last ones, newest first.
    events: Vec<AccountEvent>,
}

/// What the person who is signed in can see about their own account.
pub(crate) async fn details(
    instance: &Instance,
    actor: &AccountContext,
    token: &str,
) -> Result<AccountDetails, Failure> {
    let rows = instance
        .db()
        .query(
            "SELECT a.email, a.email_confirmed_at IS NOT NULL, c.address, c.id::text,
                    delivery_state(e), e.problem, v.what, maker.username,
                    to_char(v.at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')
             FROM active_session($1,$2,$3) actor JOIN accounts a ON a.id = actor.account_id
             LEFT JOIN address_codes c ON c.account_id = a.id
                AND c.expires_at > clock_timestamp()
             LEFT JOIN invitation_emails e ON e.code_id = c.id
             LEFT JOIN LATERAL (SELECT * FROM account_events o WHERE o.account_id = a.id
                ORDER BY o.id DESC LIMIT 10) v ON true
             LEFT JOIN accounts maker ON maker.id = v.by
             ORDER BY v.id DESC",
            &[&digest(token), &actor.instance_id, &actor.account_id],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    Ok(AccountDetails {
        email: first.get(0),
        email_confirmed: first.get(1),
        waiting: match (
            first.get::<_, Option<String>>(2),
            first.get::<_, Option<&str>>(4),
        ) {
            (Some(address), Some(state)) => Some(WaitingAddress {
                address,
                code_id: first.get(3),
                state: EmailState::read(state)?,
                problem: first.get::<_, Option<&str>>(5).and_then(EmailProblem::read),
            }),
            _ => None,
        },
        sending: EmailSetup::of(instance),
        events: rows
            .iter()
            .filter_map(|row| {
                let what = row.get::<_, Option<&str>>(6)?;
                Some(Happened::read(what).map(|what| AccountEvent {
                    what,
                    by: row.get(7),
                    at: row.get(8),
                }))
            })
            .collect::<Result<_, _>>()?,
    })
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetEmail {
    actor: AccountContext,
    /// The current password.
    password: String,
    /// Where to send a code. Without one the account has no address any more.
    email: Option<String>,
}

/// Send a code to an address, or remove the one there is. Until the code is typed, the
/// address counts for nothing and an earlier one stays.
pub(crate) async fn set_email(
    instance: &Instance,
    input: SetEmail,
    token: &str,
) -> Result<(), Failure> {
    let actor = &input.actor;
    let person = person(instance, actor, token).await?;
    if input.email.as_deref().is_some_and(|e| !valid_address(e)) {
        return Err(Failure::InvalidEmail);
    }
    confirm(instance, actor, &person, &input.password).await?;
    let row = instance
        .db()
        .query_one(
            "SELECT set_address($1,$2,$3,$4,$5,$6)",
            &[
                &digest(token),
                &actor.instance_id,
                &actor.account_id,
                &person.password_hash,
                &input.email,
                &instance.outbox.can_send(),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    outcome(row.get(0))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfirmEmail {
    actor: AccountContext,
    /// The eight digits.
    code: String,
}

pub(crate) async fn confirm_email(
    instance: &Instance,
    input: ConfirmEmail,
    token: &str,
) -> Result<(), Failure> {
    let actor = &input.actor;
    if input.code.len() != 8 || !input.code.bytes().all(|b| b.is_ascii_digit()) {
        // A field must not mask a session that ended.
        person(instance, actor, token).await?;
        return Err(Failure::InvalidCode);
    }
    let row = instance
        .db()
        .query_one(
            "SELECT confirm_address($1,$2,$3,$4,$5,$6)",
            &[
                &digest(token),
                &actor.instance_id,
                &actor.account_id,
                &input.code,
                &MOST_TRIES,
                &instance.outbox.can_send(),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "expired" => Err(Failure::CodeExpired),
        state => outcome(state),
    }
}

/// An account as an instance administrator sees it. They learn whether a link can go to an
/// address, and not the address.
#[derive(Serialize, ToSchema)]
pub(crate) struct Account {
    #[serde(rename = "account_id")]
    id: String,
    username: String,
    instance_admin: bool,
    email_confirmed: bool,
    /// Until when a link works that an administrator made for them.
    link_until: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Accounts {
    /// Where people open a link. The client adds the instance and the secret after `#`.
    pub(crate) reset_address: String,
    accounts: Vec<Account>,
}

pub(crate) async fn list(
    instance: &Instance,
    actor: &AccountContext,
    token: &str,
    reset_address: String,
) -> Result<Accounts, Failure> {
    if !person(instance, actor, token).await?.instance_admin {
        return Err(Failure::Forbidden);
    }
    let rows = instance
        .db()
        .query(
            "SELECT a.id::text, a.username, a.instance_admin, a.email_confirmed_at IS NOT NULL,
                    to_char(r.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')
             FROM active_session($1,$2,$3) actor
             JOIN accounts own ON own.id = actor.account_id AND own.instance_admin
             CROSS JOIN accounts a
             LEFT JOIN password_resets r ON r.account_id = a.id AND r.made_by IS NOT NULL
                AND reset_state(r) = 'open'
             ORDER BY lower(a.username)",
            &[&digest(token), &actor.instance_id, &actor.account_id],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    // Whoever asks has an account too, so without any the session ended in between.
    if rows.is_empty() {
        return Err(Failure::Unauthorized);
    }
    Ok(Accounts {
        reset_address,
        accounts: rows
            .iter()
            .map(|row| Account {
                id: row.get(0),
                username: row.get(1),
                instance_admin: row.get(2),
                email_confirmed: row.get(3),
                link_until: row.get(4),
            })
            .collect(),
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

async fn manage(
    instance: &Instance,
    actor: &AccountContext,
    token: &str,
    target: &str,
    secret: Option<&str>,
) -> Result<(), Failure> {
    let row = instance
        .db()
        .query_one(
            "SELECT outcome FROM manage_reset($1,$2,$3,$4,$5,$6)",
            &[
                &digest(token),
                &actor.instance_id,
                &actor.account_id,
                &target,
                &secret.map(digest),
                &instance.outbox.can_send(),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    outcome(row.get(0))
}

pub(crate) async fn make_link(
    instance: &Instance,
    input: MakeReset,
    token: &str,
) -> Result<(), Failure> {
    let person = person(instance, &input.actor, token).await?;
    if !person.instance_admin {
        return Err(Failure::Forbidden);
    }
    if !is_secret(&input.secret) {
        return Err(Failure::InvalidRequest);
    }
    confirm(instance, &input.actor, &person, &input.password).await?;
    let (actor, target) = (&input.actor, &input.account_id);
    manage(instance, actor, token, target, Some(&input.secret)).await
}

pub(crate) async fn cancel_link(
    instance: &Instance,
    input: CancelReset,
    token: &str,
) -> Result<(), Failure> {
    manage(instance, &input.actor, token, &input.account_id, None).await
}
