//! Finishing is one decision. Only the server knows whether it still changes anything.
use serde_json::{Value, json};

use super::{
    EDITORS,
    changes::PART,
    find::found,
    names::{Names, all},
    nowhere, read,
    save::save,
};
use crate::action::{Action, Argument, Effect, Group, Kind, Need, Run};
use crate::outcome::{Outcome, Problem};
use crate::work::Work;

pub const GROUP: Group = Group {
    name: "task",
    about: "Finish or reopen tasks.",
    actions: &[FINISH, REOPEN],
    refusals: super::GROUP.refusals,
};

pub const FINISH: Action = Action {
    name: "finish",
    about: "Finishes tasks and names deals left without a next step.",
    more: "",
    arguments: &[
        Argument::new("tasks", "TASK", Kind::Texts, "Titles or IDs").needed(Need::Required)
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: EDITORS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(change(work, true))),
};

pub const REOPEN: Action = Action {
    name: "reopen",
    about: "Reopens finished tasks.",
    run: Run::Everywhere(|work| Box::pin(change(work, false))),
    ..FINISH
};

async fn change(work: &mut Work<'_>, finish: bool) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    work.changes(&place, EDITORS)?;
    let given = work.texts("tasks");
    if given.is_empty() || given.len() > 500 {
        return Err(
            Problem::new("usage", "Give one to 500 tasks.", "Use task titles or IDs.").into(),
        );
    }
    let mut ids = Vec::new();
    for task in given {
        let (id, kind) = found(work, &place, &["task"], task).await?;
        if kind.as_deref().is_some_and(|kind| kind != "task") {
            return Err(nowhere(work).into());
        }
        let id = Value::String(id);
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    let mut names = Names::new(&place);
    for chunk in ids.iter().collect::<Vec<_>>().chunks(PART) {
        names.learn(&read(work, &place, chunk, None).await?);
        for id in chunk {
            let record = names
                .record_of(id)
                .filter(|r| r["kind"] == "task")
                .ok_or_else(|| nowhere(work))?;
            if !record["trashed_at"].is_null() {
                return Err(Problem::new(
                    "in_trash",
                    "This task is in the trash.",
                    work.said("Bring it back with {record restore} first."),
                )
                .into());
            }
        }
    }
    work.looks("record list task".to_owned());
    let records = ids
        .iter()
        .map(|id| json!({"kind":"task","id":id,"finish":finish}))
        .collect();
    let saved = save(work, &place, &mut names, records).await?;
    let deals = all(&saved["without_next_step"]);
    // The change is safe even if a name cannot be looked up afterwards.
    for chunk in deals.iter().collect::<Vec<_>>().chunks(PART) {
        names.learn(&read(work, &place, chunk, None).await.unwrap_or_default());
    }
    let records: Vec<_> = all(&saved["records"])
        .iter()
        .map(|r| {
            let mut task = names.name_of(&r["id"]);
            task["version"] = r["version"].clone();
            task["changed"] = (!all(&r["replaced"]).is_empty()).into();
            task
        })
        .collect();
    let mut answer = json!({"workspace":place.shown,"change":saved["mark"],"records":records});
    if finish {
        answer["without_next_step"] = deals.iter().map(|id| names.name_of(id)).collect();
    }
    Ok(answer)
}
