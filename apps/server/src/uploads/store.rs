//! Immutable bytes. The only paths here come from the server and two UUIDs.
use std::fs::File;
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use rustix::fs::{self, Mode};
use snowblocks_actions::FILE_LIMIT;
use tokio::io::AsyncWriteExt;
use tokio::task::spawn_blocking;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

use super::dir::{self, Temporary};
use super::folder::{self, FileProblem};
use super::receive::{self, Received};
use crate::platform::Failure;

#[derive(Clone, Default)]
pub(crate) struct Store {
    pub(super) first: Arc<tokio::sync::OnceCell<i64>>,
    pub(super) path: Option<Arc<Path>>,
    pub(super) removals: Arc<tokio::sync::Mutex<()>>,
    /// Whoever looks at the folder for `problem`.
    looks: Arc<tokio::sync::Mutex<()>>,
    #[cfg(test)]
    pub(crate) free: Option<u64>,
}

impl Store {
    pub(crate) fn new(folder: Option<PathBuf>) -> Self {
        Self {
            first: Arc::default(),
            path: folder.map(Into::into),
            looks: Arc::default(),
            removals: Arc::default(),
            #[cfg(test)]
            free: None,
        }
    }

    pub(super) fn folder(&self) -> Result<&Path, Failure> {
        self.path.as_deref().ok_or(Failure::NoFileFolder)
    }

    pub(super) fn checked(&self, instance: &str) -> Result<File, FileProblem> {
        let path = self.path.as_deref().ok_or(FileProblem::Missing)?;
        let root = dir::root(path).map_err(|_| FileProblem::Missing)?;
        folder::identity(&root, instance)?;
        folder::writable(&root)?;
        Ok(root)
    }

    fn refused(&self, why: FileProblem) -> Failure {
        tracing::warn!(path = ?self.path, "{}", why.advice());
        why.failure()
    }

    /// Check the path again after waiting for another server or the operator.
    pub(super) fn lock(&self, instance: &str) -> Result<File, Failure> {
        let root = dir::root(self.folder()?).map_err(|_| self.refused(FileProblem::Missing))?;
        self.recheck(&root, instance)?;
        Ok(root)
    }

    fn recheck(&self, root: &File, instance: &str) -> Result<(), Failure> {
        root.lock().map_err(folder_error)?;
        let current = self.checked(instance).map_err(|why| self.refused(why))?;
        let a = root.metadata().map_err(folder_error)?;
        let b = current.metadata().map_err(folder_error)?;
        if (a.dev(), a.ino()) != (b.dev(), b.ino()) {
            return Err(self.refused(FileProblem::Missing));
        }
        Ok(())
    }

    /// The account's available blocks exclude the reserve for the system. Each
    /// temporary upload reserves a whole file, also across server processes.
    #[cfg_attr(not(test), allow(clippy::unused_self))] // Tests can limit one store.
    fn room(&self, root: &File) -> Result<(), FileProblem> {
        let stat = fs::fstatvfs(root).map_err(|_| FileProblem::Missing)?;
        let free = stat.f_bavail.saturating_mul(stat.f_frsize);
        #[cfg(test)]
        let free = self.free.unwrap_or(free);
        let mut reserved = 0;
        dir::entries(root, |name, _| {
            if temporary(name) {
                reserved += FILE_LIMIT as u64;
            }
            Ok(())
        })
        .map_err(|_| FileProblem::Missing)?;
        if free.saturating_sub(reserved) < 1_000_000_000 {
            return Err(FileProblem::Full);
        }
        Ok(())
    }

    pub(crate) async fn problem(&self, instance: &str) -> Option<FileProblem> {
        let (store, instance) = (self.clone(), instance.to_owned());
        let inspect = async {
            // On a lost mount it can take for ever, and then it takes one thread and not one more
            // for each question.
            let turn = self.looks.clone().lock_owned().await;
            spawn_blocking(move || {
                let _turn = turn;
                store.checked(&instance).and_then(|root| store.room(&root))
            })
            .await
        };
        // A slow or lost mount must not make a healthy server fail its readiness check.
        match tokio::time::timeout(Duration::from_millis(500), inspect).await {
            Ok(Ok(result)) => result.err(),
            _ => Some(FileProblem::Missing),
        }
    }

    pub(super) async fn write(
        &self,
        instance: &str,
        workspace: Uuid,
        id: Uuid,
        body: Body,
        idle: Duration,
    ) -> Result<(Received, tokio::fs::File), Failure> {
        let staged = self.stage(instance, workspace, body, idle).await?;
        staged.publish(self, instance, workspace, id).await
    }

