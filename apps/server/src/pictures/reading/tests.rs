use std::io::Cursor;

use image::{DynamicImage, GenericImageView, ImageFormat, Rgb, RgbImage, Rgba, RgbaImage};

use super::{MOST_BYTES, Picture, read};
use crate::platform::Failure;

const PROGRESSIVE: &[u8] = include_bytes!("../fixtures/progressive.jpg");
const LOSSY: &[u8] = include_bytes!("../fixtures/lossy.webp");
const MOVING: &[u8] = include_bytes!("../fixtures/moving.webp");

const RED: Rgb<u8> = Rgb([200, 30, 30]);
const BLUE: Rgb<u8> = Rgb([30, 30, 200]);

fn file(image: impl Into<DynamicImage>, format: ImageFormat) -> Vec<u8> {
    let mut file = Cursor::new(Vec::new());
    image.into().write_to(&mut file, format).unwrap();
    file.into_inner()
}

fn seen(picture: &Picture) -> DynamicImage {
    image::load_from_memory(&picture.bytes).unwrap()
}

/// Whether a point looks like this. JPEG does not keep a colour exactly.
fn looks_like(image: &DynamicImage, (x, y): (u32, u32), colour: Rgb<u8>) -> bool {
    let Rgba([red, green, blue, _]) = image.get_pixel(x, y);
    [red, green, blue]
        .iter()
        .zip(colour.0)
        .all(|(is, asked)| is.abs_diff(asked) < 12)
}

/// A PNG that says how big it is and has nothing to show for it.
fn claims(width: u32, height: u32) -> Vec<u8> {
    let mut png = file(RgbImage::new(1, 1), ImageFormat::Png);
    png[16..20].copy_from_slice(&width.to_be_bytes());
    png[20..24].copy_from_slice(&height.to_be_bytes());
    let sum = crc(&png[12..29]);
    png[29..33].copy_from_slice(&sum.to_be_bytes());
    png
}

fn crc(bytes: &[u8]) -> u32 {
    !bytes.iter().fold(!0, |sum, byte| {
        (0..8).fold(sum ^ u32::from(*byte), |sum, _| {
            (sum >> 1) ^ (0xedb8_8320 * (sum & 1))
        })
    })
}

/// A chunk of a PNG, put where the first ones are.
fn with_chunk(png: &[u8], name: [u8; 4], data: &[u8]) -> Vec<u8> {
    let mut chunk = name.to_vec();
    chunk.extend(data);
    let sum = crc(&chunk);
    let length = u32::try_from(data.len()).unwrap().to_be_bytes();
    let (head, rest) = png.split_at(33);
    [head, &length, &chunk, &sum.to_be_bytes(), rest].concat()
}

/// What a phone writes into a photo: that it was held on its side, and where it was taken.
fn with_place(jpeg: &[u8]) -> Vec<u8> {
    let place = b"50.0875N 14.4213E";
    let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x02\0".to_vec();
    exif.extend(b"\x12\x01\x03\0\x01\0\0\0\x06\0\0\0");
    exif.extend(b"\x25\x88\x04\0\x01\0\0\0\x26\0\0\0\0\0\0\0");
    exif.extend(b"\x01\0\x1c\0\x07\0");
    exif.extend(u32::try_from(place.len()).unwrap().to_le_bytes());
    exif.extend(b"\x38\0\0\0\0\0\0\0");
    exif.extend(place);
    let length = u16::try_from(exif.len() + 2).unwrap().to_be_bytes();
    let (start, rest) = jpeg.split_at(2);
    [start, b"\xff\xe1", &length, &exif, rest].concat()
}

#[test]
fn an_image_of_each_kind_becomes_a_small_square() {
    let wide = || RgbImage::from_pixel(900, 600, RED);
    for format in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
        let picture = read(&file(wide(), format)).unwrap();
        assert_eq!(picture.kind, "image/jpeg", "{format:?}");
        let image = seen(&picture);
        assert_eq!(image.dimensions(), (256, 256), "{format:?}");
        assert!(looks_like(&image, (128, 128), RED), "{format:?}");
    }
    for fixture in [PROGRESSIVE, LOSSY] {
        assert_eq!(seen(&read(fixture).unwrap()).dimensions(), (24, 24));
    }
}

