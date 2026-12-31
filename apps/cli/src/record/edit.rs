//! What an edit did to each record in a terminal.
use serde_json::Value;

use super::{also, also_changed, changes, name, records};
use crate::ask::text;
use crate::output::Here;
use crate::text::Text;

pub(super) fn edited(answer: &Value, here: &Here) -> Text {
    let records = records(answer);
    let next = match records {
        [record] => format!("record show {}", text(&record["id"])),
        _ => "record show ID".to_owned(),
    };
    let says = |record: &Value| {
        if changes(answer, &record["replaced"]).is_empty() {
            format!("{} said this already", name(record))
        } else {
            let version = &record["version"];
            format!("Changed {}, which is version {version} now", name(record))
        }
    };
    let changes = |record: &Value| changes(answer, &record["replaced"]);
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
