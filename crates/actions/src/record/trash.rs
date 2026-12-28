//! Takes changes back, brings records back from the trash and erases them for good.
use std::collections::HashSet;

use serde_json::{Value, json};

use super::changes::{MOST_NAMED, given_ids, moved, save_with};
use super::names::{Names, all};
use crate::client::Risk;
use crate::outcome::Outcome;
use crate::text;
use crate::work::Work;

pub(super) async fn undo(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let id = work.given("id");
    let mut input = json!({ "workspace": place.context, "id": id });
    if let Some(undo) = work.text("undo") {
        input["operation_id"] = undo.into();
    }
    work.looks(format!("record history {}", text(id)));
    let mut undone = work.call("undoRecords", input.clone()).await?;
    // A terminal waits for all of it. An agent asks for each part, so that it can stop.
    while !work.is_agent() && undone["left"] != 0 {
        input["operation_id"] = undone["undo"].clone();
        work.looks(format!(
            "record undo {} --undo {}",
            text(id),
            text(&undone["undo"])
        ));
        undone = work.call("undoRecords", input.clone()).await?;
    }
    let mut names = Names::new(&place);
    names.learn(&undone);
    let kinds: HashSet<_> = all(&undone["stayed"])
        .iter()
        .map(|one| text(&one["kind"]))
        .collect();
    for kind in kinds {
        // The changes are taken back by now, so this may not say that nothing happened. Without it
        // the fields have only their keys.
        let _ = names.describe(work, kind).await;
    }
    let stayed = all(&undone["stayed"]).iter().map(|one| {
        let (kind, field) = (text(&one["kind"]), text(&one["field"]));
        let mut said = names.name_of(&one["id"]);
        said["kind"] = one["kind"].clone();
        said["field"] = one["field"].clone();
        // What people call it, because one answer is about several kinds.
        said["label"] = names
            .field(kind, field)
            .map_or(Value::Null, |of| of["name"].clone());
        for part in ["want", "now"] {
            said[part] = names.said(kind, field, &one[part]);
        }
        said["because"] = one["because"].clone();
        said["has"] = one["has"].clone();
        said
    });
    let stayed: Vec<_> = stayed.collect();
    let next = (undone["left"] != 0)
        .then_some("Call it again with the same id and this undo, until left is 0.");
    Ok(json!({
        "workspace": place.shown, "id": id, "undo": undone["undo"], "changes": undone["changes"],
        "records": undone["records"], "left": undone["left"], "stayed": stayed,
        "stayed_count": undone["stayed_count"], "next": next,
    }))
}

pub(super) async fn restore(work: &mut Work<'_>) -> Result<Value, Outcome> {
    moved(work, false).await
}

pub(super) async fn erase(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let ids = given_ids(work)?;
    let place = work.workspace().await?;
    let mut names = Names::new(&place);
    let these = names.read(work, &ids).await?;
    // One is confirmed by its name, and many by how many they are.
    let name = match &these[..] {
        [one] => match text(&one["name"]) {
            "" => text(&one["id"]).to_owned(),
            name => name.to_owned(),
        },
        all => format!("{} records", all.len()),
    };
    if !work.confirms(&name) {
        work.only(&["owner", "admin"], &place, super::ERASERS)?;
        let whom = match &these[..] {
            [_] => String::new(),
            all => {
                let first = all.iter().take(MOST_NAMED).map(|one| text(&one["name"]));
                let more = if all.len() > MOST_NAMED {
                    " and others"
                } else {
                    ""
                };
                format!(": {}{more}", first.collect::<Vec<_>>().join(", "))
            }
        };
        let ids: Vec<_> = ids.iter().map(|id| text(id)).collect();
        work.ask(&Risk {
            happens: format!(
                "This erases {name} for good{whom}. Everything that the history says about it goes \
                 as well. Only when it was here and who changed it stays."
            ),
            name: &name,
            command: "record erase",
            what: &ids,
        })?;
    }
    let input = json!({ "workspace": place.context, "ids": ids });
    save_with(work, &place, &mut names, "eraseRecords", input).await?;
    Ok(json!({ "workspace": place.shown, "records": these }))
}
