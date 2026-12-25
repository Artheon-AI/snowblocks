//! The picture that a person or a workspace has. There is one of each at most, and only those who
//! may see whom it is of can load it.
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::reading::Picture;
use crate::accounts::{AccountTurn, person};
use crate::platform::{
    AccountContext, Database, Failure, Role, Turn, WorkspaceContext, digest, id,
};

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SetPhoto {
    pub actor: AccountContext,
    /// The ID of the photo that this replaces, as the person saw it, or nothing if there was none.
    pub from: Option<String>,
    /// A PNG, JPEG or WebP image of up to 5 MB, in Base64.
    pub image: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemovePhoto {
    pub(super) actor: AccountContext,
    /// The ID of the photo to remove, as the person saw it.
    pub(super) from: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SetWorkspacePicture {
    pub workspace: WorkspaceContext,
    /// The ID of the picture that this replaces, as the person saw it, or nothing if there was
    /// none.
    pub from: Option<String>,
    /// A PNG, JPEG or WebP image of up to 5 MB, in Base64.
    pub image: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveWorkspacePicture {
    pub(super) workspace: WorkspaceContext,
    /// The ID of the picture to remove, as the person saw it.
    pub(super) from: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct LoadedPicture {
    /// Its media type, image/jpeg or image/png.
    #[serde(rename = "type")]
    pub(super) kind: String,
    /// The image in Base64.
    pub(super) image: String,
}

/// Whose picture it is.
#[derive(Clone, Copy)]
enum Of {
    Person(Uuid),
    Workspace(Uuid),
}

impl Of {
    const fn ids(self) -> (Option<Uuid>, Option<Uuid>) {
        match self {
            Self::Person(account) => (Some(account), None),
            Self::Workspace(workspace) => (None, Some(workspace)),
        }
    }
}

/// Everyone who sees the person sees it from now on. Without a picture the person has none any more.
/// Repeating either changes nothing more.
pub(crate) async fn set_photo(
    db: &Database,
    actor: &AccountContext,
    from: Option<&str>,
    picture: Option<&Picture>,
    token: &str,
) -> Result<(), Failure> {
    let (mut turn, _) = AccountTurn::take(db, actor, token).await?;
    let of = Of::Person(turn.account);
    if replace(turn.db(), of, from, picture).await? {
        turn.commit().await?;
    }
    Ok(())
}

/// The same for a workspace, for its Owner and Admins.
pub(crate) async fn set_workspace_picture(
    db: &Database,
    workspace: &WorkspaceContext,
    from: Option<&str>,
    picture: Option<&Picture>,
    token: &str,
) -> Result<(), Failure> {
    let mut turn = Turn::take(db, workspace, token, Role::manages).await?;
    let of = Of::Workspace(turn.workspace);
    if replace(turn.db(), of, from, picture).await? {
        turn.commit().await?;
    }
    Ok(())
}

/// Says whether anything changed. Whoever calls this holds the person or the workspace.
async fn replace(
    db: &mut PgConnection,
    of: Of,
    from: Option<&str>,
    picture: Option<&Picture>,
) -> Result<bool, Failure> {
    let (account, workspace) = of.ids();
    let bytes = picture.map(|picture| &*picture.bytes);
    let saved = sqlx::query!(
        r#"SELECT id, image = $3 AS same FROM pictures
        WHERE account_id = $1 OR workspace_id = $2"#,
        account,
        workspace,
        bytes,
    )
    .fetch_optional(&mut *db)
    .await?;
    let settled = match &saved {
        Some(saved) => saved.same == Some(true),
        None => picture.is_none(),
    };
    if settled {
        // It is a retry after a lost reply. The same file always becomes the same picture.
        return Ok(false);
    }
    if saved.map(|saved| saved.id) != from.map(|from| id(from).unwrap_or_default()) {
        // A late retry would take back what someone chose after it.
        return Err(Failure::PictureChanged);
    }
    sqlx::query!(
        "DELETE FROM pictures WHERE account_id = $1 OR workspace_id = $2",
        account,
        workspace,
    )
    .execute(&mut *db)
    .await?;
    if let Some(picture) = picture {
        sqlx::query!(
            "INSERT INTO pictures (account_id, workspace_id, kind, image) VALUES ($1, $2, $3, $4)",
            account,
            workspace,
            picture.kind,
            &picture.bytes,
        )
        .execute(db)
        .await?;
    }
    Ok(true)
}

/// Who may load a picture is decided every time, so a known ID is worth nothing after the access
/// ended. One that nobody has and one that someone may not see are the same to them.
pub(crate) async fn load(
    db: &Database,
    actor: &AccountContext,
    picture: &str,
    token: &str,
) -> Result<(String, Vec<u8>), Failure> {
    let row = sqlx::query!(
        r#"SELECT p.kind AS "kind?", p.image AS "image?"
        FROM active_session($1,$2,$3) actor
        LEFT JOIN pictures p ON p.id = $4 AND (p.account_id = actor.account_id
            OR EXISTS (SELECT FROM memberships m WHERE m.account_id = actor.account_id
                AND (m.workspace_id = p.workspace_id
                    -- Only these see who is in the team.
                    OR m.role IN ('owner', 'admin') AND EXISTS (SELECT FROM memberships other
                        WHERE other.workspace_id = m.workspace_id
                            AND other.account_id = p.account_id))))"#,
        digest(token),
        actor.instance_id,
        actor.account_id,
        id(picture),
    )
    .fetch_optional(db.pool()?)
    .await?
    .ok_or(Failure::Unauthorized)?;
    row.kind.zip(row.image).ok_or(Failure::PictureUnavailable)
}

/// Whether the person may set their photo at all, before anyone looks into the file.
pub(crate) async fn may_set_photo(
    db: &Database,
    actor: &AccountContext,
    token: &str,
) -> Result<(), Failure> {
    person(db, actor, token).await.map(drop)
}
