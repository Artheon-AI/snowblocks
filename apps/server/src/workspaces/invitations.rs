//! One-use invitations to a workspace, in one role.
//!
//! An invitation ends once, in one way. Its row stays afterwards, so that someone who comes
//! late with a real link hears what happened to it. Replacing it makes a new row, because the
//! old link has to stop working and still be recognised.
//!
//! It is as good as what its maker may still do, by the rule that decides which members they
//! manage. `invitation_state` in PostgreSQL works that out each time, so an Admin who is
//! demoted or removed leaves no way in behind.
//!
//! Whatever changes or spends one holds the workspace first, like every change to a team.
//! Managers take a turn. Whoever joins has no membership to take one with, so they hold the
//! workspace behind their link, look again and only then decide.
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
use uuid::Uuid;

use super::directory::Workspace;
use crate::accounts::{
    self, KNOWN, NAMES_FOR_AN_INVITATION, Named, valid_email, valid_password, valid_username,
};
use crate::platform::{
    AccountContext, Database, Failure, Role, Turn, WorkspaceContext, Write, digest, id, is_secret,
    valid_operation,
};

/// The most invitations of one workspace that can be open at once. More than a small
/// business needs, and few enough to look through.
const MOST_OPEN: i64 = 50;
/// The most of those that ended lately in one list.
const MOST_ENDED: i64 = 20;

/// What `invitation_state` says that an invitation is worth now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum State {
    Pending,
    Accepted,
    Revoked,
    Replaced,
    Expired,
    Suspended,
}

impl State {
    /// Why an invitation cannot be used, unless it can. Its holder does not need to know
    /// whether it was revoked or its maker was.
    const fn usable(self) -> Result<(), Failure> {
        Err(match self {
            Self::Pending => return Ok(()),
            Self::Accepted => Failure::InvitationUsed,
            Self::Revoked | Self::Suspended => Failure::InvitationRevoked,
            Self::Replaced => Failure::InvitationReplaced,
            Self::Expired => Failure::InvitationExpired,
        })
    }
}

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

impl From<State> for InvitationState {
    fn from(state: State) -> Self {
        match state {
            State::Pending => Self::Pending,
            State::Accepted => Self::Accepted,
            // A retry can find one that was replaced since.
            State::Revoked | State::Replaced => Self::Revoked,
            State::Expired => Self::Expired,
            State::Suspended => Self::Suspended,
        }
    }
}

