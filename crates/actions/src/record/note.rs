//! Append without a read of the text that could be out of date by the save.
use super::{EDITORS, find::found, names::Names, nowhere, save::save};
use crate::action::{Action, Argument, Effect, Group, Need, Run};
use crate::outcome::Outcome;
use crate::work::Work;
use serde_json::{Value, json};

pub const GROUP: Group = Group {
    name: "note",
    about: "Write notes.",
    actions: &[APPEND],
    refusals: super::GROUP.refusals,
};

/// How to write the text of a note, for those who ask what a note has.
pub(super) const MENTIONS: &str = "Markdown. @[contact:ID] mentions a contact, and company, deal \
    or member in its place another one. It shows the name of today";

pub const APPEND: Action = Action {
    name: "append",
    about: "Adds Markdown at the end without a version.",
    more: "",
    arguments: &[
        Argument::text("note", "NOTE", "Title or ID").needed(Need::Required),
        Argument::text(
            "text",
            "TEXT",
            "New paragraph or list items. @[contact:ID] mentions one",
        )
        .needed(Need::Required),
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(append(work))),
};

async fn append(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    work.changes(&place, EDITORS)?;
    let given = work.text("note").unwrap_or_default();
    let (id, kind) = found(work, &place, &["note"], given).await?;
    if kind.is_some_and(|k| k != "note") {
        return Err(nowhere(work).into());
    }
    work.looks(format!("record show {id}"));
    let records = vec![json!({"kind":"note","id":id,"append":work.given("text")})];
    let saved = save(work, &place, &mut Names::new(&place), records).await?;
    Ok(json!({"workspace":place.shown,"change":saved["mark"],
        "record":{"id":id,"kind":"note","version":saved["records"][0]["version"]}}))
}
