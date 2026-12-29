//! Arranges one's own rail: where the blocks and folders go that somebody names.
use serde_json::{Value, json};

use super::rail::{Rail, To};
use super::{answer, seen};
use crate::lookup::one;
use crate::meaning;
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::Work;

pub(super) async fn arrange(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let goes = ["first", "last", "off", "back", "reset"]
        .iter()
        .any(|name| work.flag(name))
        || ["before", "after", "folder"]
            .iter()
            .any(|name| work.text(name).is_some());
    if !goes {
        let next = work.said(
            "Add {first}, {last}, {before} BLOCK, {after} BLOCK, {folder} NAME, {off} or {back}.",
        );
        return Err(Problem::new("usage", "It is not clear where to.", next).into());
    }
    let place = work.workspace().await?;
    let mut blocks = work.blocks(&place).await?;
    let operation = meaning::once()?;
    let before = &blocks["layout"];
    let layout = if work.flag("reset") {
        let touched = ["reset".to_owned()];
        Rail::unarranged(&blocks).layout(before, &touched, &operation)
    } else {
        let (rail, touched) = moved(work, Rail::of(&blocks), &blocks)?;
        rail.layout(before, &touched, &operation)
    };
    let saved = work
        .call(
            "arrangeBlocks",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "version": before["version"],
                "operation_id": operation,
                "layout": layout,
            }),
        )
        .await?;
    blocks["layout"] = saved["layout"].clone();
    blocks["position"] = saved["position"].clone();
    Ok(answer(&place, &Rail::of(&blocks), &blocks))
}

/// The rail after what was asked for, and the IDs of what it placed.
fn moved(work: &Work<'_>, rail: Rail, blocks: &Value) -> Result<(Rail, Vec<String>), Outcome> {
    let folders: Vec<_> = rail
        .folders()
        .into_iter()
        .map(|mut folder| {
            json!({ "id": folder["folder_id"].take(), "name": folder["name"].take(), "about": "folder" })
        })
        .collect();
    let mut known = folders.clone();
    known.extend(blocks["blocks"].as_array().into_iter().flatten().map(|block| {
        json!({ "id": block["block_id"], "name": block["name"], "about": block["destination"] })
    }));
    let id = |found: &Value| found["id"].as_str().unwrap_or_default().to_owned();
    let find = |wanted: &str| {
        let found = one("block or folder", wanted, &known, "id", "name");
        found.map(|found| id(&found))
    };
    let mut things = Vec::new();
    for wanted in work.texts("things") {
        let thing = find(wanted)?;
        if !things.contains(&thing) {
            things.push(thing);
        }
    }
    let wrong = |message| {
        let next = "Name another place, or other blocks.";
        Problem::new("wrong_place", message, next)
    };
    // What is so already was not changed by this.
    if work.flag("off") {
        let mut all = blocks["blocks"].as_array().into_iter().flatten();
        let own = |block: &&Value| {
            block["personal"] == true && things.iter().any(|id| block["block_id"] == **id)
        };
        if let Some(own) = all.find(own) {
            let name = work.written(text(&own["name"]), "One of these");
            let message = format!("{name} is a personal block.");
            let next = "It is only on your rail. Remove it with {block remove}, or move it.";
            let next = work.said(next);
            return Err(Problem::new("wrong_place", message, next).into());
        }
        let touched = things.iter().filter(|id| !rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.take_off(&things).map_err(wrong)?, touched));
    }
    if work.flag("back") {
        let touched = things.iter().filter(|id| rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.bring_back(&things).map_err(wrong)?, touched));
    }
    let mut touched = things.clone();
    let beside = work
        .text("before")
        .or(work.text("after"))
        .map(find)
        .transpose()?;
    let beside = beside.unwrap_or_default();
    let mut folder = String::new();
    let to = if let Some(name) = work.text("folder") {
        if folders
            .iter()
            .any(|one| one["name"] == name || one["id"] == name)
        {
            folder = id(&one("folder", name, &folders, "id", "name")?);
            To::Into(&folder)
        } else {
            folder.push_str(&meaning::new_id()?);
            touched.push(folder.clone());
            To::New(&folder, name)
        }
    } else if work.text("before").is_some() {
        To::Before(&beside)
    } else if work.text("after").is_some() {
        To::After(&beside)
    } else if work.flag("first") {
        To::First
    } else {
        To::Last
    };
    let rail = rail.place(&things, &to).map_err(wrong)?;
    Ok((rail, touched))
}
