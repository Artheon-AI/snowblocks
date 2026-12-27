//! Who asks, for which workspace, and what they may do there.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::db::Database;
use super::failure::Failure;
use super::input::digest;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AccountContext {
    pub instance_id: String,
    pub account_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Role {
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

    /// Whether they add and change records.
    pub(crate) const fn edits(self) -> bool {
        !matches!(self, Self::Viewer)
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
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct WorkspaceContext {
    pub actor: AccountContext,
    pub workspace_id: String,
    pub membership_id: String,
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
}
