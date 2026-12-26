//! Makes a small square of our own out of an image that someone sent. Anyone with an account can
//! send one, so the file is looked at as an attack: nothing is unpacked before its size is known,
//! and nothing of the file is kept. What it says about its place, its camera or its author is
//! gone, because only the points of the square are written anew.
//!
//! The most that this takes at once, measured on images made for it: 300 MB and two
//! seconds. `unpack` lets one image at a time do that.
use std::io::Cursor;

use image::codecs::jpeg::{JpegDecoder, JpegEncoder};
use image::codecs::png::{PngDecoder, PngEncoder};
use image::codecs::webp::WebPDecoder;
use image::{
    DynamicImage, ExtendedColorType, GenericImageView, ImageDecoder, ImageEncoder, ImageError,
    Limits, Rgba, RgbaImage,
};

use crate::platform::Failure;

/// The most that a file may have. A client checks the same before it sends one.
pub(super) const MOST_BYTES: usize = 5 * 1024 * 1024;
/// The most points an image may have. A phone takes photos with up to 24 million.
const MOST_PIXELS: u64 = 25_000_000;
/// The longest side, which is what WebP can have at most.
const LONGEST_SIDE: u32 = 16_384;
/// What a decoder may need for itself, beside the image that it unpacks.
const FOR_ITSELF: u64 = 32 * 1024 * 1024;
/// A picture is shown up to 64 points wide, on screens with up to four pixels for a point.
const SIDE: u32 = 256;
const QUALITY: u8 = 88;

/// What is saved and served.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Picture {
    /// Its media type.
    pub(crate) kind: &'static str,
    pub(crate) bytes: Vec<u8>,
}

/// It takes as long as a big image needs, so call it where nobody else waits for the thread.
pub(crate) fn read(file: &[u8]) -> Result<Picture, Failure> {
    if file.len() > MOST_BYTES {
        return Err(Failure::PictureTooLarge);
    }
    // What the file begins with decides, never what someone calls it.
    let image = match file {
        [0x89, b'P', b'N', b'G', ..] => png(file)?,
        [0xff, 0xd8, 0xff, ..] => jpeg(file)?,
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => webp(file)?,
        _ => return Err(Failure::InvalidPicture),
    };
    written(&image)
}

/// Whatever a decoder does not like is the fault of the file.
#[expect(clippy::needless_pass_by_value, reason = "it is for `map_err`")]
fn unreadable(error: ImageError) -> Failure {
    tracing::debug!(%error, "Refused a picture");
    Failure::InvalidPicture
}

fn png(file: &[u8]) -> Result<RgbaImage, Failure> {
    let mut limits = Limits::no_limits();
    // Also for what it packs beside the image, such as a profile of its colours.
    limits.max_alloc = Some(FOR_ITSELF);
    let decoder = PngDecoder::with_limits(Cursor::new(file), limits).map_err(unreadable)?;
    square(decoder)
}

fn jpeg(file: &[u8]) -> Result<RgbaImage, Failure> {
    // The decoder paints what is missing grey.
    if !ends(file) {
        return Err(Failure::InvalidPicture);
    }
    // It gives up after 100 scans, each of which goes over the whole image.
    square(JpegDecoder::new(Cursor::new(file)).map_err(unreadable)?)
}

/// Whether the end of a JPEG comes after all of its parts. Other parts can hold a small picture with
/// an end of its own, and phones put a film behind the photo, so go from one to the next.
fn ends(file: &[u8]) -> bool {
    // After the two bytes that begin it.
    let mut at = 2;
    while let Some(rest) = file.get(at..) {
        // Within a scan these belong to the image, and anywhere else to nothing.
        let next = rest
            .windows(2)
            .position(|two| two[0] == 0xff && !matches!(two[1], 0x00 | 0xd0..=0xd7 | 0xff));
        let Some(next) = next else { return false };
        match rest[next..] {
            [_, 0xd9, ..] => return true,
            // The only other one that says nothing about its length.
            [_, 0x01, ..] => at += next + 2,
            [_, _, high, low, ..] => at += next + 2 + usize::from(u16::from_be_bytes([high, low])),
            _ => return false,
        }
    }
    false
}

