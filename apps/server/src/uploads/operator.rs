//! An operator with the private database socket can choose a replacement folder.
//! The HTTP server has no route to this command.
use std::fs::File;
use std::io::{self, IsTerminal, Write as _};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

use anyhow::{Context, Result, bail, ensure};
use uuid::Uuid;

use super::dir;
use super::folder::{self, FileProblem};
use crate::ServerConfig;
use crate::platform::{Database, Write, operator};

/// Adopt an existing folder after showing what is missing. Never remove any content.
///
/// # Errors
/// Refuses without deliberate confirmation, or if the folder changes while asking.
pub async fn go_on_without_files(config: &ServerConfig, confirmed: bool) -> Result<String> {
    let path = config
        .files
        .as_deref()
        .context("Set SNOWBLOCKS_FILES to the folder of files first.")?;
    let socket = config
        .database_socket
        .as_deref()
        .context("Give the server its database socket.")?;
    let db = operator(&socket.into()).await?;
    choose(&db, path, |message| {
        if confirmed {
            return Ok(());
        }
        let mut out = io::stderr();
        ensure!(io::stdin().is_terminal() && out.is_terminal(),
            "{message} Nothing was changed. To use this folder, run this again with --confirm go-on.");
        write!(out, "{message}\nType go-on to use this folder, or press Enter to leave it alone: ")?;
        out.flush()?;
        let mut line = String::new();
        io::stdin().read_line(&mut line)?;
        ensure!(line.trim() == "go-on", "Nothing was changed.");
        Ok(())
    })
    .await
}

fn missing(root: &File, workspace: Uuid, id: Uuid, size: i64) -> io::Result<bool> {
    let opened =
        dir::workspace(root, workspace).and_then(|dir| dir::regular(&dir, &id.to_string()));
    match opened {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(true),
        other => Ok(i64::try_from(other?.metadata()?.len()) != Ok(size)),
    }
}

pub(crate) async fn choose(
    db: &Database,
    path: &Path,
    confirm: impl FnOnce(&str) -> Result<()>,
) -> Result<String> {
    let instance = db.id().context("The database is unavailable.")?;
    let root = dir::root(path).with_context(|| {
        format!(
            "Check the mount and permissions of {}. To start over, make an empty private folder there first.",
            path.display()
        )
    })?;
    let Err(why) = folder::identity(&root, instance) else {
        return Ok(format!(
            "{} already belongs to this instance. Nothing was changed.",
            path.display()
        ));
    };
    if folder::writable(&root).is_err() || why == FileProblem::Missing {
        bail!(
            "Check the mount and give Snowblocks read and write access to {}.",
            path.display()
        );
    }
    let stamp = || -> io::Result<_> {
        let info = root.metadata()?;
        Ok((info.dev(), info.ino(), info.mtime(), info.mtime_nsec()))
    };
    let before = stamp()?;
    let entries = folder::count(&root)?;
    let named = sqlx::query!(
        "SELECT f.workspace_id, f.content_id, c.size FROM files f
        JOIN file_contents c ON (c.workspace_id,c.id)=(f.workspace_id,f.content_id)"
    )
    .fetch_all(db.pool().ok().context("The database is unavailable.")?)
    .await?;
    let mut lost = 0;
    for row in &named {
        if missing(&root, row.workspace_id, row.content_id, row.size)? {
            lost += 1;
        }
    }
    let warning = match why {
        FileProblem::Foreign => {
            "This folder belongs to another instance. Using it here takes it away from that instance. "
        }
        FileProblem::Invalid => {
            "The mark is unreadable. This folder may belong to another instance. "
        }
        _ => "",
    };
    let message = format!(
        "{warning}Folder {}. Entries here: {entries}. Files named by the database: {}. Missing here: {lost}. Check the mount and backups first. Missing files will keep their records. Unrecognized contents can be removed after 15 days.",
        path.display(),
        named.len()
    );
    confirm(&message)?;
    root.lock()?;
    let now = dir::root(path)?.metadata()?;
    ensure!(
        stamp()? == before
            && (before.0, before.1) == (now.dev(), now.ino())
            && folder::identity(&root, instance) == Err(why)
            && folder::count(&root)? == entries,
        "The folder changed. Nothing was marked. Check it and try again."
    );
    let mut write = Write::begin(db)
        .await
        .ok()
        .context("The database is unavailable.")?;
    sqlx::query!("UPDATE installation SET files_marked=true WHERE NOT files_marked")
        .execute(write.db())
        .await?;
    write
        .finish()
        .await
        .ok()
        .context("Could not save the choice of folder.")?;
    folder::mark(
        &root,
        instance,
        matches!(why, FileProblem::Invalid | FileProblem::Foreign),
    )?;
    Ok(format!(
        "{message} Snowblocks can now use this folder. No files were deleted."
    ))
}
