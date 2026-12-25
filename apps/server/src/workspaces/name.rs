//! The name of a workspace, which the Owner and Admins can change. It has a place in the
//! history, so everyone hears of it like of a block.
use serde::Deserialize;
use serde_json::json;
use utoipa::ToSchema;

use crate::blocks::{BlockChange, Effect, Point, WorkspaceName, few, points};
use crate::platform::{
    Change, Database, Failure, Operation, Role, Taken, Turn, WorkspaceContext, stored_name,
    valid_operation,
};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RenameWorkspace {
    workspace: WorkspaceContext,
    /// Chosen by the client for this one change and repeated on every retry.
    operation_id: String,
    /// Every point that what the person saw relies on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    seen: Vec<Point>,
    /// The version of the name the person saw. A newer one is never overwritten.
    version: i64,
    name: String,
}

/// Whether the new name may replace the saved one. Two people who want the same name agree.
fn replaces(saved: &WorkspaceName, version: i64, name: &str) -> Result<(), Failure> {
    let agreed = saved.version == version || saved.name == name;
    agreed.then_some(()).ok_or(Failure::NameChanged)
}

/// Save the new name, or find what this operation did before.
pub(crate) async fn rename(
    db: &Database,
    input: RenameWorkspace,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let workspace = input.workspace.at(route)?;
    let (id, version) = (input.operation_id, input.version);
    let name = match stored_name(&input.name) {
        Ok(name) if valid_operation(&id) => name,
        refused => {
            // An invalid name must not mask an ended session or a lost role.
            workspace.allows(db, token, Role::manages).await?;
            return Err(refused.err().unwrap_or(Failure::InvalidRequest));
        }
    };
    let operation = Operation {
        id: &id,
        request: &json!({ "rename": { "version": version, "name": name } }),
        outline: None,
        seen: &points(&input.seen),
        version,
    };
    let recorded = match Turn::take_for(db, &workspace, token, Role::manages, &operation).await? {
        // The request is the same, so it saved this very name.
        Taken::Repeated(_, recorded) => recorded,
        Taken::New(mut turn) => {
            let (workspace, next) = (turn.workspace, turn.next);
            let saved = sqlx::query_as!(
                WorkspaceName,
                "SELECT name, named_at AS version FROM workspaces WHERE id = $1",
                workspace,
            )
            .fetch_one(turn.db())
            .await?;
            replaces(&saved, version, &name)?;
            sqlx::query!(
                "UPDATE workspaces SET name = $2, named_at = $3 WHERE id = $1",
                workspace,
                name,
                next,
            )
            .execute(turn.db())
            .await?;
            turn.record(&operation, Change::Named(&name)).await?
        }
    };
    let version = recorded.position;
    Ok(BlockChange {
        position: recorded.position,
        mark: recorded.mark.to_string(),
        operation_id: id,
        effect: Effect::Workspace(WorkspaceName { name, version }),
    })
}

#[cfg(test)]
mod tests {
    use super::{Failure, WorkspaceName, replaces};

    #[test]
    fn a_name_that_the_person_has_not_seen_is_never_replaced() {
        let saved = WorkspaceName {
            name: "North".to_owned(),
            version: 7,
        };
        assert_eq!(replaces(&saved, 7, "South"), Ok(()));
        assert_eq!(replaces(&saved, 3, "South"), Err(Failure::NameChanged));
        assert_eq!(replaces(&saved, 0, "South"), Err(Failure::NameChanged));
        // Two people had the same idea.
        assert_eq!(replaces(&saved, 3, "North"), Ok(()));
    }
}
