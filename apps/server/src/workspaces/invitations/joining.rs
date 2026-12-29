//! What whoever has the link of an invitation does with it: look where it leads, and join with the
//! account they have or with a new one.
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

use super::State;
use crate::accounts::{
    self, KNOWN, NAMES_FOR_AN_INVITATION, Named, valid_email, valid_password, valid_username,
};
use crate::platform::{AccountContext, Database, Failure, Role, Write, digest, is_secret};
use crate::workspaces::directory::Workspace;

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
