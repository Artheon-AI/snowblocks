//! A local path never goes to the server. A name from the server never chooses a folder.
use crate::app::App;
use crate::outcome::{Outcome, Problem};
use crate::session::Session;
use crate::terminal::{Entry, Group};
use crate::text::Text;
use crate::work::Work;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use snowblocks_actions::{FILE_LIMIT, file as shared, text};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(
            &shared::ADD,
            "Example:\n  NAME file add offer.pdf terms.txt --about \"Lake Works\"",
            &["paths"],
            crate::record::added,
        )
        .by(|work| Box::pin(add(work))),
        Entry::of(
            &shared::GET,
            "Example:\n  NAME file get offer.pdf --to ~/Desktop",
            &["file"],
            |answer, _| Text::done(&format!("Saved {}", text(&answer["path"]))),
        )
        .by(|work| Box::pin(get(work))),
    ],
};

fn broken() -> Problem {
    Problem::new(
        "transfer_failed",
        "The file did not come through intact.",
        "Check the connection and try again.",
    )
}

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let about = shared::resolve(work.shared(), &place, true).await?;
    let paths = work.shared().texts("paths");
    if paths.len() > 500 {
        return Err(Problem::new(
            "too_many",
            "At most 500 files fit in one save.",
            "Send fewer files at once.",
        )
        .into());
    }
    let mut files = Vec::new();
    for path in paths {
        files.push(upload(work.app, &work.caller().session, &place.context, path).await?);
    }
    shared::attach(work.shared(), &place, &about, &files).await
}

pub(crate) async fn upload(
    app: &App<'_>,
    session: &Session,
    context: &Value,
    path: &str,
) -> Result<(String, String), Outcome> {
    let cannot = |why: &str| {
        Problem::new(
            "invalid_file",
            format!("Cannot add {path}. {why}"),
            "Give a readable file with a name of 1 to 255 characters.",
        )
    };
    let name = Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    if name.trim().is_empty() || name.chars().count() > 255 || name.chars().any(char::is_control) {
        return Err(cannot("The name does not fit.").into());
    }
    let source = std::fs::File::open(path).map_err(|error| cannot(&error.to_string()))?;
    let meta = source
        .metadata()
        .map_err(|error| cannot(&error.to_string()))?;
    if !meta.is_file() {
        return Err(cannot("This is not a regular file.").into());
    }
    if meta.len() > FILE_LIMIT as u64 {
        return Err(Problem::new(
            "file_too_large",
            format!("{name} is larger than 25 MB."),
            "Choose a smaller file.",
        )
        .into());
    }
    let source = tokio::fs::File::from_std(source);
    let response = app.transfer(session, context, None, Some(source)).await?;
    let bytes = response.bytes().await.map_err(|_| broken())?;
    let reply: Value = serde_json::from_slice(&bytes).map_err(|_| broken())?;
    let upload = reply["upload"].as_str().ok_or_else(broken)?;
    Ok((name.to_owned(), upload.to_owned()))
}

fn destination(to: &Path, name: &str) -> PathBuf {
    if !to.is_dir() {
        return to.to_owned();
    }
    let unsafe_name = name.trim_matches(['.', ' ']).is_empty()
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
        || name.len() > 255;
    to.join(if unsafe_name { "download" } else { name })
}

async fn get(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let record = shared::resolve(work.shared(), &place, false).await?;
    let to = Path::new(work.text("to").unwrap_or("."));
    let path = destination(to, text(&record["name"]));
    let mut result = download(
        work.app,
        &work.caller().session,
        &place.context,
        &record,
        &path,
    )
    .await?;
    result["workspace"] = place.shown;
    Ok(result)
}

pub(crate) async fn download(
    app: &App<'_>,
    session: &Session,
    context: &Value,
    record: &Value,
    path: &Path,
) -> Result<Value, Outcome> {
    let folder = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let cannot = |error: io::Error| {
        let why = match error.kind() {
            io::ErrorKind::AlreadyExists => "Something has that name already.".to_owned(),
            _ => error.to_string(),
        };
        Problem::new(
            "cannot_save",
            format!("Cannot save {}. {why}", path.display()),
            "Give a new path or another folder with --to.",
        )
    };
    let mut temporary = beside(folder).map_err(cannot)?;
    let mut response = app
        .transfer(session, context, Some(&record["id"]), None)
        .await?;
    let digest = response
        .headers()
        .get("content-digest")
        .ok_or_else(broken)?
        .clone();
    let mut sha = Sha256::new();
    let mut size = 0;
    while let Some(bytes) =
        tokio::time::timeout(std::time::Duration::from_secs(30), response.chunk())
            .await
            .map_err(|_| broken())?
            .map_err(|_| broken())?
    {
        size += bytes.len();
        if size > FILE_LIMIT {
            return Err(broken().into());
        }
        sha.update(&bytes);
        temporary.write_all(&bytes).map_err(cannot)?;
    }
    let actual = format!("sha-256=:{}:", BASE64_STANDARD.encode(sha.finalize()));
    if (record["size"].is_number() && record["size"] != size) || digest != actual {
        return Err(broken().into());
    }
    publish(temporary, path).map_err(cannot)?;
    Ok(json!({"path":path,"id":record["id"],"size":size}))
}

/// With the permissions of any new file here. A temporary one would stay private to its owner.
fn beside(folder: &Path) -> io::Result<tempfile::NamedTempFile> {
    use std::os::unix::fs::PermissionsExt;
    tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o666))
        .tempfile_in(folder)
}

// The final name only appears once the download is whole, even if another
// process has picked that name in the meantime.
fn publish(temporary: tempfile::NamedTempFile, path: &Path) -> io::Result<()> {
    temporary.as_file().sync_all()?;
    temporary
        .persist_noclobber(path)
        .map_err(|error| error.error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_file_created_during_the_download_keeps_its_name_and_content() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("offer");
        let later = beside(folder.path()).unwrap();
        std::fs::write(&path, "first").unwrap();
        assert_eq!(
            later.as_file().metadata().unwrap().permissions(),
            path.metadata().unwrap().permissions()
        );
        assert_eq!(
            publish(later, &path).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(std::fs::read_to_string(path).unwrap(), "first");
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn only_a_single_safe_name_is_used_inside_the_chosen_folder() {
        let folder = tempfile::tempdir().unwrap();
        for unsafe_name in [
            "../other",
            "/",
            "...",
            "\nnew",
            "a\0b",
            "C:\\folder\\file",
            "..",
            "",
        ] {
            assert_eq!(
                destination(folder.path(), unsafe_name),
                folder.path().join("download")
            );
        }
        assert_eq!(
            destination(folder.path(), "Offer.pdf"),
            folder.path().join("Offer.pdf")
        );
    }
}
