//! Immutable bytes. The only paths here come from the server and two UUIDs.
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use tokio::fs::{self, File};
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

use super::receive::{self, Received};
use crate::platform::Failure;

#[derive(Clone, Default)]
pub(crate) struct Store(Option<Arc<Path>>);

impl Store {
    pub(crate) fn new(folder: Option<PathBuf>) -> Self {
        Self(folder.map(Into::into))
    }

    fn folder(&self) -> Result<&Path, Failure> {
        self.0.as_deref().ok_or(Failure::NoFileFolder)
    }

    pub(super) async fn write(
        &self,
        workspace: Uuid,
        id: Uuid,
        body: Body,
        idle: Duration,
    ) -> Result<Received, Failure> {
        let root = self.folder()?.to_owned();
        let folder = root.join(workspace.to_string());
        let target = folder.join(id.to_string());
        let (file, temporary) = tokio::task::spawn_blocking(move || {
            // Never make the root. A missing mount must not turn into another store.
            match std::fs::create_dir(&folder) {
                Ok(()) => (),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => (),
                Err(error) => return Err(error),
            }
            if !folder.symlink_metadata()?.is_dir() {
                return Err(io::Error::other("Not a workspace folder"));
            }
            std::fs::File::open(root)?.sync_all()?;
            let temporary = tempfile::Builder::new()
                .prefix(".upload-")
                .tempfile_in(folder)?;
            // A second server tidying up can tell this one is still being written.
            temporary.as_file().try_lock()?;
            Ok(temporary.into_parts())
        })
        .await
        .map_err(|_| Failure::Unavailable)?
        .map_err(folder_error)?;
        let mut file = File::from_std(file);
        let received = receive::into(body, &mut file, idle).await?;
        file.flush().await.map_err(folder_error)?;
        file.sync_all().await.map_err(folder_error)?;
        tokio::task::spawn_blocking(move || {
            temporary
                .persist_noclobber(&target)
                .map_err(|error| error.error)?;
            sync_parent(&target)
        })
        .await
        .map_err(|_| Failure::Unavailable)?
        .map_err(folder_error)?;
        Ok(received)
    }

    pub(super) async fn read(&self, workspace: Uuid, id: Uuid, size: i64) -> Result<Body, Failure> {
        let folder = self.folder()?.join(workspace.to_string());
        let path = folder.join(id.to_string());
        if !fs::symlink_metadata(&folder)
            .await
            .map_err(read_error)?
            .is_dir()
            || !fs::symlink_metadata(&path)
                .await
                .map_err(read_error)?
                .is_file()
        {
            return Err(Failure::FileMissing);
        }
        let file = File::open(path).await.map_err(read_error)?;
        let meta = file.metadata().await.map_err(folder_error)?;
        if !meta.is_file() || i64::try_from(meta.len()) != Ok(size) {
            return Err(Failure::FileMissing);
        }
        Ok(Body::from_stream(ReaderStream::with_capacity(
            file,
            64 * 1024,
        )))
    }

    pub(super) async fn remove(&self, workspace: Uuid, id: Uuid) -> Result<(), Failure> {
        let folder = self.folder()?.join(workspace.to_string());
        match fs::symlink_metadata(&folder).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                // A missing root could be an unmounted store. Keep the retry in that case.
                fs::metadata(self.folder()?).await.map_err(folder_error)?;
                return Ok(());
            }
            Err(error) => return Err(folder_error(error)),
            Ok(meta) if !meta.is_dir() => return Err(Failure::NoFileFolder),
            Ok(_) => (),
        }
        let path = folder.join(id.to_string());
        match fs::remove_file(&path).await {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                return Err(folder_error(error));
            }
            _ => (),
        }
        tokio::task::spawn_blocking(move || sync_parent(&path))
            .await
            .map_err(|_| Failure::Unavailable)?
            .map_err(folder_error)
    }

    /// After a crash only, since normally dropping the temporary name removes it.
    pub(super) async fn clean_up(&self) -> Result<(), Failure> {
        let folder = self.folder()?.to_owned();
        tokio::task::spawn_blocking(move || {
            for workspace in std::fs::read_dir(folder)? {
                let workspace = workspace?;
                if !workspace.file_type()?.is_dir()
                    || Uuid::try_parse(&workspace.file_name().to_string_lossy()).is_err()
                {
                    continue;
                }
                for entry in std::fs::read_dir(workspace.path())? {
                    let entry = entry?;
                    if entry.file_name().to_string_lossy().starts_with(".upload-")
                        && entry.file_type()?.is_file()
                        && let Ok(file) = std::fs::File::open(entry.path())
                        && file.try_lock().is_ok()
                    {
                        let _ = std::fs::remove_file(entry.path());
                    }
                }
            }
            Ok::<_, io::Error>(())
        })
        .await
        .map_err(|_| Failure::Unavailable)?
        .map_err(folder_error)
    }
}

fn read_error(error: io::Error) -> Failure {
    if error.kind() == io::ErrorKind::NotFound {
        Failure::FileMissing
    } else {
        folder_error(error)
    }
}

fn sync_parent(path: &Path) -> io::Result<()> {
    std::fs::File::open(path.parent().ok_or(io::ErrorKind::NotFound)?)?.sync_all()
}

pub(super) fn folder_error(error: impl std::fmt::Display) -> Failure {
    tracing::error!(%error, "Cannot use the folder of files");
    Failure::NoFileFolder
}
