//! The photo of a person and the picture of a workspace. Someone sends any image, the server makes
//! a small square of its own out of it, and only that is saved and served.
mod http;
mod reading;
mod receiving;
mod saved;

pub use saved::{SetPhoto, SetWorkspacePicture};

pub(crate) use self::http::{brings_a_file, routes};
#[cfg(test)]
pub(crate) use {
    reading::{Picture, read},
    saved::{load, set_photo, set_workspace_picture},
};
