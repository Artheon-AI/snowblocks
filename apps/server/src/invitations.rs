//! One-use invitations to a workspace. `migrations/018_invitations.sql` explains what one
//! is worth and how it is spent at most once.
//!
//! The secret is in the part of the link after `#`. Browsers never send that part, so it
//! reaches no proxy, log, `Referer` or service that previews links. It arrives here only
//! in the body of a request that someone's page makes on purpose, and never goes back out.
//!
//! What a link tells whoever holds it:
//! - While it works: the workspace, the role, who invited them and until when. Someone who
//!   is asked to join has to know what.
//! - Once it is spent: only why, whatever else someone sends along. Whoever knows 128 random bits was given them, so a reason
//!   helps an honest holder and tells a guesser nothing. A link that was sent to the wrong
//!   person stops naming the workspace when it is revoked.
//! - Anything else, or a link of another instance: that there is no such invitation.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    accounts::{digest, secret as draw, valid_password, valid_username},
    hashing::KNOWN,
    instance::{Database, Instance},
    limits::{self, NAMES_FOR_AN_INVITATION},
    mail::{EmailProblem, MailSetting, valid_address},
    sessions::{self, AccountContext, Failure},
    workspaces::{Role, Workspace, WorkspaceContext, valid_operation},
};

/// The most invitations of one workspace that can be open at once. More than a small
/// business needs, and few enough to look through.
const MOST_OPEN: i32 = 50;
/// The most of those that ended lately in one list.
const MOST_ENDED: i64 = 20;
/// The most emails one workspace can ask for in a day. Enough to invite a small business at
/// once, and too few to make the operator's mail server look like a source of spam. The
/// database counts them, so that a restart does not start over.
const MOST_EMAILS: i64 = 50;

#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum InvitationState {
    Pending,
    Accepted,
    Revoked,
    Expired,
    /// Whoever made it may not invite for this role now, so it does not work.
    Suspended,
}

/// An invitation as managers see it. Its link was only ever shown to whoever made it.
#[derive(Serialize, ToSchema)]
pub(crate) struct Invitation {
    #[serde(rename = "invitation_id")]
    id: String,
    role: Role,
    invited_by: String,
    created_at: String,
    expires_at: String,
    state: InvitationState,
    accepted_by: Option<String>,
    /// Whether the person asking may revoke or replace it now.
    manageable: bool,
    /// The last email with it, if it was sent by email.
    email: Option<InvitationEmail>,
}

#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EmailState {
    /// Waiting for its turn, or for another attempt.
    Queued,
    Sending,
    /// The mail server took it. That does not mean that it arrived.
    Accepted,
    /// It was not sent, and will not be by itself.
    Failed,
    /// The connection broke while it was handed over. It is not sent again by itself.
    Unknown,
    /// The invitation ended first.
    Dropped,
}

impl EmailState {
    pub(crate) fn read(state: &str) -> Result<Self, Failure> {
        Ok(match state {
            "queued" => Self::Queued,
            "sending" => Self::Sending,
            "accepted" => Self::Accepted,
            "failed" => Self::Failed,
            "unknown" => Self::Unknown,
            "dropped" => Self::Dropped,
            _ => return Err(Failure::Unavailable),
        })
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct InvitationEmail {
    email_id: String,
    /// Gone once the invitation ended.
    recipient: Option<String>,
    state: EmailState,
    /// Why it failed, or why it is still waiting.
    problem: Option<EmailProblem>,
    /// When it is tried again, if it failed before.
    next_attempt: Option<String>,
    /// What is known of the emails before this one that may have arrived. Their links work
    /// for as long as the invitation does.
    earlier: Option<EarlierEmail>,
}

#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EarlierEmail {
    /// The mail server took all of them.
    Accepted,
    /// Nobody knows whether it took one of them.
    Unknown,
}

/// Whether invitations can be sent by email.
#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EmailSetup {
    On,
    Off,
    /// The operator set something that cannot work. The log of the instance says what.
    Wrong,
}