    pub(super) async fn stage(
        &self,
        instance: &str,
        workspace: Uuid,
        body: Body,
        idle: Duration,
    ) -> Result<Staged, Failure> {
        let (store, owner) = (self.clone(), instance.to_owned());
        let (root, temporary, file) = spawn_blocking(move || {
            let root = store.lock(&owner)?;
            store.room(&root).map_err(|why| store.refused(why))?;
            match fs::mkdirat(&root, workspace.to_string(), Mode::RWXU) {
                Ok(()) | Err(rustix::io::Errno::EXIST) => (),
                Err(error) => return Err(folder_error(error.into())),
            }
            let (temp, file) = Temporary::create(&root, ".upload-").map_err(folder_error)?;
            root.unlock().map_err(folder_error)?;
            Ok((root, temp, file))
        })
        .await
        .map_err(|_| Failure::Unavailable)??;
        let mut file = tokio::fs::File::from_std(file);
        let received = receive::into(body, &mut file, idle).await?;
        file.flush().await.map_err(folder_error)?;
        file.sync_all().await.map_err(folder_error)?;
        Ok(Staged {
            root,
            temporary,
            received,
            file,
        })
    }

    pub(super) async fn read(&self, workspace: Uuid, id: Uuid, size: i64) -> Result<Body, Failure> {
        let path = self.folder()?.to_owned();
        let file = spawn_blocking(move || {
            let root = dir::root(&path)?;
            let dir = dir::workspace(&root, workspace)?;
            dir::regular(&dir, &id.to_string())
        })
        .await
        .map_err(|_| Failure::Unavailable)?
        .map_err(read_error)?;
        if i64::try_from(file.metadata().map_err(folder_error)?.len()) != Ok(size) {
            return Err(Failure::FileMissing);
        }
        Ok(Body::from_stream(ReaderStream::with_capacity(
            tokio::fs::File::from_std(file),
            64 * 1024,
        )))
    }
}

/// The partial name and lock go away together on a refusal.
pub(super) struct Staged {
    root: File,
    temporary: Temporary,
    received: Received,
    file: tokio::fs::File,
}

impl Staged {
    pub(super) async fn publish(
        self,
        store: &Store,
        instance: &str,
        workspace: Uuid,
        id: Uuid,
    ) -> Result<(Received, tokio::fs::File), Failure> {
        let Self {
            root,
            temporary,
            received,
            file,
        } = self;
        let (store, owner) = (store.clone(), instance.to_owned());
        spawn_blocking(move || {
            store.recheck(&root, &owner)?;
            let dir = dir::workspace(&root, workspace).map_err(folder_error)?;
            temporary
                .publish(&dir, &id.to_string())
                .map_err(folder_error)
        })
        .await
        .map_err(|_| Failure::Unavailable)??;
        Ok((received, file))
    }
}

pub(super) fn temporary(name: &str) -> bool {
    name.strip_prefix(".upload-").is_some_and(|s| {
        s.len() == 32
            && s.bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    })
}

fn read_error(error: io::Error) -> Failure {
    if matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    ) || error.raw_os_error() == Some(rustix::io::Errno::LOOP.raw_os_error())
    {
        Failure::FileMissing
    } else {
        folder_error(error)
    }
}