#[test]
fn the_middle_of_the_image_stays() {
    let striped = RgbImage::from_fn(
        900,
        300,
        |x, _| {
            if (300..600).contains(&x) { RED } else { BLUE }
        },
    );
    let image = seen(&read(&file(striped, ImageFormat::Png)).unwrap());
    for corner in [(3, 3), (252, 3), (3, 252), (252, 252)] {
        assert!(looks_like(&image, corner, RED), "{corner:?}");
    }
}

#[test]
fn what_can_be_seen_through_stays_so_and_does_not_darken_the_edge() {
    // Whoever draws a logo leaves black behind what nobody sees.
    let logo = RgbaImage::from_fn(511, 511, |x, _| {
        if x < 256 {
            Rgba([0, 0, 0, 0])
        } else {
            Rgba([240, 200, 40, 255])
        }
    });
    let picture = read(&file(logo, ImageFormat::Png)).unwrap();
    assert_eq!(picture.kind, "image/png");
    let image = seen(&picture);
    assert_eq!(image.get_pixel(10, 10).0[3], 0);
    assert_eq!(image.get_pixel(250, 10).0, [240, 200, 40, 255]);
    let edge = (0..256)
        .map(|x| image.get_pixel(x, 10).0)
        .find(|point| (1..255).contains(&point[3]));
    assert_eq!(edge.unwrap()[..3], [240, 200, 40]);
}

#[test]
fn a_photo_stands_upright_and_no_longer_says_where_it_was_taken() {
    // The upper half is red, and the camera was turned to the right.
    let photo = RgbImage::from_fn(64, 64, |_, y| if y < 32 { RED } else { BLUE });
    let photo = with_place(&file(photo, ImageFormat::Jpeg));
    let holds = |bytes: &[u8], text: &[u8]| bytes.windows(text.len()).any(|part| part == text);
    assert!(holds(&photo, b"50.0875N"));
    let picture = read(&photo).unwrap();
    for text in [&b"50.0875N"[..], b"Exif"] {
        assert!(!holds(&picture.bytes, text));
    }
    let image = seen(&picture);
    assert!(looks_like(&image, (56, 32), RED));
    assert!(looks_like(&image, (8, 32), BLUE));
}

#[test]
fn the_same_file_always_becomes_the_same_picture() {
    assert_eq!(read(PROGRESSIVE), read(PROGRESSIVE));
}

#[test]
fn what_is_no_still_image_is_refused() {
    let gif = b"GIF89a\x01\0\x01\0\0\0\0;";
    let svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>";
    let page = b"<!doctype html><title>PNG</title>";
    for file in [
        &b""[..],
        b"\x89PNG\r\n\x1a\n",
        b"\xff\xd8\xff",
        gif,
        svg,
        page,
        MOVING,
    ] {
        assert_eq!(read(file), Err(Failure::InvalidPicture), "{file:?}");
    }
}

/// Phones put a film behind the photo, and a small picture into a part before it. Both are full of
/// what would mean something in the photo itself.
#[test]
fn a_photo_with_something_before_or_behind_it_is_read() {
    let markers = b"\xff\xd9 \xff\xda \xff\xd8 \xff\xe1\xff\xff";
    let ending = b"\xff\xd9";
    let length = u16::try_from(markers.len() + 2).unwrap().to_be_bytes();
    for photo in [
        file(RgbImage::from_pixel(9, 9, RED), ImageFormat::Jpeg),
        PROGRESSIVE.to_vec(),
    ] {
        let (start, rest) = photo.split_at(2);
        let whole = [start, b"\xff\xe5", &length, markers, rest].concat();
        for film in [&b""[..], markers] {
            assert!(read(&[&whole, film].concat()).is_ok(), "{film:?}");
        }
        let without_end = whole.strip_suffix(ending).unwrap();
        assert_eq!(read(without_end), Err(Failure::InvalidPicture));
        // The end of the small picture is not that of the photo.
        let cut = &whole[..whole.len() - 9];
        assert_eq!(read(cut), Err(Failure::InvalidPicture));
    }
}

#[test]
fn a_file_that_was_cut_off_is_refused() {
    let shade = |value: u32| u8::try_from(value % 251).unwrap();
    let photo = RgbImage::from_fn(200, 200, |x, y| Rgb([shade(x * y), 90, shade(x)]));
    for format in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
        let whole = file(photo.clone(), format);
        assert!(read(&whole).is_ok());
        for part in [whole.len() / 2, whole.len() * 9 / 10] {
            let cut = read(&whole[..part]);
            assert_eq!(cut, Err(Failure::InvalidPicture), "{format:?} {part}");
        }
    }
}