impl EmailSetup {
    pub(crate) fn of(instance: &Instance) -> Self {
        match instance.outbox.setting {
            MailSetting::On(_) => Self::On,
            MailSetting::Off => Self::Off,
            MailSetting::Wrong(_) => Self::Wrong,
        }
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Invitations {
    /// Where people open a link. The client adds the instance and the secret after `#`.
    pub(crate) join_address: String,
    email: EmailSetup,
    /// The roles the person asking may invite.
    roles: Vec<Role>,
    /// The open ones and those that ended in the last week, newest first. One that was
    /// replaced is left out, because its successor is here.
    #[serde(rename = "invitations")]
    list: Vec<Invitation>,
    /// The IDs of those that were replaced in the last week, for a page that still shows one.
    replaced: Vec<String>,
}

const COLUMNS: &str = "i.id::text, i.role, maker.username,
    to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),
    to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),
    invitation_state(i), joined.username,
    i.role = ANY (assignable_roles(actor.role, i.role))
        AND (i.ended IS NULL) AS manageable,
    last.id::text AS email_id, last.recipient, delivery_state(last) AS email_state,
    last.problem,
    CASE WHEN last.state = 'queued' AND last.problem IS NOT NULL THEN
        to_char(last.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') END
        AS next_attempt,
    (SELECT max(delivery_state(e)) FROM invitation_emails e
     WHERE e.invitation_id = i.id AND e.turn < last.turn
        AND delivery_state(e) IN ('accepted', 'unknown')) AS earlier";
const LAST_EMAIL: &str = "LEFT JOIN invitation_emails last ON last.id = (
    SELECT e.id FROM invitation_emails e WHERE e.invitation_id = i.id
    ORDER BY e.turn DESC LIMIT 1)";

fn invitation(row: &tokio_postgres::Row) -> Result<Invitation, Failure> {
    Ok(Invitation {
        id: row.get(0),
        role: Role::read(row.get(1))?,
        invited_by: row.get(2),
        created_at: row.get(3),
        expires_at: row.get(4),
        state: match row.get(5) {
            "pending" => InvitationState::Pending,
            "accepted" => InvitationState::Accepted,
            // A retry can find one that was replaced since.
            "revoked" | "replaced" => InvitationState::Revoked,
            "expired" => InvitationState::Expired,
            "suspended" => InvitationState::Suspended,
            _ => return Err(Failure::Unavailable),
        },
        accepted_by: row.get(6),
        manageable: row.get(7),
        email: row
            .get::<_, Option<String>>("email_id")
            .map(|email_id| {
                Ok(InvitationEmail {
                    email_id,
                    recipient: row.get("recipient"),
                    state: EmailState::read(row.get("email_state"))?,
                    problem: row
                        .get::<_, Option<&str>>("problem")
                        .and_then(EmailProblem::read),
                    next_attempt: row.get("next_attempt"),
                    earlier: match row.get("earlier") {
                        None => None,
                        Some("accepted") => Some(EarlierEmail::Accepted),
                        Some(_) => Some(EarlierEmail::Unknown),
                    },
                })
            })
            .transpose()?,
    })
}

