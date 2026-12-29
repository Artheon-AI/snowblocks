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
//! What managers do is here, and what whoever has a link does is in `invitations/joining.rs`.
mod joining;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::accounts::Named;
use crate::platform::{
    Database, Failure, Role, Turn, WorkspaceContext, digest, id, is_secret, valid_operation,
};

pub use self::joining::{AcceptInvitation, JoinWithInvitation, Joined};
pub(crate) use self::joining::{
    InvitationPreview, PreviewInvitation, Welcome, accept, join, preview,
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