#[allow(clippy::needless_pass_by_value)] // Used by map_err.
pub(super) fn folder_error(error: io::Error) -> Failure {
    tracing::error!(%error, "Cannot use the folder of files");
    if matches!(
        error.kind(),
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded
    ) {
        Failure::NoRoom
    } else {
        Failure::NoFileFolder
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;
    use tokio_util::io::ReaderStream;

    #[tokio::test]
    async fn concurrent_uploads_reserve_room_and_a_second_server_leaves_the_first_alone() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir::root(dir.path()).unwrap();
        let owner = Uuid::new_v4().to_string();
        folder::mark(&root, &owner, false).unwrap();
        let mut a = Store::new(Some(dir.path().to_owned()));
        let mut b = Store::new(Some(dir.path().to_owned()));
        a.free = Some(1_000_000_000);
        b.free = Some(1_000_000_000);
        let space = Uuid::new_v4();
        let id = Uuid::new_v4();
        let idle = Duration::from_secs(10);
        let (mut writer, reader) = tokio::io::duplex(1);
        let body = Body::from_stream(ReaderStream::new(reader));
        let transfer = a.write(&owner, space, id, body, idle);
        let during = async {
            // The second byte can go only once the upload is reading the first.
            writer.write_all(b"ok").await.unwrap();
            assert_eq!(b.problem(&owner).await, Some(FileProblem::Full));
            b.clean_up(&owner).await.unwrap();
            let refused = b
                .write(&owner, space, Uuid::new_v4(), Body::from("new"), idle)
                .await;
            assert_eq!(refused.err(), Some(Failure::NoRoom));
            drop(writer);
        };
        let (sent, ()) = tokio::join!(transfer, during);
        drop(sent.unwrap());
        assert_eq!(b.problem(&owner).await, None);
        b.free = Some(999_999_999);
        assert_eq!(b.problem(&owner).await, Some(FileProblem::Full));
        let refused = b
            .write(&owner, space, Uuid::new_v4(), Body::from("new"), idle)
            .await;
        assert_eq!(refused.err(), Some(Failure::NoRoom));
        let bytes = b.read(space, id, 2).await.unwrap();
        assert_eq!(axum::body::to_bytes(bytes, 2).await.unwrap(), "ok");
        assert_eq!(dir.path().read_dir().unwrap().count(), 2);
    }

    #[tokio::test]
    async fn a_mount_change_in_the_middle_leaves_neither_a_file_nor_a_temporary_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("files");
        let away = dir.path().join("away");
        std::fs::create_dir(&path).unwrap();
        let owner = Uuid::new_v4().to_string();
        folder::mark(&dir::root(&path).unwrap(), &owner, false).unwrap();
        let store = Store::new(Some(path.clone()));
        let (mut writer, reader) = tokio::io::duplex(1);
        let body = Body::from_stream(ReaderStream::new(reader));
        let transfer = store.write(
            &owner,
            Uuid::new_v4(),
            Uuid::new_v4(),
            body,
            Duration::from_secs(10),
        );
        let change = async {
            writer.write_all(b"ok").await.unwrap();
            std::fs::rename(&path, &away).unwrap();
            std::fs::create_dir(&path).unwrap();
            folder::mark(&dir::root(&path).unwrap(), &owner, false).unwrap();
            drop(writer);
        };
        let (sent, ()) = tokio::join!(transfer, change);
        assert_eq!(sent.err(), Some(Failure::NoFileFolder));
        assert_eq!(path.read_dir().unwrap().count(), 1);
        assert_eq!(away.read_dir().unwrap().count(), 2);
    }

    #[tokio::test]
    async fn a_look_that_never_ends_keeps_nobody_waiting_and_starts_no_other() {
        let dir = tempfile::tempdir().unwrap();
        let owner = Uuid::new_v4().to_string();
        folder::mark(&dir::root(dir.path()).unwrap(), &owner, false).unwrap();
        let mut store = Store::new(Some(dir.path().to_owned()));
        store.free = Some(1_000_000_000);
        let stuck = store.looks.clone().lock_owned().await;
        assert_eq!(store.problem(&owner).await, Some(FileProblem::Missing));
        drop(stuck);
        assert_eq!(store.problem(&owner).await, None);
    }

    #[tokio::test]
    async fn the_folder_can_be_a_link_to_another_disk() {
        let dir = tempfile::tempdir().unwrap();
        let (disk, path) = (dir.path().join("disk"), dir.path().join("files"));
        std::fs::create_dir(&disk).unwrap();
        std::os::unix::fs::symlink(&disk, &path).unwrap();
        let owner = Uuid::new_v4().to_string();
        folder::mark(&dir::root(&path).unwrap(), &owner, false).unwrap();
        let mut store = Store::new(Some(path));
        store.free = Some(1_000_000_000);
        assert_eq!(store.problem(&owner).await, None);
        let (space, id) = (Uuid::new_v4(), Uuid::new_v4());
        let idle = Duration::from_secs(10);
        let sent = store.write(&owner, space, id, Body::from("ok"), idle).await;
        drop(sent.unwrap());
        let there = disk.join(space.to_string()).join(id.to_string());
        assert_eq!(std::fs::read(there).unwrap(), b"ok");
    }

    #[test]
    fn both_a_full_disk_and_a_quota_say_no_room() {
        for error in [rustix::io::Errno::NOSPC, rustix::io::Errno::DQUOT] {
            assert_eq!(folder_error(error.into()), Failure::NoRoom);
        }
    }
}
