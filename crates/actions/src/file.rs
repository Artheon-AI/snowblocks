//! Transfers use local paths in a terminal. Lookups and the save are ordinary record actions.
use crate::record::{find, read};
use crate::work::{MEMBERS, Place};
use crate::{Action, Argument, Effect, Group, Kind, Need, Outcome, Problem, Refusal, Run, Work};
use serde_json::{Value, json};

/// So long a name can be, in bytes, on every system that we run on.
const LONGEST: usize = 255;

/// The name that a file from another person gets on this machine. It stays as close to theirs as
/// every system allows, and is never a way to another folder, a device or a hidden file.
#[must_use]
pub fn download_name(name: &str) -> String {
    let safe: String = name
        .trim_end_matches(['.', ' '])
        .chars()
        .enumerate()
        .map(|(at, sign)| match sign {
            '.' if at == 0 => '_',
            sign if is_unsafe(sign) => '_',
            sign => sign,
        })
        .collect();
    if safe.chars().all(|sign| matches!(sign, '_' | '.' | ' ')) {
        return "download".to_owned();
    }
    let device = if is_device(&safe) { "_" } else { "" };
    with_suffix(&format!("{device}{safe}"), "")
}

/// The last ones turn the order around, so that a program can look like a picture.
fn is_unsafe(sign: char) -> bool {
    sign.is_control()
        || matches!(
            sign,
            '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*'
                | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
        )
}

/// Windows takes these for devices, also with an ending.
fn is_device(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default();
    let stem = stem.trim_end_matches(' ').to_ascii_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"));
    matches!(&*stem, "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$")
        || port.is_some_and(|port| {
            let mut signs = port.chars();
            matches!(signs.next(), Some('1'..='9' | '¹' | '²' | '³')) && signs.next().is_none()
        })
}

/// The name with this before its ending. One that gets too long loses the end of its words and
/// keeps its ending, because that says what opens it.
#[must_use]
pub fn with_suffix(name: &str, suffix: &str) -> String {
    let (words, ending) = match name.rfind('.') {
        None | Some(0) => (name, ""),
        Some(at) => name.split_at(at),
    };
    let room = LONGEST - suffix.len();
    // So long, it is no ending.
    let (words, ending) = if ending.len() < room / 2 {
        (words, ending)
    } else {
        (name, "")
    };
    let end = words.floor_char_boundary(room - ending.len());
    let kept = if end < words.len() {
        words[..end].trim_end_matches(['.', ' '])
    } else {
        words
    };
    format!("{kept}{suffix}{ending}")
}

pub const TEXT_LIMIT: usize = 20_000;

const ABOUT: Argument = Argument::text(
    "about",
    "RECORD",
    "ID, link or name of a contact, company or deal",
)
.needed(Need::Required);
/// A terminal repeats the option. A tool has `also`, which keeps the first one simple.
const ABOUTS: Argument = Argument::new(
    "about",
    "RECORD",
    Kind::Texts,
    "ID, link or name of a contact, company or deal. Give it again for another one",
)
.needed(Need::Required);
const FILE: Argument =
    Argument::text("file", "FILE", "ID or name of the file").needed(Need::Required);

pub const GROUP: Group = Group {
    name: "file",
    about: "Put files on records and download them.",
    actions: &[ADD, GET],
    refusals: &[
        Refusal {
            reason: "file_too_large",
            message: "The file is larger than 25 MB.",
            next: "Choose a smaller file.",
        },
        Refusal {
            reason: "upload_idle",
            message: "Nothing arrived for 30 seconds.",
            next: "Check the connection and try again.",
        },
        Refusal {
            reason: "file_unavailable",
            message: "This file is unavailable.",
            next: "Check the workspace and the file ID.",
        },
        Refusal {
            reason: "file_trashed",
            message: "This file is in the trash.",
            next: "Restore it before downloading it.",
        },
        Refusal {
            reason: "file_missing",
            message: "This file is missing.",
            next: "Ask whoever runs the instance to check the folder of files.",
        },
        Refusal {
            reason: "no_room",
            message: "This server has no room for more files.",
            next: "Ask whoever runs the instance to free space on the disk.",
        },
        Refusal {
            reason: "no_file_folder",
            message: "This server has no usable folder for files.",
            next: "Ask whoever runs the instance to check the folder of files.",
        },
    ],
};

