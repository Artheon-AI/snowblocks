//! What the photo of a person and the picture of a workspace have in common.
use crate::action::{Argument, Need, Refusal};

/// Why no agent sets or removes one.
pub(crate) const FROM_A_FILE: &str = "It takes a file, and a tool only takes text.";

pub(crate) const ARGUMENTS: &[Argument] = &[
    Argument::text("file", "FILE", "A PNG, JPEG or WebP image of up to 5 MB")
        .needed(Need::Without("remove")),
    Argument::flag("remove", "Have none any more").not_with(&["file"]),
];

pub const CHANGED: Refusal = Refusal {
    reason: "picture_changed",
    message: "Another one was chosen meanwhile, so nothing was changed.",
    next: "Look at the one that is there now, then decide.",
};
pub const INVALID: Refusal = Refusal {
    reason: "invalid_picture",
    message: "This is no still PNG, JPEG or WebP image, or it is damaged, so nothing was changed.",
    next: "Use another file.",
};
pub const TOO_LARGE: Refusal = Refusal {
    reason: "picture_too_large",
    message: "This file has more than 5 MB, so nothing was changed.",
    next: "Use a smaller one.",
};
pub const TOO_MANY_PIXELS: Refusal = Refusal {
    reason: "picture_too_many_pixels",
    message: "This image has more than 25 million pixels, or a side longer than 16,384, so nothing \
              was changed.",
    next: "Use a smaller one, such as 1000 by 1000 pixels.",
};
