//! What the photo of a person and the picture of a workspace have in common: a file to read, or
//! none any more.
use std::fs::File;
use std::io::Read;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
pub(crate) use snowblocks_actions::picture::TOO_LARGE;

use crate::client;
use crate::outcome::Problem;
use crate::table::Refusal;
use crate::work::Work;

/// What the instance takes at most.
const MOST: u64 = 5 * 1024 * 1024;

// Until accounts have moved as well.
pub(crate) use snowblocks_actions::picture::{CHANGED, INVALID, TOO_MANY_PIXELS};

pub(crate) fn options() -> Vec<clap::Arg> {
    client::options(&snowblocks_actions::workspace::PICTURE, &["file"])
}

/// The file in Base64, as the instance takes it, or nothing to remove what is there.
pub(crate) fn given(work: &Work<'_>) -> Result<Option<String>, Problem> {
    let Some(name) = work.text("file") else {
        return Ok(None);
    };
    let mut image = Vec::new();
    // One more than allowed is enough to know, whatever the file is.
    let read = File::open(name).and_then(|file| file.take(MOST + 1).read_to_end(&mut image));
    if let Err(error) = read {
        return Err(Problem::new(
            "unreadable_file",
            format!("{name} cannot be read, so nothing was changed. {error}."),
            "Check the name of the file and who may read it.",
        ));
    }
    if image.len() as u64 > MOST {
        let Refusal {
            reason,
            message,
            next,
        } = TOO_LARGE;
        return Err(Problem::new(reason, message, next));
    }
    Ok(Some(BASE64_STANDARD.encode(image)))
}
