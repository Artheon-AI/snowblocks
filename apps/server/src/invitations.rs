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
    accounts::{digest, secret as draw, valid_email, valid_password, valid_username},
    hashing::KNOWN,
    instance::{Database, Instance},
    limits::{self, NAMES_FOR_AN_INVITATION},
    sessions::{self, AccountContext, Failure},
    workspaces::{Role, Workspace, WorkspaceContext, valid_operation},
};

/// The most invitations of one workspace that can be open at once. More than a small
/// business needs, and few enough to look through.
const MOST_OPEN: i32 = 50;
/// The most of those that ended lately in one list.
const MOST_ENDED: i64 = 20;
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
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Invitations {
    /// Where people open a link. The client adds the instance and the secret after `#`.
    pub(crate) join_address: String,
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
        AND (i.ended IS NULL) AS manageable";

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
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReplaceInvitation {
    workspace: WorkspaceContext,
    operation_id: String,
    /// The secret of the new link, as in `CreateInvitation`.
    secret: String,
    /// Its link stops working. The new one has the same role and a new expiry.
    invitation_id: String,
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
}

async fn manage(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    Change { target, made, role }: Change<'_>,
) -> Result<Option<String>, Failure> {
    if made.is_some_and(|(operation, secret)| !valid_operation(operation) || !is_secret(secret)) {
        // Fields must not mask a session or an authority that ended.
        workspace.manager(instance, token).await?;
        return Err(Failure::InvalidRequest);
    }
    let row = instance
        .db()
        .query_one(
            "SELECT outcome, invitation::text
             FROM manage_invitation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &target,
                &made.map(|(operation, _)| operation),
                &made.map(|(_, secret)| digest(secret)),
                &role.map(Role::name),
                &MOST_OPEN,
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
                 LEFT JOIN accounts joined ON joined.id = i.accepted_by"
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
    };
    manage(instance, &workspace, token, change).await.map(drop)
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
        "username_taken" => Failure::UsernameTaken,
        "email_taken" => Failure::EmailTaken,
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
             WHERE i.secret_hash = $1",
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
    /// As in `Claim`.
    email: String,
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
             WHERE i.secret_hash = $1",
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
    if !valid_email(&input.email) {
        return Err(Failure::InvalidEmail);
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
        // Nobody looked at the names.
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
            "SELECT join_with_invitation($1,$2,$3,$4,$5,$6,$7,$8)",
            &[
                &secret,
                &digest(&input.form),
                &input.username,
                &input.email,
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
                    AND lower(a.email) = lower($4)
             FROM invitations i JOIN accounts a ON a.id = i.accepted_by
             JOIN memberships m ON m.id = i.membership_id
             WHERE i.secret_hash = $1 AND i.form_hash = $2",
            &[
                &digest(&input.secret),
                &digest(&input.form),
                &input.username,
                &input.email,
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