/// It never panics either, which would take a thread with it.
#[test]
fn damage_anywhere_in_a_file_is_survived() {
    let png = file(RgbImage::from_pixel(40, 24, RED), ImageFormat::Png);
    for whole in [&*png, PROGRESSIVE, LOSSY, MOVING] {
        for at in 0..whole.len() {
            for with in [0, 0x7f, 0xff] {
                let mut damaged = whole.to_vec();
                damaged[at] = with;
                let _ = read(&damaged);
            }
        }
    }
}

#[test]
fn a_file_with_too_many_bytes_is_not_looked_at() {
    let mut image = file(RgbImage::new(1, 1), ImageFormat::Png);
    image.resize(MOST_BYTES, 0);
    assert!(read(&image).is_ok());
    image.push(0);
    assert_eq!(read(&image), Err(Failure::PictureTooLarge));
}

/// Each of these has a few hundred bytes. If one were unpacked, the answer would be that it is
/// damaged, because there is nothing to unpack.
#[test]
fn an_image_that_would_be_huge_is_refused_before_it_is_unpacked() {
    for (width, height) in [(5000, 5001), (100_000, 100_000), (16_385, 1), (1, 16_385)] {
        let refused = read(&claims(width, height));
        assert_eq!(
            refused,
            Err(Failure::PictureTooManyPixels),
            "{width}×{height}"
        );
    }
    // As many as there may be, so this one was looked into.
    assert_eq!(read(&claims(5000, 5000)), Err(Failure::InvalidPicture));

    let mut jpeg = PROGRESSIVE.to_vec();
    let frame = jpeg.windows(2).position(|at| at == b"\xff\xc2").unwrap();
    jpeg[frame + 5..frame + 9].copy_from_slice(b"\xff\xff\xff\xff");
    assert_eq!(read(&jpeg), Err(Failure::PictureTooManyPixels));

    let mut webp = LOSSY.to_vec();
    webp[26..30].copy_from_slice(b"\xff\x3f\xff\x3f");
    assert_eq!(read(&webp), Err(Failure::PictureTooManyPixels));
}

/// A WebP says twice how big it is. What it says first is small here, and the decoder makes room
/// for the second before it compares them.
#[test]
fn a_webp_that_hides_a_huge_image_behind_a_small_one_is_refused() {
    let mut image = LOSSY[12..].to_vec();
    image[14..18].copy_from_slice(b"\xff\x3f\xff\x3f");
    let mut body = b"WEBPVP8X\x0a\0\0\0\0\0\0\0".to_vec();
    body.extend(b"\x27\0\0\x17\0\0");
    body.extend(image);
    let length = u32::try_from(body.len()).unwrap().to_le_bytes();
    let webp = [&b"RIFF"[..], &length, &body].concat();
    assert_eq!(read(&webp), Err(Failure::PictureTooManyPixels));
}

/// Every scan goes over the whole image again, and one that changes nothing takes a few bytes.
#[test]
fn a_jpeg_that_draws_itself_over_and_over_is_refused() {
    let scan = PROGRESSIVE
        .windows(2)
        .rposition(|at| at == b"\xff\xda")
        .unwrap();
    let (start, last) = PROGRESSIVE.split_at(scan);
    let again = &last[..last.len() - 2];
    let repeated = |times| [start, &again.repeat(times), b"\xff\xd9"].concat();
    assert!(read(&repeated(1)).is_ok());
    assert_eq!(read(&repeated(5000)), Err(Failure::InvalidPicture));
}

/// Colours that unpack to far more than the file has.
#[test]
fn what_a_png_packs_beside_its_image_is_not_unpacked_without_end() {
    let png = file(RgbImage::from_pixel(9, 9, RED), ImageFormat::Png);
    // A stream of zeros, which is the longest that fits into so few bytes.
    let mut zeros = file(RgbImage::new(16_000, 1500), ImageFormat::Png);
    let data = zeros.windows(4).position(|at| at == b"IDAT").unwrap();
    let length = u32::from_be_bytes(zeros[data - 4..data].try_into().unwrap()) as usize;
    zeros.drain(..data + 4);
    zeros.truncate(length);
    let profile = [&b"p\0\0"[..], &zeros].concat();
    let read = read(&with_chunk(&png, *b"iCCP", &profile));
    assert!(matches!(read, Ok(_) | Err(Failure::InvalidPicture)));
}
