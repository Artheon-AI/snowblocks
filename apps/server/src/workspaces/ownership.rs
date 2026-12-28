//! Hand over a workspace, leave it or delete it.
//!
//! One Owner. `memberships.owned_workspace` is unique, so there is never a second one, and
//! `workspaces.requires_owner` needs one at every commit. Whatever this file or anyone at the
//! database gets wrong, PostgreSQL refuses to save it.
//!
//! All three take a turn like every other change to a team, so each decides about what the one
//! before it left. What was done stays in `settled_requests`, for a person who asks again
//! because the answer got lost. After leaving or deleting they have no membership that could
//! tell them, so it belongs to the account and outlives the workspace.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::platform::{
    Database, Failure, Role, Turn, WorkspaceContext, digest, id, valid_operation,
};

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TransferOwnership {
    pub workspace: WorkspaceContext,
    /// Repeat it to ask again after a lost answer.
    pub operation_id: String,
    /// The member who becomes the Owner. The person asking becomes an Admin.
    pub membership_id: String,
    /// The role shown when the person chose them.
    pub from: Role,
}

/// Leave a workspace, or delete it for everyone.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EndWorkspace {
    pub workspace: WorkspaceContext,
    /// Repeat it to ask again after a lost answer, also without access by then.
    pub operation_id: String,
}

pub(crate) async fn transfer(
    db: &Database,
    input: TransferOwnership,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let act = Act::Transfer {
        to: &input.membership_id,
        from: input.from,
    };
    let workspace = input.workspace.at(destination)?;
    settle(db, &workspace, token, &input.operation_id, act).await
}

pub(crate) async fn leave(
    db: &Database,
    input: EndWorkspace,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    settle(db, &workspace, token, &input.operation_id, Act::Leave).await
}

pub(crate) async fn delete(
    db: &Database,
    input: EndWorkspace,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    settle(db, &workspace, token, &input.operation_id, Act::Delete).await
}

#[derive(Clone, Copy)]
enum Act<'a> {
    /// `from` is the role that the next Owner had when the person chose them.
    Transfer {
        to: &'a str,
        from: Role,
    },
    Leave,
    Delete,
}

impl Act<'_> {
    /// Recognises the same request, and says neither which workspace it was about nor who else
    /// was there.
    fn digest(self, workspace: &WorkspaceContext) -> Vec<u8> {
        let (at, by) = (&workspace.workspace_id, &workspace.membership_id);
        digest(&match self {
            Self::Transfer { to, from } => format!("transfer/{at}/{by}/{to}/{}", from.name()),
            Self::Leave => format!("leave/{at}/{by}"),
            Self::Delete => format!("delete/{at}/{by}"),
        })
    }

    /// Whether someone with this role may do it.
    const fn allowed(self, role: Role) -> Result<(), Failure> {
        match (self, role) {
            (Self::Leave, Role::Owner) => Err(Failure::OwnerMustTransfer),
            (Self::Leave, _) | (_, Role::Owner) => Ok(()),
            _ => Err(Failure::Forbidden),
        }
    }
}

async fn settle(
    db: &Database,
    workspace: &WorkspaceContext,
    token: &str,
    operation: &str,
    act: Act<'_>,
) -> Result<(), Failure> {
    if !valid_operation(operation) {
        return Err(Failure::InvalidRequest);
    }
    let asked = act.digest(workspace);
    // Any member, because the first request may have ended the role that it needed.
    let mut turn = match Turn::take(db, workspace, token, |_| true).await {
        Ok(turn) => turn,
        // It may also have ended the membership.
        Err(Failure::Forbidden) => return ended(db, workspace, token, operation, &asked).await,
        Err(failure) => return Err(failure),
    };
    let earlier = sqlx::query_scalar!(
        r#"SELECT request = $3 AS "same!" FROM settled_requests
        WHERE account_id = $1 AND operation_id = $2"#,
        turn.account,
        operation,
        asked,
    )
    .fetch_optional(turn.db())
    .await?;
    if let Some(same) = earlier {
        return repeated(same);
    }
    act.allowed(turn.role)?;
    let (workspace, membership) = (turn.workspace, turn.membership);
    match act {
        Act::Transfer { to, from } => hand_over(&mut turn, id(to), from).await?,
        Act::Leave => {
            sqlx::query!("DELETE FROM memberships WHERE id = $1", membership)
                .execute(turn.db())
                .await?;
        }
        Act::Delete => {
            turn.extend().await?;
            sqlx::query!("DELETE FROM workspaces WHERE id = $1", workspace)
                .execute(turn.db())
                .await?;
        }
    }
    let settled = sqlx::query!(
        "INSERT INTO settled_requests (account_id, operation_id, request) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING",
        turn.account,
        operation,
        asked,
    )
    .execute(turn.db())
    .await?;
    if settled.rows_affected() == 0 {
        // The same person used the ID in another workspace at the same moment.
        return Err(Failure::OperationReused);
    }
    turn.commit().await
}

const fn repeated(same: bool) -> Result<(), Failure> {
    if same {
        Ok(())
    } else {
        Err(Failure::OperationReused)
    }
}

/// The answer for someone who is signed in and no member: what they did, if they did it.
async fn ended(
    db: &Database,
    workspace: &WorkspaceContext,
    token: &str,
    operation: &str,
    asked: &[u8],
) -> Result<(), Failure> {
    let same = sqlx::query_scalar!(
        r#"SELECT settled.request = $5 AS "same?"
        FROM active_session($1,$2,$3) actor
        LEFT JOIN settled_requests settled
            ON settled.account_id = actor.account_id AND settled.operation_id = $4"#,
        digest(token),
        workspace.actor.instance_id,
        workspace.actor.account_id,
        operation,
        asked,
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    repeated(same.ok_or(Failure::Forbidden)?)
}

/// Make someone else the Owner, and the Owner an Admin.
async fn hand_over(turn: &mut Turn, to: Option<Uuid>, from: Role) -> Result<(), Failure> {
    let (workspace, owner) = (turn.workspace, turn.membership);
    let held = sqlx::query_scalar!(
        r#"SELECT role AS "role: Role" FROM memberships
        WHERE id = $1 AND workspace_id = $2 AND id <> $3 FOR UPDATE"#,
        to,
        workspace,
        owner,
    )
    .fetch_optional(turn.db())
    .await?;
    if held != Some(from) {
        return Err(Failure::AccessChanged);
    }
    // In this order, because there is no moment with two.
    for (member, role) in [(Some(owner), Role::Admin), (to, Role::Owner)] {
        sqlx::query!(
            "UPDATE memberships SET role = $2 WHERE id = $1",
            member,
            role as Role,
        )
        .execute(turn.db())
        .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{Act, Role};
    use crate::platform::Failure;

    #[test]
    fn only_the_owner_hands_over_or_deletes_and_only_the_owner_has_to_stay() {
        let transfer = Act::Transfer {
            to: "someone",
            from: Role::Admin,
        };
        for act in [transfer, Act::Delete] {
            assert_eq!(act.allowed(Role::Owner), Ok(()));
            for role in [Role::Admin, Role::Editor, Role::Viewer] {
                assert_eq!(act.allowed(role), Err(Failure::Forbidden));
            }
        }
        assert_eq!(
            Act::Leave.allowed(Role::Owner),
            Err(Failure::OwnerMustTransfer)
        );
        for role in [Role::Admin, Role::Editor, Role::Viewer] {
            assert_eq!(Act::Leave.allowed(role), Ok(()));
        }
    }
}
