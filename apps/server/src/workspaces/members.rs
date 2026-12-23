//! Who belongs to one workspace, and which of them the Owner and Admins manage.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::platform::{Database, Failure, Instance, Role, Turn, WorkspaceContext, digest, id};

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
    db: &Database,
    input: ChangeRole,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    let roles = Some((input.from, input.to));
    manage(db, &workspace, token, &input.membership_id, roles).await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveMember {
    workspace: WorkspaceContext,
    /// The member to remove, not the person asking.
    membership_id: String,
}

pub(crate) async fn remove(
    db: &Database,
    input: RemoveMember,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    manage(db, &workspace, token, &input.membership_id, None).await
}

/// What to do about someone's membership.
#[derive(Debug, PartialEq, Eq)]
enum Decision {
    Remove,
    Give(Role),
    /// They have that role. It is a retry after a lost reply.
    Nothing,
}

/// `held` is the role the member has now. `roles` are the one the person saw and the one they
/// chose, or nothing to remove the member.
fn decide(actor: Role, held: Role, roles: Option<(Role, Role)>) -> Result<Decision, Failure> {
    let allowed = actor.assignable(held);
    match roles {
        _ if allowed.is_empty() => Err(Failure::Forbidden),
        None => Ok(Decision::Remove),
        Some((_, to)) if !allowed.contains(&to) => Err(Failure::Forbidden),
        Some((_, to)) if to == held => Ok(Decision::Nothing),
        Some((from, _)) if from != held => Err(Failure::AccessChanged),
        Some((_, to)) => Ok(Decision::Give(to)),
    }
}

async fn manage(
    db: &Database,
    workspace: &WorkspaceContext,
    token: &str,
    target: &str,
    roles: Option<(Role, Role)>,
) -> Result<(), Failure> {
    let mut turn = Turn::take(db, workspace, token, Role::manages).await?;
    let target = id(target);
    let held = sqlx::query_scalar!(
        r#"SELECT role AS "role: Role" FROM memberships
        WHERE id = $1 AND workspace_id = $2 FOR UPDATE"#,
        target,
        turn.workspace,
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::AccessChanged)?;
    match decide(turn.role, held, roles)? {
        Decision::Nothing => return Ok(()),
        Decision::Remove => {
            sqlx::query!("DELETE FROM memberships WHERE id = $1", target)
                .execute(turn.db())
                .await?;
        }
        Decision::Give(role) => {
            sqlx::query!(
                "UPDATE memberships SET role = $2 WHERE id = $1",
                target,
                role as Role,
            )
            .execute(turn.db())
            .await?;
        }
    }
    turn.commit().await
}

#[cfg(test)]
mod tests {
    use super::{Decision, Role, decide};
    use crate::platform::Failure;
    use Role::{Admin, Editor, Owner, Viewer};

    const EVERYONE: [Role; 4] = [Owner, Admin, Editor, Viewer];

    #[test]
    fn an_owner_gives_any_role_but_their_own_to_anyone_else() {
        for held in [Admin, Editor, Viewer] {
            assert_eq!(Owner.assignable(held), [Admin, Editor, Viewer]);
        }
        assert_eq!(Owner.assignable(Owner), []);
    }

    #[test]
    fn an_admin_manages_only_editors_and_viewers() {
        for held in [Editor, Viewer] {
            assert_eq!(Admin.assignable(held), [Editor, Viewer]);
        }
        for held in [Owner, Admin] {
            assert_eq!(Admin.assignable(held), []);
        }
    }

    #[test]
    fn editors_and_viewers_manage_nobody() {
        for actor in [Editor, Viewer] {
            assert!(!actor.manages());
            for held in EVERYONE {
                assert_eq!(actor.assignable(held), []);
                assert_eq!(decide(actor, held, None), Err(Failure::Forbidden));
            }
        }
    }

    #[test]
    fn whoever_can_give_no_role_cannot_remove_either() {
        assert_eq!(decide(Admin, Owner, None), Err(Failure::Forbidden));
        assert_eq!(decide(Admin, Admin, None), Err(Failure::Forbidden));
        assert_eq!(decide(Owner, Owner, None), Err(Failure::Forbidden));
        assert_eq!(decide(Admin, Viewer, None), Ok(Decision::Remove));
        assert_eq!(decide(Owner, Admin, None), Ok(Decision::Remove));
    }

    #[test]
    fn a_role_changes_only_from_the_one_that_was_seen() {
        let change = |held, from, to| decide(Owner, held, Some((from, to)));
        assert_eq!(change(Editor, Editor, Viewer), Ok(Decision::Give(Viewer)));
        assert_eq!(change(Admin, Editor, Viewer), Err(Failure::AccessChanged));
        // The first request did it, and its reply was lost.
        assert_eq!(change(Viewer, Editor, Viewer), Ok(Decision::Nothing));
        // A role nobody may give is refused, whatever was seen.
        assert_eq!(change(Admin, Editor, Owner), Err(Failure::Forbidden));
    }
}
