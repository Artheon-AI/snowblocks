//! What the photo of a person and the picture of a workspace have in common: a file to read, or
//! none any more.
use std::fs::File;
use std::io::Read;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use clap::{Arg, ArgAction};

use crate::outcome::Problem;
use crate::table::Refusal;
use crate::work::Work;

/// What the instance takes at most.
const MOST: u64 = 5 * 1024 * 1024;

pub(crate) const CHANGED: Refusal = Refusal {
    reason: "picture_changed",
    message: "Another one was chosen meanwhile, so nothing was changed.",
    next: "Look at the one that is there now, then decide.",
};
pub(crate) const INVALID: Refusal = Refusal {
    reason: "invalid_picture",
    message: "This is no still PNG, JPEG or WebP image, or it is damaged, so nothing was changed.",
    next: "Use another file.",
};
pub(crate) const TOO_LARGE: Refusal = Refusal {
    reason: "picture_too_large",
    message: "This file has more than 5 MB, so nothing was changed.",
    next: "Use a smaller one.",
};
pub(crate) const TOO_MANY_PIXELS: Refusal = Refusal {
    reason: "picture_too_many_pixels",
    message: "This image has more than 25 million pixels, or a side longer than 16,384, so nothing \
              was changed.",
    next: "Use a smaller one, such as 1000 by 1000 pixels.",
};

pub(crate) fn options() -> Vec<Arg> {
    let file = Arg::new("file").value_name("FILE");
    let remove = Arg::new("remove").long("remove");
    vec![
        file.help("A PNG, JPEG or WebP image of up to 5 MB")
            .required_unless_present("remove"),
        remove
            .help("Have none any more")
            .action(ArgAction::SetTrue)
            .conflicts_with("file"),
    ]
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