/// An invitation as managers see it. Its link was only ever shown to whoever made it.
#[derive(Serialize, ToSchema)]
pub(crate) struct Invitation {
    #[serde(rename = "invitation_id")]
    id: String,
    role: Role,
    invited_by: Named,
    created_at: String,
    expires_at: String,
    state: InvitationState,
    accepted_by: Option<Named>,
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

pub(crate) async fn list(
    db: &Database,
    input: WorkspaceContext,
    token: &str,
    join_address: String,
) -> Result<Invitations, Failure> {
    let rows = sqlx::query!(
        r#"SELECT actor.role AS "actor?: Role",
            ARRAY(SELECT r.id::text FROM invitations r
                WHERE r.workspace_id = actor.workspace_id AND r.ended = 'replaced'
                    AND r.ended_at > now() - interval '7 days') AS "replaced!: Vec<String>",
            i.id::text AS "id?", i.role AS "role?: Role", maker.username AS "invited_by?",
            maker.name AS "inviter_name?",
            to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "created_at?",
            to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "expires_at?",
            CASE WHEN i.id IS NOT NULL THEN invitation_state(i) END AS "state?: State",
            joined.username AS "accepted_by?", joined.name AS "accepter_name?",
            i.role = ANY (assignable_roles(actor.role, i.role)) AND i.ended IS NULL
                AS "manageable?"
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
        ) found ON actor.role IN ('owner', 'admin')
        LEFT JOIN invitations i ON i.id = found.id
        LEFT JOIN accounts maker ON maker.id = i.invited_by
        LEFT JOIN accounts joined ON joined.id = i.accepted_by
        ORDER BY i.created_at DESC, i.id"#,
        digest(token),
        input.actor.instance_id,
        input.actor.account_id,
        input.workspace_id,
        input.membership_id,
        MOST_ENDED,
    )
    .fetch_all(db.pool()?)
    .await?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    let role = first
        .actor
        .filter(|role| role.manages())
        .ok_or(Failure::Forbidden)?;
    Ok(Invitations {
        join_address,
        roles: role.assignable(Role::Viewer).to_vec(),
        replaced: first.replaced.clone(),
        list: rows
            .into_iter()
            // Someone without invitations has one row that names none.
            .filter_map(|row| {
                Some(Invitation {
                    id: row.id?,
                    role: row.role?,
                    invited_by: Named::found(row.invited_by, row.inviter_name)?,
                    created_at: row.created_at?,
                    expires_at: row.expires_at?,
                    state: row.state?.into(),
                    accepted_by: Named::found(row.accepted_by, row.accepter_name),
                    manageable: row.manageable?,
                })
            })
            .collect(),
    })
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CreateInvitation {
    pub workspace: WorkspaceContext,
    /// Chosen by the client for this one invitation and repeated on every retry.
    pub operation_id: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this link and
    /// repeated on every retry. Only a digest is kept, and no answer contains it.
    pub secret: String,
    pub role: Role,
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

/// An invitation that a manager wants to end.
struct Target {
    id: Uuid,
    role: Role,
    ended: Option<State>,
}

/// Look for it, unless the person may not decide about its role.
async fn target(turn: &mut Turn, target: &str) -> Result<Target, Failure> {
    let workspace = turn.workspace;
    let found = sqlx::query_as!(
        Target,
        r#"SELECT id, role AS "role: Role", ended AS "ended: State" FROM invitations
        WHERE id = $1 AND workspace_id = $2 FOR UPDATE"#,
        id(target),
        workspace,
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::AccessChanged)?;
    may_invite(turn.role, found.role)?;
    Ok(found)
}

/// The roles that someone may invite are those they may manage.
fn may_invite(actor: Role, role: Role) -> Result<(), Failure> {
    if actor.assignable(role).contains(&role) {
        Ok(())
    } else {
        Err(Failure::Forbidden)
    }
}

/// What a manager wants to have.
enum Wanted<'a> {
    New(Role),
    /// One in the place of this one, whose link stops working.
    InsteadOf(&'a str),
}

/// What there is already when someone wants a new invitation.
struct There {
    /// What the same operation made, and whether it asked for the same.
    earlier: Option<(Uuid, bool)>,
    /// The secret stands for an invitation, anywhere on this instance.
    secret: bool,
    /// The one to replace is over.
    ended: bool,
    /// How many others are open.
    open: i64,
}

/// Which invitation the answer is about, or nothing to make one.
fn decide(there: &There) -> Result<Option<Uuid>, Failure> {
    match there.earlier {
        // A retry after a lost reply finds what it made, whatever became of that since.
        Some((made, true)) => Ok(Some(made)),
        Some((_, false)) => Err(Failure::OperationReused),
        None if there.secret => Err(Failure::OperationReused),
        None if there.ended => Err(Failure::AccessChanged),
        None if there.open >= MOST_OPEN => Err(Failure::InvitationLimit),
        None => Ok(None),
    }
}

async fn make(
    db: &Database,
    workspace: &WorkspaceContext,
    token: &str,
    [operation, secret]: [&str; 2],
    wanted: Wanted<'_>,
) -> Result<Invitation, Failure> {
    if !valid_operation(operation) || !is_secret(secret) {
        // Fields must not mask a session or an authority that ended.
        workspace.allows(db, token, Role::manages).await?;
        return Err(Failure::InvalidRequest);
    }
    let secret = digest(secret);
    let mut turn = Turn::take(db, workspace, token, Role::manages).await?;
    let (role, old) = match wanted {
        Wanted::New(role) => {
            may_invite(turn.role, role)?;
            (role, None)
        }
        Wanted::InsteadOf(old) => {
            let old = target(&mut turn, old).await?;
            (old.role, Some(old))
        }
    };
    let replaces = old.as_ref().map(|old| old.id);
    let (workspace, account, membership) = (turn.workspace, turn.account, turn.membership);
    let there = sqlx::query!(
        r#"SELECT made.id AS "made?",
            coalesce(made.invited_by = $3 AND made.secret_hash = $4 AND made.role = $5
                AND made.replaces IS NOT DISTINCT FROM $6, false) AS "same!",
            EXISTS (SELECT FROM invitations i WHERE i.secret_hash = $4) AS "secret!",
            (SELECT count(*) FROM invitations i WHERE i.workspace_id = $1 AND i.ended IS NULL
                AND i.expires_at > clock_timestamp() AND i.id IS DISTINCT FROM $6) AS "open!"
        FROM (SELECT) one
        LEFT JOIN invitations made ON made.workspace_id = $1 AND made.operation_id = $2"#,
        workspace,
        operation,
        account,
        secret,
        role as Role,
        replaces,
    )
    .fetch_one(turn.db())
    .await?;
    let earlier = decide(&There {
        earlier: there.made.map(|made| (made, there.same)),
        secret: there.secret,
        ended: old.is_some_and(|old| old.ended.is_some()),
        open: there.open,
    })?;
    let made = if let Some(made) = earlier {
        made
    } else {
        if let Some(old) = replaces {
            sqlx::query!(
                "UPDATE invitations SET ended = 'replaced', ended_at = clock_timestamp()
                WHERE id = $1",
                old,
            )
            .execute(turn.db())
            .await?;
        }
        sqlx::query_scalar!(
            "INSERT INTO invitations (workspace_id, role, secret_hash, invited_by, inviter,
                operation_id, replaces)
            VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id",
            workspace,
            role as Role,
            secret,
            account,
            membership,
            operation,
            replaces,
        )
        .fetch_optional(turn.db())
        .await?
        // Another workspace took the same secret at the same moment.
        .ok_or(Failure::OperationReused)?
    };
    let invitation = as_seen(&mut turn, made).await?;
    turn.commit().await?;
    Ok(invitation)
}

/// The one with this ID, for the manager whose turn it is.
async fn as_seen(turn: &mut Turn, made: Uuid) -> Result<Invitation, Failure> {
    let role = turn.role;
    let row = sqlx::query!(
        r#"SELECT i.id::text AS "id!", i.role AS "role!: Role", maker.username AS "invited_by!",
            maker.name AS "inviter_name!",
            to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "created_at!",
            to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "expires_at!",
            invitation_state(i) AS "state!: State", joined.username AS "accepted_by?",
            joined.name AS "accepter_name?",
            i.role = ANY (assignable_roles($2, i.role)) AND i.ended IS NULL AS "manageable!"
        FROM invitations i JOIN accounts maker ON maker.id = i.invited_by
        LEFT JOIN accounts joined ON joined.id = i.accepted_by
        WHERE i.id = $1"#,
        made,
        role as Role,
    )
    .fetch_one(turn.db())
    .await?;
    Ok(Invitation {
        id: row.id,
        role: row.role,
        invited_by: Named {
            username: row.invited_by,
            name: row.inviter_name,
        },
        created_at: row.created_at,
        expires_at: row.expires_at,
        state: row.state.into(),
        accepted_by: Named::found(row.accepted_by, row.accepter_name),
        manageable: row.manageable,
    })
}

pub(crate) async fn create(
    db: &Database,
    input: CreateInvitation,
    token: &str,
    destination: &str,
) -> Result<Invitation, Failure> {
    let workspace = input.workspace.at(destination)?;
    let ids = [&*input.operation_id, &*input.secret];
    make(db, &workspace, token, ids, Wanted::New(input.role)).await
}

pub(crate) async fn replace(
    db: &Database,
    input: ReplaceInvitation,
    token: &str,
    destination: &str,
) -> Result<Invitation, Failure> {
    let workspace = input.workspace.at(destination)?;
    let ids = [&*input.operation_id, &*input.secret];
    let wanted = Wanted::InsteadOf(&input.invitation_id);
    make(db, &workspace, token, ids, wanted).await
}

pub(crate) async fn revoke(
    db: &Database,
    input: RevokeInvitation,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    let mut turn = Turn::take(db, &workspace, token, Role::manages).await?;
    let target = target(&mut turn, &input.invitation_id).await?;
    match target.ended {
        // A retry after a lost reply.
        Some(State::Revoked) => return Ok(()),
        Some(_) => return Err(Failure::AccessChanged),
        None => {}
    }
    sqlx::query!(
        "UPDATE invitations SET ended = 'revoked', ended_at = clock_timestamp() WHERE id = $1",
        target.id,
    )
    .execute(turn.db())
    .await?;
    turn.commit().await
}

/// Count a secret that belongs to nothing, and say how that ends.
async fn unknown(db: &Database) -> Failure {
    accounts::guessed(db, Failure::InvitationUnknown).await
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
        invited_by: Named,
        expires_at: String,
    },
    /// The person asking belongs to the workspace, with or without this invitation.
    Member { workspace: Workspace },
}