fn webp(file: &[u8]) -> Result<RgbaImage, Failure> {
    // A file can say how big it is and then hold an image that is bigger. The decoder makes room
    // for that one before it compares the two, so look at every image that begins in the file.
    for at in file.windows(18).filter(|at| at.starts_with(b"VP8 ")) {
        if at[11..14] == [0x9d, 0x01, 0x2a] {
            let side = |low, high| u32::from(u16::from_le_bytes([low, high]) & 0x3fff);
            fits(side(at[14], at[15]), side(at[16], at[17]))?;
        }
    }
    let decoder = WebPDecoder::new(Cursor::new(file)).map_err(unreadable)?;
    if decoder.has_animation() {
        return Err(Failure::InvalidPicture);
    }
    square(decoder)
}

fn fits(width: u32, height: u32) -> Result<(), Failure> {
    let few = u64::from(width) * u64::from(height) <= MOST_PIXELS;
    if few && width <= LONGEST_SIDE && height <= LONGEST_SIDE {
        Ok(())
    } else {
        Err(Failure::PictureTooManyPixels)
    }
}

/// Unpack an image once it is known to fit, and leave a small square of its middle.
fn square(mut decoder: impl ImageDecoder) -> Result<RgbaImage, Failure> {
    let (width, height) = decoder.dimensions();
    fits(width, height)?;
    let turn = decoder.orientation().map_err(unreadable)?;
    let image = DynamicImage::from_decoder(decoder).map_err(unreadable)?;
    // The middle is the same square however the camera was held, so turn only what is left.
    let mut small = DynamicImage::from(shrunk(&image));
    drop(image);
    small.apply_orientation(turn);
    Ok(small.into_rgba8())
}

/// Every point is the average of those it stands for, each as much as it is covered and can be
/// seen. An image that is smaller already stays as big as it is.
fn shrunk(image: &DynamicImage) -> RgbaImage {
    let (width, height) = image.dimensions();
    let from = width.min(height);
    let to = from.min(SIDE);
    let (left, top) = ((width - from) / 2, (height - from) / 2);
    // Both squares are `from * to` long here, so that everything stays whole.
    let covered = |at: u32| {
        let (start, end) = (at * from, (at + 1) * from);
        (start / to..end.div_ceil(to)).map(move |point| {
            let share = end.min((point + 1) * to) - start.max(point * to);
            (point, u64::from(share))
        })
    };
    RgbaImage::from_fn(to, to, |x, y| {
        let (mut colours, mut seen, mut all) = ([0; 3], 0, 0);
        for (row, high) in covered(y) {
            for (column, wide) in covered(x) {
                let Rgba([red, green, blue, alpha]) = image.get_pixel(left + column, top + row);
                let share = high * wide;
                let shows = share * u64::from(alpha);
                for (sum, colour) in colours.iter_mut().zip([red, green, blue]) {
                    *sum += shows * u64::from(colour);
                }
                seen += shows;
                all += share;
            }
        }
        let [red, green, blue] = colours.map(|sum| average(sum, seen));
        Rgba([red, green, blue, average(seen, all)])
    })
}

/// Rounded, and nothing where there is nothing to share.
fn average(sum: u64, shares: u64) -> u8 {
    let rounded = (sum + shares / 2).checked_div(shares).unwrap_or_default();
    u8::try_from(rounded).unwrap_or(u8::MAX)
}

fn written(image: &RgbaImage) -> Result<Picture, Failure> {
    let (width, height) = image.dimensions();
    let mut bytes = Vec::new();
    // JPEG has no way to say that something can be seen through.
    let (kind, written) = if image.pixels().all(|point| point.0[3] == u8::MAX) {
        let opaque: Vec<u8> = image
            .pixels()
            .flat_map(|point| [point.0[0], point.0[1], point.0[2]])
            .collect();
        let encoder = JpegEncoder::new_with_quality(&mut bytes, QUALITY);
        let written = encoder.write_image(&opaque, width, height, ExtendedColorType::Rgb8);
        ("image/jpeg", written)
    } else {
        let encoder = PngEncoder::new(&mut bytes);
        let written = encoder.write_image(image, width, height, ExtendedColorType::Rgba8);
        ("image/png", written)
    };
    written.map_err(|error| {
        tracing::error!(%error, "Could not write a picture");
        Failure::Unavailable
    })?;
    Ok(Picture { kind, bytes })
}

#[cfg(test)]
mod tests;