pub(crate) async fn list(
    instance: &Instance,
    input: WorkspaceContext,
    token: &str,
    join_address: String,
) -> Result<Invitations, Failure> {
    input.manager(instance, token).await?;
    let rows = instance
        .db()
        .query(
            &format!(
                "SELECT {COLUMNS}, assignable_roles(actor.role, 'viewer') AS assignable,
                    ARRAY(SELECT r.id::text FROM invitations r
                        WHERE r.workspace_id = actor.workspace_id AND r.ended = 'replaced'
                            AND r.ended_at > now() - interval '7 days') AS replaced
                 FROM active_membership($1,$2,$3,$4,$5) actor
                 LEFT JOIN LATERAL (
                    (SELECT * FROM invitations o WHERE o.workspace_id = actor.workspace_id
                        AND o.ended IS NULL AND o.expires_at > now())
                    UNION ALL
                    (SELECT * FROM invitations e WHERE e.workspace_id = actor.workspace_id
                        AND e.ended IS DISTINCT FROM 'replaced'
                        AND (e.ended IS NOT NULL OR e.expires_at <= now())
                        AND coalesce(e.ended_at, e.expires_at) > now() - interval '7 days'
                     ORDER BY coalesce(e.ended_at, e.expires_at) DESC LIMIT $6)
                 ) found ON true
                 LEFT JOIN invitations i ON i.id = found.id
                 LEFT JOIN accounts maker ON maker.id = i.invited_by
                 LEFT JOIN accounts joined ON joined.id = i.accepted_by
                 {LAST_EMAIL}
                 WHERE actor.role IN ('owner', 'admin')
                 ORDER BY i.created_at DESC, i.id"
            ),
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.workspace_id,
                &input.membership_id,
                &MOST_ENDED,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    // Access can end between the two reads.
    let first = rows.first().ok_or(Failure::Forbidden)?;
    Ok(Invitations {
        join_address,
        email: EmailSetup::of(instance),
        roles: first
            .get::<_, Vec<&str>>("assignable")
            .into_iter()
            .map(Role::read)
            .collect::<Result<_, _>>()?,
        replaced: first.get("replaced"),
        list: rows
            .iter()
            .filter(|row| row.get::<_, Option<&str>>(0).is_some())
            .map(invitation)
            .collect::<Result<_, _>>()?,
    })
}

/// Thirty-two hexadecimal digits, as `accounts::secret` writes them.
pub(crate) fn is_secret(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CreateInvitation {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one invitation and repeated on every retry.
    operation_id: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this link and
    /// repeated on every retry. Only a digest is kept, and no answer contains it.
    secret: String,
    role: Role,
    /// Where the instance sends a link of its own, if it can send mail. It says nothing
    /// about who may use the invitation, and is never compared with accounts.
    email: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReplaceInvitation {
    workspace: WorkspaceContext,
    operation_id: String,
    /// The secret of the new link, as in `CreateInvitation`.
    secret: String,
    /// Its links stop working. The new one has the same role and a new expiry.
    invitation_id: String,
    /// Where to send the new one, as in `CreateInvitation`.
    email: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ResendInvitation {
    workspace: WorkspaceContext,
    operation_id: String,
    invitation_id: String,
    /// The email that failed or whose outcome is unknown. If there is another one by now,
    /// nothing is sent.
    email_id: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RevokeInvitation {
    workspace: WorkspaceContext,
    invitation_id: String,
}

/// What to do to the invitations of a workspace.
struct Change<'a> {
    target: Option<&'a str>,
    /// The operation and the secret of a new invitation. Without them `target` ends.
    made: Option<(&'a str, &'a str)>,
    role: Option<Role>,
    /// Where to send what is made.
    email: Option<&'a str>,
    /// The operation that sends `target` again, and the email that failed.
    again: Option<(&'a str, &'a str)>,
}

async fn manage(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    Change {
        target,
        made,
        role,
        email,
        again,
    }: Change<'_>,
) -> Result<Option<String>, Failure> {
    let wrong = if made
        .is_some_and(|(operation, secret)| !valid_operation(operation) || !is_secret(secret))
        || again.is_some_and(|(operation, _)| !valid_operation(operation))
    {
        Some(Failure::InvalidRequest)
    } else if email.is_some_and(|address| !valid_address(address)) {
        Some(Failure::InvalidEmail)
    } else {
        None
    };
    if let Some(wrong) = wrong {
        // Fields must not mask a session or an authority that ended.
        workspace.manager(instance, token).await?;
        return Err(wrong);
    }
    let row = instance
        .db()
        .query_one(
            "SELECT outcome, invitation::text
             FROM manage_invitation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &target,
                &made.or(again).map(|(operation, _)| operation),
                &made.map(|(_, secret)| digest(secret)),
                &role.map(Role::name),
                &MOST_OPEN,
                &email,
                &again.map(|(_, failed)| failed),
                &instance.outbox.can_send(),
                &MOST_EMAILS,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "ok" => Ok(row.get(1)),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "changed" => Err(Failure::AccessChanged),
        "reused" => Err(Failure::OperationReused),
        "limit" => Err(Failure::InvitationLimit),
        "cannot_send" => Err(Failure::EmailOff),
        "email_limit" => Err(Failure::EmailLimit),
        _ => Err(Failure::Unavailable),
    }
}

async fn made(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    change: Change<'_>,
) -> Result<Invitation, Failure> {
    let id = manage(instance, workspace, token, change).await?;
    let row = instance
        .db()
        .query_opt(
            &format!(
                "SELECT {COLUMNS} FROM active_membership($1,$2,$3,$4,$5) actor
                 JOIN invitations i ON i.workspace_id = actor.workspace_id AND i.id::text = $6
                 JOIN accounts maker ON maker.id = i.invited_by
                 LEFT JOIN accounts joined ON joined.id = i.accepted_by
                 {LAST_EMAIL}"
            ),
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &id,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    // It was made, and the same request says so again once they may see it.
    invitation(&row.ok_or(Failure::Unavailable)?)
}

pub(crate) async fn create(
    instance: &Instance,
    input: CreateInvitation,
    token: &str,
    destination: &str,
) -> Result<Invitation, Failure> {
    let workspace = input.workspace.at(destination)?;
    let change = Change {
        target: None,
        made: Some((&input.operation_id, &input.secret)),
        role: Some(input.role),
        email: input.email.as_deref(),
        again: None,
    };
    made(instance, &workspace, token, change).await
}

pub(crate) async fn replace(
    instance: &Instance,
    input: ReplaceInvitation,
    token: &str,
    destination: &str,
) -> Result<Invitation, Failure> {
    let workspace = input.workspace.at(destination)?;
    let change = Change {
        target: Some(&input.invitation_id),
        made: Some((&input.operation_id, &input.secret)),
        role: None,
        email: input.email.as_deref(),
        again: None,
    };
    made(instance, &workspace, token, change).await
}

pub(crate) async fn revoke(
    instance: &Instance,
    input: RevokeInvitation,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    let change = Change {
        target: Some(&input.invitation_id),
        made: None,
        role: None,
        email: None,
        again: None,
    };
    manage(instance, &workspace, token, change).await.map(drop)
}

/// Send the email of an invitation again, because someone asked for it after it failed.
pub(crate) async fn resend(
    instance: &Instance,
    input: ResendInvitation,
    token: &str,
    destination: &str,
) -> Result<Invitation, Failure> {
    let workspace = input.workspace.at(destination)?;
    let change = Change {
        target: Some(&input.invitation_id),
        made: None,
        role: None,
        email: None,
        again: Some((&input.operation_id, &input.email_id)),
    };
    made(instance, &workspace, token, change).await
}

/// Why an invitation cannot be used. Its holder does not need to know whether it was
/// revoked or its maker was.
fn refusal(state: &str) -> Failure {
    match state {
        "unauthorized" => Failure::Unauthorized,
        "unknown" => Failure::InvitationUnknown,
        "accepted" => Failure::InvitationUsed,
        "revoked" | "suspended" => Failure::InvitationRevoked,
        "replaced" => Failure::InvitationReplaced,
        "expired" => Failure::InvitationExpired,
        "taken" => Failure::UsernameTaken,
        // This browser has a session already, perhaps from the lost answer to this.
        "signed_in" => Failure::AccessChanged,
        _ => Failure::Unavailable,
    }
}

/// Count a secret that belongs to nothing, and say how that ends.
async fn unknown(instance: &Instance) -> Failure {
    limits::guessed(instance, Failure::InvitationUnknown).await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct PreviewInvitation {
    instance_id: String,
    secret: String,
    /// Whoever is signed in, to hear whether they are a member already.
    actor: Option<AccountContext>,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "status", rename_all = "lowercase")]
pub(crate) enum InvitationPreview {
    Open {
        workspace_name: String,
        role: Role,
        invited_by: String,
        expires_at: String,
    },
    /// The person asking belongs to the workspace, with or without this invitation.
    Member { workspace: Workspace },
}

/// Say where a link leads. That changes nothing, however often anyone asks.
pub(crate) async fn preview(
    instance: &Instance,
    input: PreviewInvitation,
    token: Option<&str>,
) -> Result<InvitationPreview, Failure> {
    if input.instance_id != instance.id || !is_secret(&input.secret) {
        return Err(unknown(instance).await);
    }
    let actor = input.actor.as_ref();
    let found = instance
        .db()
        .query_opt(
            "SELECT invitation_state(i), i.role AS invited, maker.username,
                    to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),
                    actor.id IS NOT NULL, w.id::text AS workspace_id,
                    m.id::text AS membership_id, w.name, m.role
             FROM invitations i
             JOIN workspaces w ON w.id = i.workspace_id
             JOIN accounts maker ON maker.id = i.invited_by
             LEFT JOIN active_session($2,$3,$4) actor ON true
             LEFT JOIN memberships m ON m.workspace_id = w.id AND m.account_id = actor.account_id
             WHERE i.id = invitation_behind($1)",
            &[
                &digest(&input.secret),
                &token.map(digest),
                &actor.map(|actor| &actor.instance_id),
                &actor.map(|actor| &actor.account_id),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let Some(row) = found else {
        return Err(unknown(instance).await);
    };
    if actor.is_some() && !row.get::<_, bool>(4) {
        return Err(Failure::Unauthorized);
    }
    if row.get::<_, Option<&str>>("membership_id").is_some() {
        return Ok(InvitationPreview::Member {
            workspace: Workspace::read(&row)?,
        });
    }
    match row.get(0) {
        "pending" => Ok(InvitationPreview::Open {
            workspace_name: row.get("name"),
            role: Role::read(row.get("invited"))?,
            invited_by: row.get(2),
            expires_at: row.get(3),
        }),
        state => Err(refusal(state)),
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AcceptInvitation {
    actor: AccountContext,
    secret: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Joined {
    workspace: Workspace,
    /// False for someone who was a member already. They keep their role, and the
    /// invitation still works for someone else.
    joined: bool,
}

pub(crate) async fn accept(
    instance: &Instance,
    AcceptInvitation { actor, secret }: &AcceptInvitation,
    token: &str,
) -> Result<Joined, Failure> {
    let row = instance
        .db()
        .query_one(
            "SELECT * FROM accept_invitation($1,$2,$3,$4)",
            &[
                &digest(token),
                &actor.instance_id,
                &actor.account_id,
                &digest(secret),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get("outcome") {
        "ok" => Ok(Joined {
            workspace: Workspace::read(&row)?,
            joined: row.get("joined"),
        }),
        "unknown" => Err(unknown(instance).await),
        state => Err(refusal(state)),
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct JoinWithInvitation {
    instance_id: String,
    secret: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this one form and
    /// repeated when it is sent again. Only with them does a used link answer that form.
    form: String,
    username: String,
    password: String,
}

/// What a sign-up leaves: the session for the browser and the workspace to open.
pub(crate) struct Welcome {
    pub(crate) instance: Instance,
    pub(crate) token: String,
    pub(crate) joined: Joined,
}

/// Make an account for the holder of an invitation, who joins with it at once.
pub(crate) async fn join(
    database: &Database,
    instance: Instance,
    input: JoinWithInvitation,
    current: Option<String>,
    device: &str,
) -> Result<Welcome, Failure> {
    let secret = digest(&input.secret);
    // Avoid password work until there is an invitation, as in `accounts::claim`.
    if input.instance_id != instance.id || !is_secret(&input.secret) {
        return Err(unknown(&instance).await);
    }
    if !is_secret(&input.form) {
        return Err(Failure::InvalidRequest);
    }
    let found = instance
        .db()
        .query_opt(
            "SELECT i.id::text, invitation_state(i) FROM invitations i
             WHERE i.id = invitation_behind($1)",
            &[&secret],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let Some(row) = found else {
        return Err(unknown(&instance).await);
    };
    match row.get(1) {
        "pending" => {}
        "accepted" => {
            return repeated(database, instance, input, current.as_deref(), device).await;
        }
        state => return Err(refusal(state)),
    }
    if !valid_username(&input.username) {
        return Err(Failure::InvalidUsername);
    }
    if !valid_password(&input.password, &input.username) {
        return Err(Failure::InvalidPassword);
    }
    let place = KNOWN.enter()?;
    let attempt = limits::reserve(&instance, NAMES_FOR_AN_INVITATION, row.get(0)).await?;
    // Someone else can use the connection while this one works on the password.
    drop(instance);
    let password_hash = match place.hash(input.password.clone()).await {
        Ok(hash) => hash,
        // Nobody looked at the name.
        Err(failure) => {
            attempt
                .settle(database, Ok(true), Failure::Unavailable)
                .await?;
            return Err(failure);
        }
    };
    drop(place);
    let token = draw().map_err(|_| Failure::Unavailable)?;
    let instance = database.acquire().await.ok_or(Failure::Unavailable)?;
    let row = instance
        .db()
        .query_one(
            "SELECT join_with_invitation($1,$2,$3,$4,$5,$6,$7)",
            &[
                &secret,
                &digest(&input.form),
                &input.username,
                &password_hash,
                &digest(&token),
                &device,
                &current.as_deref().map(digest),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "ok" => {
            attempt.forget(&instance).await?;
            welcome(instance, &input.username, input.secret, token).await
        }
        // The same form was sent twice, and the other one was faster.
        "accepted" => repeated(database, instance, input, current.as_deref(), device).await,
        state => Err(refusal(state)),
    }
}

/// The answer to a sign-up can get lost after it was saved, and the person sends the form
/// again. They have an account then, so this signs them in. Everyone else hears that the
/// link was used, before anyone looks at the name or the password. It is no sign-in, so it
/// is counted for the invitation and leaves the attempts of that account alone.
async fn repeated(
    database: &Database,
    instance: Instance,
    input: JoinWithInvitation,
    current: Option<&str>,
    device: &str,
) -> Result<Welcome, Failure> {
    let account = instance
        .db()
        .query_opt(
            "SELECT i.id::text, a.id::text, a.password_hash, lower(a.username) = lower($3)
             FROM invitations i JOIN accounts a ON a.id = i.accepted_by
             JOIN memberships m ON m.id = i.membership_id
             WHERE i.id = invitation_behind($1) AND i.form_hash = $2",
            &[
                &digest(&input.secret),
                &digest(&input.form),
                &input.username,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .filter(|row| row.get(3))
        .ok_or(Failure::InvitationUsed)?;
    let place = KNOWN.enter()?;
    let attempt = limits::reserve(&instance, NAMES_FOR_AN_INVITATION, account.get(0)).await?;
    drop(instance);
    let hash: String = account.get(2);
    let checked = place.matches(Some(hash.clone()), input.password).await;
    drop(place);
    let instance = attempt
        .settle(database, checked, Failure::InvitationUsed)
        .await?;
    let token = sessions::begin(&instance, account.get(1), &hash, current, device).await?;
    welcome(instance, &input.username, input.secret, token).await
}

/// The workspace of someone who has just got their session.
async fn welcome(
    instance: Instance,
    username: &str,
    secret: String,
    token: String,
) -> Result<Welcome, Failure> {
    let account_id = instance
        .db()
        .query_one(
            "SELECT id::text FROM accounts WHERE lower(username) = lower($1)",
            &[&username],
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .get(0);
    let actor = AccountContext {
        instance_id: instance.id.clone(),
        account_id,
    };
    let joined = accept(&instance, &AcceptInvitation { actor, secret }, &token).await?;
    Ok(Welcome {
        instance,
        token,
        joined,
    })
}