/// Say where a link leads. That changes nothing, however often anyone asks.
pub(crate) async fn preview(
    db: &Database,
    input: PreviewInvitation,
    token: Option<&str>,
) -> Result<InvitationPreview, Failure> {
    if db.id() != Some(&input.instance_id) || !is_secret(&input.secret) {
        return Err(unknown(db).await);
    }
    let actor = input.actor.as_ref();
    let found = sqlx::query!(
        r#"SELECT invitation_state(i) AS "state!: State", i.role AS "invited!: Role",
            maker.username AS "invited_by!", maker.name AS "inviter_name!",
            to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                AS "expires_at!",
            actor.id IS NOT NULL AS "signed_in!", w.id::text AS "workspace!", w.name AS "name!",
            m.id::text AS "membership?", m.role AS "role?: Role", p.id::text AS "picture?",
            w.time_zone AS "time_zone!", w.currency AS "currency!"
        FROM invitations i
        JOIN workspaces w ON w.id = i.workspace_id
        LEFT JOIN pictures p ON p.workspace_id = w.id
        JOIN accounts maker ON maker.id = i.invited_by
        LEFT JOIN active_session($2,$3,$4) actor ON true
        LEFT JOIN memberships m ON m.workspace_id = w.id AND m.account_id = actor.account_id
        WHERE i.secret_hash = $1"#,
        digest(&input.secret),
        token.map(digest),
        actor.map(|actor| &*actor.instance_id),
        actor.map(|actor| &*actor.account_id),
    )
    .fetch_optional(db.pool()?)
    .await?;
    let Some(found) = found else {
        return Err(unknown(db).await);
    };
    if actor.is_some() && !found.signed_in {
        return Err(Failure::Unauthorized);
    }
    if let (Some(membership_id), Some(role)) = (found.membership, found.role) {
        return Ok(InvitationPreview::Member {
            workspace: Workspace {
                id: found.workspace,
                membership_id,
                name: found.name,
                role,
                picture: found.picture,
                time_zone: found.time_zone,
                currency: found.currency,
            },
        });
    }
    found.state.usable()?;
    Ok(InvitationPreview::Open {
        workspace_name: found.name,
        role: found.invited,
        invited_by: Named {
            username: found.invited_by,
            name: found.inviter_name,
        },
        expires_at: found.expires_at,
    })
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AcceptInvitation {
    pub actor: AccountContext,
    pub secret: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct Joined {
    pub workspace: Workspace,
    /// False for someone who was a member already. They keep their role, and the
    /// invitation still works for someone else.
    pub joined: bool,
}

/// Hold the workspace that a link leads to. Nothing if there is no such link. Look at the
/// invitation only after this, because it can end while this waits.
async fn hold(db: &Database, secret: &[u8]) -> Result<Option<Write>, Failure> {
    let workspace = sqlx::query_scalar!(
        "SELECT workspace_id FROM invitations WHERE secret_hash = $1",
        secret,
    )
    .fetch_optional(db.pool()?)
    .await?;
    match workspace {
        Some(workspace) => Write::holding(db, workspace).await,
        None => Ok(None),
    }
}

/// An invitation whose workspace is held.
struct Held {
    id: Uuid,
    role: Role,
    state: State,
    /// The stay that it began.
    began: Option<Uuid>,
    workspace: Uuid,
    name: String,
    /// The stay of whoever asks, and their role.
    membership: Option<Uuid>,
    has: Option<Role>,
    /// The ID of the picture of the workspace.
    picture: Option<String>,
    time_zone: String,
    currency: String,
}

/// Look at it, and at whether `person` is a member.
async fn held(write: &mut Write, secret: &[u8], person: Option<Uuid>) -> Result<Held, Failure> {
    sqlx::query_as!(
        Held,
        r#"SELECT i.id AS "id!", i.role AS "role!: Role", invitation_state(i) AS "state!: State",
            i.membership_id AS "began?", w.id AS "workspace!", w.name AS "name!",
            m.id AS "membership?", m.role AS "has?: Role", p.id::text AS "picture?",
            w.time_zone AS "time_zone!", w.currency AS "currency!"
        FROM invitations i JOIN workspaces w ON w.id = i.workspace_id
        LEFT JOIN pictures p ON p.workspace_id = w.id
        LEFT JOIN memberships m ON m.workspace_id = w.id AND m.account_id = $2
        WHERE i.secret_hash = $1 FOR UPDATE OF i"#,
        secret,
        person,
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::InvitationUnknown)
}

impl Held {
    /// Spend it on one account, which was no member. `form` is what a new person sent.
    async fn spend(
        self,
        write: &mut Write,
        newcomer: Uuid,
        form: Option<Vec<u8>>,
    ) -> Result<Joined, Failure> {
        let membership = sqlx::query_scalar!(
            r#"WITH begun AS (INSERT INTO memberships (workspace_id, account_id, role)
                VALUES ($2, $3, $4) RETURNING id)
            UPDATE invitations SET ended = 'accepted', ended_at = clock_timestamp(),
                accepted_by = $3, membership_id = (SELECT id FROM begun), form_hash = $5
            WHERE id = $1 RETURNING membership_id AS "membership!""#,
            self.id,
            self.workspace,
            newcomer,
            self.role as Role,
            form,
        )
        .fetch_one(write.db())
        .await?;
        let role = self.role;
        Ok(self.joined(membership, role, true))
    }

    fn joined(self, membership: Uuid, role: Role, joined: bool) -> Joined {
        Joined {
            workspace: Workspace {
                id: self.workspace.to_string(),
                membership_id: membership.to_string(),
                name: self.name,
                role,
                picture: self.picture,
                time_zone: self.time_zone,
                currency: self.currency,
            },
            joined,
        }
    }
}

/// Join with the account that is signed in. Whoever is a member already stays what they are,
/// and only hears whether it was this invitation that brought them.
pub(crate) async fn accept(
    db: &Database,
    AcceptInvitation { actor, secret }: &AcceptInvitation,
    token: &str,
) -> Result<Joined, Failure> {
    let secret = digest(secret);
    let Some(mut write) = hold(db, &secret).await? else {
        // An ended session is reported before anything about the link.
        accounts::person(db, actor, token).await?;
        return Err(unknown(db).await);
    };
    // Whoever ends this session waits until this is done.
    let person = sqlx::query_scalar!(
        r#"SELECT s.account_id AS "account!" FROM active_session($1,$2,$3) actor
        JOIN sessions s ON s.id = actor.id FOR SHARE OF s"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
    )
    .fetch_optional(write.db())
    .await?
    .ok_or(Failure::Unauthorized)?;
    let held = held(&mut write, &secret, Some(person)).await?;
    if let (Some(membership), Some(role)) = (held.membership, held.has) {
        let brought = held.began == Some(membership);
        return Ok(held.joined(membership, role, brought));
    }
    held.state.usable()?;
    let joined = held.spend(&mut write, person, None).await?;
    write.commit().await?;
    Ok(joined)
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct JoinWithInvitation {
    pub instance_id: String,
    pub secret: String,
    /// 128 random bits in lowercase hexadecimal, drawn by the client for this one form and
    /// repeated when it is sent again. Only with them does a used link answer that form.
    pub form: String,
    pub username: String,
    /// As in `Claim`.
    pub email: String,
    pub password: String,
    /// As in `SignIn`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_proof: Option<String>,
}

/// What a sign-up leaves: the session for the browser and the workspace to open.
pub(crate) struct Welcome {
    pub(crate) token: String,
    pub(crate) joined: Joined,
}

/// Make an account for the holder of an invitation, who joins with it at once. The account, its
/// first session, the membership and the spent invitation are there together or not at all.
/// This is the only way to get an account after the first setup.
pub(crate) async fn join(
    db: &Database,
    input: JoinWithInvitation,
    current: Option<&str>,
    device: &str,
) -> Result<Welcome, Failure> {
    let secret = digest(&input.secret);
    // Avoid password work until there is an invitation, as in `setup::claim`.
    if db.id() != Some(&input.instance_id) || !is_secret(&input.secret) {
        return Err(unknown(db).await);
    }
    if !is_secret(&input.form) {
        return Err(Failure::InvalidRequest);
    }
    let app = accounts::app(input.app_proof.as_deref())?;
    let found = sqlx::query!(
        r#"SELECT i.id::text AS "id!", invitation_state(i) AS "state!: State" FROM invitations i
        WHERE i.secret_hash = $1"#,
        secret,
    )
    .fetch_optional(db.pool()?)
    .await?;
    let Some(found) = found else {
        return Err(unknown(db).await);
    };
    if found.state == State::Accepted {
        return repeated(db, input, current, device).await;
    }
    found.state.usable()?;
    if !valid_username(&input.username) {
        return Err(Failure::InvalidUsername);
    }
    if !valid_email(&input.email) {
        return Err(Failure::InvalidEmail);
    }
    if !valid_password(&input.password, &input.username, &input.email) {
        return Err(Failure::InvalidPassword);
    }
    let place = KNOWN.enter()?;
    let attempt = accounts::reserve(db, NAMES_FOR_AN_INVITATION, &found.id).await?;
    let password_hash = match place.hash(input.password.clone()).await {
        Ok(hash) => hash,
        // Nobody looked at the names.
        Err(failure) => {
            attempt.settle(db, Ok(true), Failure::Unavailable).await?;
            return Err(failure);
        }
    };
    drop(place);

    let Some(mut write) = hold(db, &secret).await? else {
        return Err(unknown(db).await);
    };
    let held = held(&mut write, &secret, None).await?;
    if held.state == State::Accepted {
        // The same form was sent twice, and the other one was faster.
        drop(write);
        return repeated(db, input, current, device).await;
    }
    held.state.usable()?;
    // This browser may have a session already, perhaps from the lost answer to this. It hears
    // that before anything about the names.
    let signed_in = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM sessions
            WHERE token_hash = $1 AND expires_at > clock_timestamp()) AS "there!""#,
        current.map(digest),
    )
    .fetch_one(write.db())
    .await?;
    if signed_in {
        return Err(Failure::AccessChanged);
    }
    let names = (&*input.username, &*input.email);
    let newcomer = accounts::create_account(write.db(), names.0, names.1, &password_hash).await?;
    let token = accounts::begin(write.db(), newcomer, &password_hash, current, device, app).await?;
    let form = Some(digest(&input.form));
    let joined = held.spend(&mut write, newcomer, form).await?;
    write.commit().await?;
    attempt.forget(db).await?;
    Ok(Welcome { token, joined })
}

