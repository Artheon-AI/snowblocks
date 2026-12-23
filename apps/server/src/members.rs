//! Who belongs to one workspace, and which of them the Owner and Admins manage.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    accounts::digest,
    instance::Instance,
    sessions::Failure,
    workspaces::{Role, WorkspaceContext},
};

/// Someone else had a hand in the password of a member. Those who answer for the workspace
/// see that for a month, because it could have let another person in.
#[derive(Serialize, ToSchema)]
pub(crate) struct MemberReset {
    /// The instance administrator who made the link, or nobody if the operator of the host
    /// did it there.
    by: Option<String>,
    at: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Member {
    membership_id: String,
    username: String,
    role: Role,
    /// The person asking.
    current: bool,
    /// Roles the person asking may give this member. Empty means they can
    /// neither change this member's role nor remove them.
    assignable_roles: Vec<Role>,
    password_reset: Option<MemberReset>,
}

pub(crate) async fn list(
    instance: &Instance,
    input: WorkspaceContext,
    token: &str,
) -> Result<Vec<Member>, Failure> {
    let rows = instance
        .db()
        .query(
            "SELECT m.id::text, a.username, m.role, m.id = actor.membership_id,
                    assignable_roles(actor.role, m.role), maker.username,
                    to_char(v.at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')
             FROM active_membership($1,$2,$3,$4,$5) actor
             LEFT JOIN memberships m ON m.workspace_id = actor.workspace_id
                AND actor.role IN ('owner', 'admin')
             LEFT JOIN accounts a ON a.id = m.account_id
             LEFT JOIN LATERAL (SELECT o.by, o.at FROM account_events o
                WHERE o.account_id = a.id AND o.at > now() - interval '30 days'
                    AND (o.what = 'password_recovered'
                        OR (o.what = 'password_reset' AND o.by IS NOT NULL))
                ORDER BY o.id DESC LIMIT 1) v ON true
             LEFT JOIN accounts maker ON maker.id = v.by
             ORDER BY array_position(ARRAY['owner','admin','editor','viewer'], m.role),
                lower(a.username)",
            &[
                &digest(token),
                &input.actor.instance_id,
                &input.actor.account_id,
                &input.workspace_id,
                &input.membership_id,
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    let first = rows.first().ok_or(Failure::Unauthorized)?;
    if first.get::<_, Option<&str>>(0).is_none() {
        return Err(Failure::Forbidden);
    }
    rows.iter()
        .map(|row| {
            Ok(Member {
                membership_id: row.get(0),
                username: row.get(1),
                role: Role::read(row.get(2))?,
                current: row.get(3),
                assignable_roles: row
                    .get::<_, Vec<&str>>(4)
                    .into_iter()
                    .map(Role::read)
                    .collect::<Result<_, _>>()?,
                password_reset: row
                    .get::<_, Option<String>>(6)
                    .map(|at| MemberReset { by: row.get(5), at }),
            })
        })
        .collect()
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeRole {
    workspace: WorkspaceContext,
    /// The member to change, not the person asking.
    membership_id: String,
    /// The role shown when the person chose another one.
    from: Role,
    to: Role,
}

pub(crate) async fn change_role(
    instance: &Instance,
    input: ChangeRole,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    let roles = Some((input.from, input.to));
    manage(instance, &workspace, token, &input.membership_id, roles).await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveMember {
    workspace: WorkspaceContext,
    /// The member to remove, not the person asking.
    membership_id: String,
}

pub(crate) async fn remove(
    instance: &Instance,
    input: RemoveMember,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    manage(instance, &workspace, token, &input.membership_id, None).await
}

async fn manage(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    target: &str,
    roles: Option<(Role, Role)>,
) -> Result<(), Failure> {
    let row = instance
        .db()
        .query_one(
            "SELECT manage_member($1,$2,$3,$4,$5,$6,$7,$8)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &target,
                &roles.map(|(from, _)| from.name()),
                &roles.map(|(_, to)| to.name()),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "ok" => Ok(()),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "changed" => Err(Failure::AccessChanged),
        _ => Err(Failure::Unavailable),
    }
}
