//! What an edit did to each record in a terminal.
use serde_json::Value;

use super::{also, also_changed, changes, name, records};
use crate::ask::text;
use crate::output::Here;
use crate::text::{Row, Text};

pub(super) fn edited(answer: &Value, here: &Here) -> Text {
    let records = records(answer);
    let next = match records {
        [record] => format!("record show {}", text(&record["id"])),
        _ => "record show ID".to_owned(),
    };
    let says = |record: &Value| {
        if record["conflicts"].is_array() {
            format!(
                "{} has disputed lines. The saved lines stayed and all other changes were saved",
                name(record)
            )
        } else if changes(answer, &record["replaced"]).is_empty() {
            format!("{} said this already", name(record))
        } else {
            let version = &record["version"];
            format!("Changed {}, which is version {version} now", name(record))
        }
    };
    let changes = |record: &Value| {
        let mut rows = changes(answer, &record["replaced"]);
        for both in record["conflicts"].as_array().into_iter().flatten() {
            for (key, label) in [("saw", "Before"), ("saved", "Saved"), ("want", "Yours")] {
                rows.push(Row::new(label, both[key].as_str().unwrap_or("(deleted)")));
            }
        }
        rows
    };
    let done = if let [record] = records {
        Text::done(&says(record)).rows(&changes(record))
    } else {
        let many = Text::done(&format!("Saved {} records", records.len()));
        let all = records.iter();
        all.fold(many, |text, one| text.line(&says(one)).rows(&changes(one)))
    };
    let done = done.rows(&also(answer).collect::<Vec<_>>());
    let done = also_changed(done, answer);
    done.next(&here.command(&next))
}

pub(super) fn consequence(done: Text, answer: &Value, one: &Value, what: &str) -> Text {
    let name = name(one);
    let id = text(&one["id"]);
    let day = text(&one["effect"]["day"]);
    let line = match what {
        "deleted" => format!("Moved {name} to the trash"),
        "finished" => format!("Finished {name}"),
        "added" => format!("Added {name}, due {day}"),
        "restored" => format!("Restored {name}, due {day}"),
        _ => format!("Changed {name}"),
    };
    let done = done.line(&format!("{line} ({id})"));
    if what == "edited" {
        done.rows(&changes(answer, &one["replaced"]))
    } else {
        done
    }
}