const EDITORS: &str = "Only the Owner, Admins and Editors can add files.";

pub const ADD: Action = Action {
    name: "add",
    about: "Adds one or more files to a contact, company or deal.",
    more: "",
    arguments: &[
        Argument::new(
            "paths",
            "PATH",
            Kind::Texts,
            "Files on this machine, up to 25 MB each",
        )
        .needed(Need::Required),
        ABOUTS,
    ],
    in_workspace: true,
    operations: &["uploadFile", "saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: Some("record list file"),
    run: Run::Transfer(
        |work| Box::pin(add(work)),
        &[
            Argument::text("name", "NAME", "File name, no path").needed(Need::Required),
            ABOUT,
            Argument::new("also", "RECORD", Kind::Texts, "Other records"),
            Argument::text(
                "text",
                "TEXT",
                "Up to 20000 characters. Omit for a terminal command",
            ),
        ],
    ),
};
pub const GET: Action = Action {
    name: "get",
    about: "Downloads one file without replacing anything.",
    more: "",
    arguments: &[
        FILE,
        Argument::text(
            "to",
            "PATH",
            "New path or existing folder, by default the current folder",
        ),
    ],
    in_workspace: true,
    operations: &["downloadFile"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Transfer(|work| Box::pin(get(work)), &[FILE]),
};

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let first = work.text("about").unwrap_or_default();
    let all = [vec![first], work.texts("also")].concat();
    let about = subjects(work, &place, &all).await?;
    let name = work.text("name").unwrap_or_default();
    if name.trim().is_empty() || name.chars().count() > 255 || name.chars().any(char::is_control) {
        return Err(Problem::new(
            "invalid_name",
            "The file needs a name.",
            "Give one line of 1 to 255 characters.",
        )
        .into());
    }
    let text = work.text("text");
    if text.is_some_and(|s| s.chars().count() > TEXT_LIMIT) {
        return Err(Problem::new(
            "text_too_long",
            "The most is 20,000 characters.",
            "With a terminal, omit text for an upload command.",
        )
        .into());
    }
    let result = work
        .call(
            "uploadFile",
            json!({"workspace":place.context,"name":name,"about":about,"text":text}),
        )
        .await?;
    if let Some(upload) = result["upload"].as_str() {
        attach(
            work,
            &place,
            &about,
            &[(name.to_owned(), upload.to_owned())],
        )
        .await
    } else {
        Ok(result)
    }
}

async fn get(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let record = resolve(work, &place).await?;
    work.call(
        "downloadFile",
        json!({"workspace":place.context,"id":record["id"]}),
    )
    .await
}

pub fn needs_upload() -> Problem {
    Problem::new(
        "upload_required",
        "A file needs its content.",
        "Use file add PATH --about RECORD in a terminal.",
    )
}

/// Resolve by ID too, so that a link gets the right kind and a download gets today's name.
///
/// # Errors
/// Fails if the record is ambiguous, inaccessible or of the wrong kind.
pub async fn resolve(work: &mut Work<'_>, place: &Place) -> Result<Value, Outcome> {
    lookup(work, place, false, work.text("file").unwrap_or_default()).await
}

/// The records that a file is about, each once.
///
/// # Errors
/// Fails like `resolve`, and for more than 50.
pub async fn subjects(
    work: &mut Work<'_>,
    place: &Place,
    given: &[&str],
) -> Result<Vec<Value>, Outcome> {
    if given.len() > 50 {
        return Err(Problem::new("usage", "Too many records.", "Give up to 50 records.").into());
    }
    let mut about = Vec::new();
    for one in given {
        let one = lookup(work, place, true, one).await?;
        if !about.contains(&one) {
            about.push(one);
        }
    }
    Ok(about)
}

async fn lookup(
    work: &mut Work<'_>,
    place: &Place,
    about: bool,
    given: &str,
) -> Result<Value, Outcome> {
    let kinds: &[&str] = if about {
        work.changes(place, EDITORS)?;
        &["contact", "company", "deal"]
    } else {
        &["file"]
    };
    let (id, _) = find::found(work, place, kinds, given).await?;
    let result = read(work, place, &[&Value::from(id)], None).await?;
    let record = &result["records"][0];
    if !kinds.contains(&crate::text(&record["kind"])) {
        return Err(Problem::new(
            "no_record",
            "There is no such record here.",
            "Check the workspace and record ID.",
        )
        .into());
    }
    if about {
        Ok(json!({"id":record["id"],"kind":record["kind"]}))
    } else {
        Ok(record.clone())
    }
}

/// A batch of uploads becomes one change, with one operation ID for a lost answer.
///
/// # Errors
/// Fails when the server cannot save the files together.
pub async fn attach(
    work: &mut Work<'_>,
    place: &Place,
    about: &[Value],
    files: &[(String, String)],
) -> Result<Value, Outcome> {
    let records: Vec<_> = files
        .iter()
        .map(|(name, upload)| {
            json!({
                "kind":"file","upload":upload,"add":{"name":name,"about":about}
            })
        })
        .collect();
    work.looks("record list file".to_owned());
    let mut saved = work
        .call(
            "saveRecords",
            json!({"workspace":place.context,"records":records}),
        )
        .await?;
    if let Some(records) = saved["records"].as_array_mut() {
        for (one, (name, _)) in records.iter_mut().zip(files) {
            one["name"] = name.clone().into();
        }
    }
    Ok(
        json!({"kind":"file","workspace":place.shown,"change":saved["mark"],"records":saved["records"]}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_from_another_person_is_one_safe_name_and_keeps_its_ending() {
        for (theirs, here) in [
            ("Offer.pdf", "Offer.pdf"),
            ("Nabídka č. 4.pdf", "Nabídka č. 4.pdf"),
            ("What next?.pdf", "What next_.pdf"),
            ("Q4: offer/terms.pdf", "Q4_ offer_terms.pdf"),
            ("../../x", "_._.._x"),
            ("C:\\folder\\file.txt", "C__folder_file.txt"),
            ("x.txt:stream", "x.txt_stream"),
            (".profile", "_profile"),
            ("a\0b\nc", "a_b_c"),
            ("offer\u{202e}fdp.exe", "offer_fdp.exe"),
            ("offer.pdf. .", "offer.pdf"),
            ("CON.pdf", "_CON.pdf"),
            ("Nul", "_Nul"),
            ("COM¹.log", "_COM¹.log"),
            ("lpt9 .pdf", "_lpt9 .pdf"),
            ("Contact.pdf", "Contact.pdf"),
            ("COM10.log", "COM10.log"),
            ("..", "download"),
            ("...", "download"),
            ("/", "download"),
            ("", "download"),
        ] {
            assert_eq!(download_name(theirs), here, "{theirs:?}");
        }
    }

    #[test]
    fn a_long_name_loses_words_and_never_its_ending() {
        let long = format!("{}.pdf", "見積".repeat(125));
        for (suffix, name) in [
            ("", download_name(&long)),
            (" (12)", with_suffix(&long, " (12)")),
        ] {
            assert!(name.len() <= LONGEST && name.len() > LONGEST - 4, "{name}");
            assert!(
                name.ends_with(&format!("見{suffix}.pdf"))
                    || name.ends_with(&format!("積{suffix}.pdf"))
            );
        }
        let odd = format!("a.{}", "b".repeat(300));
        assert_eq!(download_name(&odd).len(), LONGEST);
    }
}
