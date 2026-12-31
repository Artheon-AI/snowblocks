//! Transfers use local paths in a terminal. Lookups and the save are ordinary record actions.
use crate::record::{find, read};
use crate::work::{MEMBERS, Place};
use crate::{Action, Argument, Effect, Group, Kind, Need, Outcome, Problem, Refusal, Run, Work};
use serde_json::{Value, json};

/// A name from another person must be a single ordinary component on every system.
/// Windows also treats device names with extensions as devices.
pub fn download_name(name: &str) -> &str {
    if name.is_empty()
        || name.len() > 255
        || name.ends_with(['.', ' '])
        || name.contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
        || name.chars().any(char::is_control)
    {
        return "download";
    }
    let stem = name.split_once('.').map_or(name, |(stem, _)| stem);
    let stem = stem.trim_end_matches(' ').to_ascii_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"));
    if matches!(
        stem.as_str(),
        "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$"
    ) || port.is_some_and(|n| {
        matches!(
            n,
            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
        )
    }) {
        "download"
    } else {
        name
    }
}

const LOCAL: Run =
    Run::InATerminal("This takes a local path. Agents have no file transfer tool yet.");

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
            reason: "file_missing",
            message: "This file is missing.",
            next: "Ask whoever runs the instance to check the folder of files.",
        },
        Refusal {
            reason: "no_file_folder",
            message: "This server has no usable folder for files.",
            next: "Ask whoever runs the instance to check the folder of files.",
        },
    ],
};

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
        Argument::text(
            "about",
            "RECORD",
            "ID, link or name of a contact, company or deal",
        )
        .needed(Need::Required),
    ],
    in_workspace: true,
    operations: &["uploadFile", "saveRecords"],
    effect: Effect::Changes,
    who: "Only the Owner, Admins and Editors can add files.",
    look: Some("record list file"),
    run: LOCAL,
};
pub const GET: Action = Action {
    name: "get",
    about: "Downloads one file without replacing anything.",
    more: "",
    arguments: &[
        Argument::text("file", "FILE", "ID or name of the file").needed(Need::Required),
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
    run: LOCAL,
};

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
pub async fn resolve(work: &mut Work<'_>, place: &Place, about: bool) -> Result<Value, Outcome> {
    let (argument, kinds): (_, &[&str]) = if about {
        work.changes(place, ADD.who)?;
        ("about", &["contact", "company", "deal"])
    } else {
        ("file", &["file"])
    };
    let given = work.text(argument).unwrap_or_default();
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
    about: &Value,
    files: &[(String, String)],
) -> Result<Value, Outcome> {
    let records: Vec<_> = files
        .iter()
        .map(|(name, upload)| {
            json!({
                "kind":"file","upload":upload,"add":{"name":name,"about":[about]}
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
