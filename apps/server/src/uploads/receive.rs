//! A fixed amount of memory per upload and a fresh deadline for each part.
use super::store::folder_error;
use crate::platform::Failure;
use axum::body::{Body, Bytes, HttpBody};
use sha2::{Digest, Sha256};
use snowblocks_actions::FILE_LIMIT;
use std::future::poll_fn;
use std::pin::Pin;
use std::time::Duration;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::time::timeout;

pub(super) struct Received {
    pub size: i64,
    pub media_type: &'static str,
    pub checksum: Vec<u8>,
}

pub(super) async fn part(body: &mut Body) -> Result<Option<Bytes>, Failure> {
    loop {
        let frame = poll_fn(|cx| Pin::new(&mut *body).poll_frame(cx)).await;
        let Some(frame) = frame.transpose().map_err(|_| Failure::InvalidRequest)? else {
            return Ok(None);
        };
        if let Ok(bytes) = frame.into_data()
            && !bytes.is_empty()
        {
            return Ok(Some(bytes));
        }
    }
}

pub(super) async fn into(
    mut body: Body,
    out: &mut (impl AsyncWrite + Unpin),
    idle: Duration,
) -> Result<Received, Failure> {
    let mut sha = Sha256::new();
    let mut size = 0;
    let mut prefix = Vec::new();
    while let Some(bytes) = timeout(idle, part(&mut body))
        .await
        .map_err(|_| Failure::UploadIdle)??
    {
        size += bytes.len();
        if size > FILE_LIMIT {
            return Err(Failure::FileTooLarge);
        }
        let take = bytes.len().min(8192 - prefix.len());
        prefix.extend_from_slice(&bytes[..take]);
        sha.update(&bytes);
        out.write_all(&bytes).await.map_err(folder_error)?;
    }
    Ok(Received {
        size: i64::try_from(size).map_err(|_| Failure::FileTooLarge)?,
        checksum: sha.finalize().to_vec(),
        media_type: recognise(&prefix),
    })
}

/// A hint for a preview, never a Content-Type for serving these bytes.
fn recognise(bytes: &[u8]) -> &'static str {
    match bytes {
        [0x89, b'P', b'N', b'G', 13, 10, 26, 10, ..] => "image/png",
        [0xff, 0xd8, 0xff, ..] => "image/jpeg",
        [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => "image/gif",
        _ if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => "image/webp",
        _ if matches!(bytes.get(4..12), Some(b"ftypavif" | b"ftypavis")) => "image/avif",
        _ if bytes.starts_with(b"%PDF-") => "application/pdf",
        _ if svg(bytes) => "image/svg+xml",
        _ if text(bytes) => "text/plain",
        _ => "application/octet-stream",
    }
}

fn svg(bytes: &[u8]) -> bool {
    use quick_xml::events::Event;
    let mut reader = quick_xml::Reader::from_reader(bytes);
    loop {
        match reader.read_event() {
            Ok(Event::Start(tag) | Event::Empty(tag)) => {
                return tag.local_name().as_ref() == "svg";
            }
            Ok(Event::Decl(_) | Event::DocType(_) | Event::Comment(_) | Event::PI(_)) => (),
            Ok(Event::Text(words)) if words.as_ref().trim().is_empty() => (),
            _ => return false,
        }
    }
}

fn text(bytes: &[u8]) -> bool {
    !bytes
        .iter()
        .any(|b| b.is_ascii_control() && !b.is_ascii_whitespace())
        && match std::str::from_utf8(bytes) {
            Ok(_) => true,
            Err(error) => bytes.len() == 8192 && error.error_len().is_none(),
        }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::time::sleep;
    use tokio_util::io::ReaderStream;

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn no_space_during_a_write_gives_the_same_answer_as_a_full_disk() {
        let mut disk = tokio::fs::OpenOptions::new()
            .write(true)
            .open("/dev/full")
            .await
            .unwrap();
        disk.set_max_buf_size(1);
        let sent = into(
            Body::from("a second byte"),
            &mut disk,
            Duration::from_secs(5),
        )
        .await;
        assert_eq!(sent.err(), Some(Failure::NoRoom));
    }

    #[tokio::test]
    async fn only_a_pause_ends_an_upload() {
        let idle = Duration::from_secs(1);
        let (mut writer, reader) = tokio::io::duplex(16);
        let mut saved = Vec::new();
        let sending = async move {
            for _ in 0..5 {
                sleep(Duration::from_millis(250)).await;
                writer.write_all(b"hello").await.unwrap();
            }
        };
        let body = Body::from_stream(ReaderStream::new(reader));
        let (received, ()) = tokio::join!(into(body, &mut saved, idle), sending);
        assert_eq!(received.unwrap().size, 25);
        assert_eq!(saved, b"hello".repeat(5));
        let (_writer, reader) = tokio::io::duplex(16);
        let body = Body::from_stream(ReaderStream::new(reader));
        assert_eq!(
            into(body, &mut saved, idle).await.err(),
            Some(Failure::UploadIdle)
        );
    }

    #[test]
    fn previews_follow_the_bytes() {
        for (prefix, expected) in [
            (&b"\x89PNG\r\n\x1a\n"[..], "image/png"),
            (b"\xff\xd8\xff", "image/jpeg"),
            (b"GIF89a", "image/gif"),
            (b"RIFF1234WEBP", "image/webp"),
            (b"\x00\x00\x00\x18ftypavif", "image/avif"),
            (b"<?xml version=\"1.0\"?>\n<svg/>", "image/svg+xml"),
            (b"\0other", "application/octet-stream"),
            (b"# Introduction", "text/plain"),
        ] {
            assert_eq!(recognise(prefix), expected);
        }
    }
}
