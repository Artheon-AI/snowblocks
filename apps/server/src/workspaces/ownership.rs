//! Hand over a workspace, leave it or delete it, see `migrations/021_handing_over.sql`.
use serde::Deserialize;
use utoipa::ToSchema;

use crate::{
    accounts::digest,
    instance::Instance,
    sessions::Failure,
    workspaces::{Role, WorkspaceContext, valid_operation},
};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct TransferOwnership {
    workspace: WorkspaceContext,
    /// Repeat it to ask again after a lost answer.
    operation_id: String,
    /// The member who becomes the Owner. The person asking becomes an Admin.
    membership_id: String,
    /// The role shown when the person chose them.
    from: Role,
}

/// Leave a workspace, or delete it for everyone.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EndWorkspace {
    workspace: WorkspaceContext,
    /// Repeat it to ask again after a lost answer, also without access by then.
    operation_id: String,
}

pub(crate) async fn transfer(
    instance: &Instance,
    input: TransferOwnership,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let TransferOwnership {
        workspace,
        operation_id,
        membership_id,
        from,
    } = input;
    let to = Some((membership_id.as_str(), from));
    let workspace = workspace.at(destination)?;
    settle(instance, &workspace, token, &operation_id, "transfer", to).await
}

pub(crate) async fn leave(
    instance: &Instance,
    input: EndWorkspace,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    settle(
        instance,
        &workspace,
        token,
        &input.operation_id,
        "leave",
        None,
    )
    .await
}

pub(crate) async fn delete(
    instance: &Instance,
    input: EndWorkspace,
    token: &str,
    destination: &str,
) -> Result<(), Failure> {
    let workspace = input.workspace.at(destination)?;
    settle(
        instance,
        &workspace,
        token,
        &input.operation_id,
        "delete",
        None,
    )
    .await
}

async fn settle(
    instance: &Instance,
    workspace: &WorkspaceContext,
    token: &str,
    operation: &str,
    act: &str,
    to: Option<(&str, Role)>,
) -> Result<(), Failure> {
    if !valid_operation(operation) {
        return Err(Failure::InvalidRequest);
    }
    let row = instance
        .db()
        .query_one(
            "SELECT hand_over($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            &[
                &digest(token),
                &workspace.actor.instance_id,
                &workspace.actor.account_id,
                &workspace.workspace_id,
                &workspace.membership_id,
                &operation,
                &act,
                &to.map(|(member, _)| member),
                &to.map(|(_, from)| from.name()),
            ],
        )
        .await
        .map_err(|_| Failure::Unavailable)?;
    match row.get(0) {
        "ok" => Ok(()),
        "unauthorized" => Err(Failure::Unauthorized),
        "forbidden" => Err(Failure::Forbidden),
        "changed" => Err(Failure::AccessChanged),
        "owner" => Err(Failure::OwnerMustTransfer),
        "reused" => Err(Failure::OperationReused),
        _ => Err(Failure::Unavailable),
    }
}
