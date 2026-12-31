//! A folder is claimed once. Only the operator can claim another, even before the
//! first upload: an empty mount point looks just like a new folder.
use std::fs::File;
use std::io::{self, Read, Write as _};

use rustix::fs::{self, Access, AtFlags, RenameFlags};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;

use super::Store;
use super::dir::{self, Temporary};
use crate::platform::{Failure, Write};

pub(super) const MARK: &str = ".snowblocks";

/// The only information about the disk that goes into public readiness.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum FileProblem {
    Missing,
    Empty,
    Unmarked,
    Foreign,
    Invalid,
    ReadOnly,
    Full,
}

impl FileProblem {
    /// An explanation suitable for the local operator.
    pub fn advice(self) -> &'static str {
        match self {
            Self::Missing => {
                "The folder of files is missing or inaccessible. Check the mount and permissions."
            }
            Self::Empty => {
                "The folder of files is empty. Check the mount or restore the folder from backup."
            }
            Self::Unmarked => {
                "The folder of files has no mark. Restore the folder of this instance."
            }
            Self::Foreign => {
                "The folder of files belongs to another instance. Restore the folder of this instance."
            }
            Self::Invalid => {
                "The mark in the folder of files cannot be read. Restore the folder of this instance."
            }
            Self::ReadOnly => "The folder of files is read only. Give the server write access.",
            Self::Full => "This server has no room for more files. Free space on the disk.",
        }
    }

    pub(crate) fn instructions(self, compose: bool) -> String {
        let advice = self.advice();
        if matches!(
            self,
            Self::Missing | Self::Empty | Self::Invalid | Self::Unmarked | Self::Foreign
        ) {
            let command = if compose {
                "docker compose exec snowblocks snowblocks-server --go-on-without-files"
            } else {
                "snowblocks server go-on-without-files"
            };
            return format!(
                "{advice} Only if the files are lost, prepare a replacement folder and run {command}."
            );
        }
        advice.to_owned()
    }

    pub(super) fn failure(self) -> Failure {
        if self == Self::Full {
            Failure::NoRoom
        } else {
            Failure::NoFileFolder
        }
    }
}

pub(super) fn count(root: &File) -> io::Result<usize> {
    let mut n = 0;
    dir::entries(root, |name, _| {
        if !name.starts_with('.') && name != "lost+found" {
            n += 1;
        }
        Ok(())
    })?;
    Ok(n)
}

pub(super) fn identity(root: &File, instance: &str) -> Result<(), FileProblem> {
    let mut mark = String::new();
    match dir::regular(root, MARK) {
        Ok(file) => file
            .take(64)
            .read_to_string(&mut mark)
            .map_err(|_| FileProblem::Invalid)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Err(if count(root).map_err(|_| FileProblem::Missing)? == 0 {
                FileProblem::Empty
            } else {
                FileProblem::Unmarked
            });
        }
        Err(_) => return Err(FileProblem::Invalid),
    };
    let Some(id) = mark
        .strip_prefix("1\n")
        .and_then(|s| s.strip_suffix('\n'))
        .and_then(dir::canonical)
    else {
        return Err(FileProblem::Invalid);
    };
    if id.to_string() != instance {
        return Err(FileProblem::Foreign);
    }
    Ok(())
}

pub(super) fn mark(root: &File, instance: &str, replace: bool) -> io::Result<()> {
    let (temp, mut file) = Temporary::create(root, ".mark-")?;
    writeln!(file, "1\n{instance}")?;
    file.sync_all()?;
    if replace {
        // Preserve even a damaged mark. If interrupted here, the folder stays disabled.
        let old = format!(
            ".previous-{}",
            crate::platform::secret().map_err(io::Error::other)?
        );
        fs::renameat_with(root, MARK, root, old, RenameFlags::NOREPLACE)?;
        root.sync_all()?;
    }
    temp.publish(root, MARK)
}

pub(super) fn writable(root: &File) -> Result<(), FileProblem> {
    let stat = fs::fstatvfs(root).map_err(|_| FileProblem::Missing)?;
    if stat.f_flag.contains(fs::StatVfsMountFlags::RDONLY) {
        return Err(FileProblem::ReadOnly);
    }
    fs::accessat(
        root,
        ".",
        Access::WRITE_OK | Access::EXEC_OK,
        AtFlags::empty(),
    )
    .map_err(|_| FileProblem::ReadOnly)
}

impl Store {
    /// This happens before readiness, never on a request or in a later round.
    pub(crate) async fn start(&self, pool: &PgPool) -> Result<(), Failure> {
        let path = self.folder()?.to_owned();
        let instance = sqlx::query_scalar!(r#"SELECT id::text AS "id!" FROM installation"#)
            .fetch_one(pool)
            .await?;
        let (root, empty, instance) = tokio::task::spawn_blocking(move || {
            let root = dir::root(&path).map_err(super::store::folder_error)?;
            root.lock().map_err(super::store::folder_error)?;
            let empty = match identity(&root, &instance) {
                Ok(()) => false,
                Err(FileProblem::Empty) => true,
                Err(other) => return Err(other.failure()),
            };
            writable(&root).map_err(FileProblem::failure)?;
            Ok((root, empty, instance))
        })
        .await
        .map_err(|_| Failure::Unavailable)??;
        // Commit first. Even a crash before publishing the mark must never let a
        // different, empty folder win on the next start.
        let mut write = Write::before_ready(pool).await?;
        let claimed = sqlx::query!(
            "UPDATE installation SET files_marked = true WHERE NOT files_marked
                AND (NOT $1 OR NOT EXISTS (SELECT FROM file_contents))",
            empty
        )
        .execute(write.db())
        .await?
        .rows_affected();
        write.finish().await?;
        if empty && claimed == 1 {
            tokio::task::spawn_blocking(move || mark(&root, &instance, false))
                .await
                .map_err(|_| Failure::Unavailable)?
                .map_err(super::store::folder_error)?;
        }
        Ok(())
    }
}