/// The answer to a sign-up can get lost after it was saved, and the person sends the form
/// again. They have an account then, so this signs them in. Everyone else hears that the
/// link was used, before anyone looks at the name or the password. It is no sign-in, so it
/// is counted for the invitation and leaves the attempts of that account alone.
async fn repeated(
    db: &Database,
    input: JoinWithInvitation,
    current: Option<&str>,
    device: &str,
) -> Result<Welcome, Failure> {
    let made = sqlx::query!(
        r#"SELECT i.id::text AS "id!", a.id AS account, a.password_hash
        FROM invitations i JOIN accounts a ON a.id = i.accepted_by
        JOIN memberships m ON m.id = i.membership_id
        WHERE i.secret_hash = $1 AND i.form_hash = $2
            AND lower(a.username) = lower($3) AND lower(a.email) = lower($4)"#,
        digest(&input.secret),
        digest(&input.form),
        input.username,
        input.email,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::InvitationUsed)?;
    let app = accounts::app(input.app_proof.as_deref())?;
    let place = KNOWN.enter()?;
    let attempt = accounts::reserve(db, NAMES_FOR_AN_INVITATION, &made.id).await?;
    let hash = made.password_hash;
    let checked = place.matches(Some(hash.clone()), input.password).await;
    drop(place);
    attempt.settle(db, checked, Failure::InvitationUsed).await?;
    let token = accounts::begin(db.pool()?, made.account, &hash, current, device, app).await?;
    let actor = AccountContext {
        instance_id: input.instance_id,
        account_id: made.account.to_string(),
    };
    let secret = input.secret;
    let joined = accept(db, &AcceptInvitation { actor, secret }, &token).await?;
    Ok(Welcome { token, joined })
}

