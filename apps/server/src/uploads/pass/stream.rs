//! No database connection is held while a terminal reads. Competing readers
//! must win the same conditional update before seeing the end of the file.
use axum::body::{Body, Bytes};
use axum::response::Response;
use futures_util::stream::try_unfold;

use super::{Database, Failure, Pass, Store};
use crate::uploads::{http::attachment, receive::part};

impl Pass {
    pub(super) async fn download(self, db: Database, store: &Store) -> Result<Response, Failure> {
        let size = self.size.ok_or(Failure::Unauthorized)?;
        let content = self.content.ok_or(Failure::Unauthorized)?;
        let checksum = self.sha256.as_deref().ok_or(Failure::Unauthorized)?;
        let body = store.read(self.workspace, content, size).await?;
        let mut reader = Reader {
            db,
            hash: self.hash,
            body,
            left: size,
            tail: Bytes::new(),
        };
        if size == 0 {
            reader.finish().await?;
            return Ok(attachment(Body::empty(), size, checksum));
        }
        let stream = try_unfold(reader, |mut reader| async move {
            let next = reader
                .next()
                .await
                .map_err(|_| std::io::Error::other("Download interrupted"))?;
            Ok::<_, std::io::Error>(next.map(|bytes| (bytes, reader)))
        });
        Ok(attachment(Body::from_stream(stream), size, checksum))
    }
}

struct Reader {
    db: Database,
    hash: Vec<u8>,
    body: Body,
    left: i64,
    tail: Bytes,
}

impl Reader {
    async fn next(&mut self) -> Result<Option<Bytes>, Failure> {
        if self.left == 0 {
            return Ok(None);
        }
        let mut bytes = if self.tail.is_empty() {
            part(&mut self.body).await?.ok_or(Failure::FileMissing)?
        } else {
            std::mem::take(&mut self.tail)
        };
        let length = i64::try_from(bytes.len()).map_err(|_| Failure::FileMissing)?;
        if length > self.left {
            return Err(Failure::FileMissing);
        }
        if length == self.left {
            if length > 1024 {
                self.tail = bytes.split_off(bytes.len() - 1024);
            } else {
                self.finish().await?;
            }
        }
        self.left -= i64::try_from(bytes.len()).map_err(|_| Failure::FileMissing)?;
        Ok(Some(bytes))
    }

    async fn finish(&mut self) -> Result<(), Failure> {
        // Membership, agent and file are cascading keys. A transfer already
        // under way does not expire in the middle.
        let mut write = crate::platform::Write::begin(&self.db).await?;
        sqlx::query!(
            "UPDATE file_passes p SET used_at=clock_timestamp()
             FROM files f WHERE p.digest=$1 AND p.direction='download' AND p.used_at IS NULL
             AND f.workspace_id=p.workspace_id AND f.id=p.file_id AND f.trashed_at IS NULL RETURNING p.operation_id",
            self.hash
        ).fetch_optional(write.db()).await?.ok_or(Failure::Unauthorized)?;
        write.commit().await
    }
}
