//! Change exactly the set chosen by the caller. Names and conditions go
//! through the same resolution as a single save and a list.
use super::{ANY, EDITORS, KIND, Names, asked, changes, find};
use crate::action::{Action, Argument, Effect, Kind, Run};
use crate::outcome::{Outcome, Problem};
use crate::work::Work;
use serde_json::{Value, json};

pub const CHANGE: Action = Action {
    name: "change",
    about: "Set fields or move selected records to the trash.",
    more: "Use {where} as in {record list}, or give {ids}. Agents must give the exact {count}. Above 500 records, follow progress with {job show}.",
    arguments: &[
        KIND,
        Argument::new("ids", "ID", Kind::Texts, "Record IDs or names")
            .not_with(&["where", "any", "search", "all"]),
        Argument::new("where", "CONDITION", Kind::Texts, "All must fit"),
        ANY,
        Argument::text("search", "WORDS", "Words to find"),
        Argument::flag("all", "Every record of this kind")
            .not_with(&["where", "any", "search", "ids"]),
        Argument::new("count", "NUMBER", Kind::Count, "Expected number of records"),
        Argument::new(
            "set",
            "set FIELD=VALUE",
            Kind::Fields,
            "Fields and their new values",
        )
        .not_with(&["trash"]),
        Argument::flag("trash", "Move to the trash"),
    ],
    in_workspace: true,
    operations: &["changeRecords"],
    effect: Effect::Removes,
    who: EDITORS,
    look: Some("job show"),
    run: Run::Everywhere(|work| Box::pin(change(work))),
};

async fn change(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    work.changes(&place, EDITORS)?;
    let kind = work.text("kind").unwrap_or_default();
    let mut names = Names::new(&place);
    names.describe(work, kind).await?;
    let mut input = json!({"workspace":place.context,"kind":kind,"count":work.given("count")});
    let ids = work.texts("ids");
    if ids.is_empty() {
        let mut query = asked(work, &mut names, kind).await?;
        if !work.flag("all")
            && work.texts("where").is_empty()
            && work.texts("any").is_empty()
            && work.text("search").is_none_or(|s| s.trim().is_empty())
        {
            return Err(Problem::new(
                "usage",
                "No records were selected.",
                work.said("Give {where}, {search}, {ids} or {all}."),
            )
            .into());
        }
        for key in ["where", "any", "search"] {
            input[key] = query[key].take();
        }
    } else {
        let mut selected = Vec::new();
        for given in ids {
            let (id, _) = find::found(work, &place, &[kind], given).await?;
            selected.push(id);
        }
        input["ids"] = selected.into();
    }
    if work.flag("trash") {
        input["trash"] = true.into();
    } else {
        let set = changes::drafted(work, &mut names, kind, work.given("set"), true).await?;
        if set.is_empty() {
            return Err(Problem::new(
                "usage",
                "There is no change.",
                work.said("Give {set} or {trash}."),
            )
            .into());
        }
        input["set"] = set.into();
    }
    let mut answer = work.call("changeRecords", input).await?;
    answer["workspace"] = place.shown;
    Ok(answer)
}

/// A column such as the job title is one value per main link.
pub(super) fn column(names: &Names<'_>, kind: &str, key: &str) -> Option<Value> {
    let (field, "") = super::condition::named(kind, &names.listed(kind), key).ok()? else {
        return None;
    };
    (field["type"] == "text"
        && names
            .fields(kind)
            .iter()
            .any(|link| super::names::all(&link["parts"]).contains(&field)))
    .then_some(field)
}
