//! Who asks, for which workspace, and what they may do there.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::db::{Database, Instance};
use super::failure::Failure;
use super::input::digest;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AccountContext {
    pub(crate) instance_id: String,
    pub(crate) account_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum Role {
    Owner,
    Admin,
    Editor,
    Viewer,
}

impl Role {
    /// Whether they manage the team and the blocks.
    pub(crate) const fn manages(self) -> bool {
        matches!(self, Self::Owner | Self::Admin)
    }

    /// The roles they may give someone who has the role `target`. Whoever can give a member no
    /// role cannot remove them either, which protects the Owner from everyone. PostgreSQL has
    /// the same rule in `assignable_roles`, for reads.
    pub(crate) const fn assignable(self, target: Self) -> &'static [Self] {
        match (self, target) {
            (Self::Owner, Self::Admin | Self::Editor | Self::Viewer) => {
                &[Self::Admin, Self::Editor, Self::Viewer]
            }
            (Self::Admin, Self::Editor | Self::Viewer) => &[Self::Editor, Self::Viewer],
            _ => &[],
        }
    }

    pub(crate) fn read(value: &str) -> Result<Self, Failure> {
        Ok(match value {
            "owner" => Self::Owner,
            "admin" => Self::Admin,
            "editor" => Self::Editor,
            "viewer" => Self::Viewer,
            _ => return Err(Failure::Unavailable),
        })
    }

    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Editor => "editor",
            Self::Viewer => "viewer",
        }
    }
}

/// Where an operation applies. Every workspace operation carries it, so a
/// request prepared during an earlier membership is refused after rejoining.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct WorkspaceContext {
    pub(crate) actor: AccountContext,
    pub(crate) workspace_id: String,
    pub(crate) membership_id: String,
}

impl WorkspaceContext {
    /// Refuse a body addressed to a different workspace than its route.
    pub(crate) fn at(self, destination: &str) -> Result<Self, Failure> {
        if self.workspace_id == destination {
            Ok(self)
        } else {
            Err(Failure::InvalidRequest)
        }
    }

    /// Refuse whoever may not do this, without a turn. For a request that is invalid anyway,
    /// so that this does not mask an ended session or a lost role.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "blocks and invitations still use the old driver")
    )]
    pub(crate) async fn allows(
        &self,
        db: &Database,
        token: &str,
        who: fn(Role) -> bool,
    ) -> Result<(), Failure> {
        let role = sqlx::query_scalar!(
            r#"SELECT role AS "role: Role" FROM active_membership($1,$2,$3,$4,$5)"#,
            digest(token),
            self.actor.instance_id,
            self.actor.account_id,
            self.workspace_id,
            self.membership_id,
        )
        .fetch_optional(db.pool()?)
        .await?
        .ok_or(Failure::Unauthorized)?;
        role.filter(|role| who(*role))
            .map(drop)
            .ok_or(Failure::Forbidden)
    }

    /// Refuse anyone but the Owner and Admins. A write checks again under lock.
    pub(crate) async fn manager(&self, instance: &Instance, token: &str) -> Result<(), Failure> {
        match &*self.role(instance, token).await? {
            "owner" | "admin" => Ok(()),
            _ => Err(Failure::Forbidden),
        }
    }

    /// Refuse anyone who is no member. A write checks again under lock.
    pub(crate) async fn member(&self, instance: &Instance, token: &str) -> Result<(), Failure> {
        self.role(instance, token).await.map(drop)
    }

    async fn role(&self, instance: &Instance, token: &str) -> Result<String, Failure> {
        instance
            .db()
            .query_opt(
                "SELECT role FROM active_membership($1,$2,$3,$4,$5)",
                &[
                    &digest(token),
                    &self.actor.instance_id,
                    &self.actor.account_id,
                    &self.workspace_id,
                    &self.membership_id,
                ],
            )
            .await
            .map_err(|_| Failure::Unavailable)?
            .ok_or(Failure::Unauthorized)?
            .get::<_, Option<_>>(0)
            .ok_or(Failure::Forbidden)
    }
}