#[cfg(test)]
mod tests {
    use super::{MOST_OPEN, There, decide, may_invite};
    use crate::platform::{Failure, Role};
    use uuid::Uuid;

    const ONE: Uuid = Uuid::from_u128(1);
    const FREE: There = There {
        earlier: None,
        secret: false,
        ended: false,
        open: MOST_OPEN - 1,
    };

    #[test]
    fn someone_invites_only_for_roles_they_manage() {
        let may = |actor| {
            [Role::Owner, Role::Admin, Role::Editor, Role::Viewer]
                .into_iter()
                .filter(move |role| may_invite(actor, *role).is_ok())
                .collect::<Vec<_>>()
        };
        assert_eq!(may(Role::Owner), [Role::Admin, Role::Editor, Role::Viewer]);
        assert_eq!(may(Role::Admin), [Role::Editor, Role::Viewer]);
        assert_eq!(may(Role::Editor), []);
        assert_eq!(may(Role::Viewer), []);
    }

    #[test]
    fn a_retry_finds_what_it_made_whatever_happened_since() {
        let mut there = There {
            earlier: Some((ONE, true)),
            secret: true,
            ended: true,
            open: MOST_OPEN,
        };
        assert_eq!(decide(&there), Ok(Some(ONE)));
        there.earlier = Some((ONE, false));
        assert_eq!(decide(&there), Err(Failure::OperationReused));
    }

    #[test]
    fn a_new_invitation_needs_its_own_secret_a_live_predecessor_and_room() {
        assert_eq!(decide(&FREE), Ok(None));
        let secret = There {
            secret: true,
            ..FREE
        };
        assert_eq!(decide(&secret), Err(Failure::OperationReused));
        let ended = There {
            ended: true,
            ..FREE
        };
        assert_eq!(decide(&ended), Err(Failure::AccessChanged));
        let full = There {
            open: MOST_OPEN,
            ..FREE
        };
        assert_eq!(decide(&full), Err(Failure::InvitationLimit));
    }
}
