//! The record of this checkout: one line of JSON for every call, for whoever checks it later.
use std::fs::OpenOptions;
use std::io::{self, Write};
use std::path::Path;

use serde_json::{Value, json};
use snowblocks_cli::{Call, Values, is_secret};
use tracing_subscriber::fmt::format::Writer;
use tracing_subscriber::fmt::time::{FormatTime, SystemTime};

/// Add what `person` did to the end of the record in `folder`.
pub(crate) fn keep(
    call: &Call,
    person: Option<&str>,
    folder: &Path,
    answer: &Value,
    exit_code: u8,
) -> io::Result<()> {
    let mut time = String::new();
    SystemTime
        .format_time(&mut Writer::new(&mut time))
        .map_err(io::Error::other)?;
    let filled: Values = call
        .sent
        .iter()
        .filter(|(name, value)| call.given.get(*name) != Some(value))
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect();
    let mut entry = json!({
        "time": time,
        "as": person,
        "command": call.command,
        "instance": call.instance,
        "given": call.given,
        "filled": filled,
        "exit_code": exit_code,
        "answer": answer,
    });
    // It repeats what was sent, in one text.
    if let Some(answer) = entry["answer"].as_object_mut() {
        answer.remove("repeat");
        if call.mistyped {
            // What nobody could read may hold a secret in the wrong place, and this repeats it.
            answer.remove("message");
        }
    }
    hide(&mut entry);

    std::fs::create_dir_all(folder)?;
    let mut options = OpenOptions::new();
    options.append(true).create(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    // In one write, because other commands add theirs at the same time.
    options
        .open(folder.join("record.jsonl"))?
        .write_all(format!("{entry}\n").as_bytes())
}

/// Only text is ever secret. A session says with `current` whether it is this one.
fn hide(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            for (name, value) in fields {
                if is_secret(name) && value.is_string() {
                    *value = "(hidden)".into();
                } else {
                    hide(value);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(hide),
        _ => {}
    }
}
