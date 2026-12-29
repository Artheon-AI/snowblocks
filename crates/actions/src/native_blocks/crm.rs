//! The group `crm`: the settings of the CRM. Its contacts are in the group `record`.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Run};
use crate::outcome::Outcome;
use crate::work::{MEMBERS, Work};

pub const GROUP: Group = Group {
    name: "crm",
    about: "Shows and changes the settings of the CRM.",
    actions: &[SHOW, EDIT],
    refusals: &[],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows the settings of the CRM.",
    more: "",
    arguments: &[],
    in_workspace: true,
    operations: &["getCrmSettings"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(show(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes the settings of the CRM.",
    more: "",
    arguments: &[Argument::new(
        "create_companies",
        "WANTED",
        Kind::Choice(&["on", "off"]),
        "Whether a new contact creates its company",
    )
    .needed(Need::Required)],
    in_workspace: true,
    operations: &["changeCrmSettings"],
    effect: Effect::Changes,
    who: "Only the Owner and Admins of a workspace can change the settings of its CRM.",
    look: Some("crm show"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let saved = work.find("getCrmSettings", &place).await?;
    let shown = if saved["creates_companies"] == true {
        "on"
    } else {
        "off"
    };
    Ok(json!({ "workspace": place.shown, "crm": { "create_companies": shown } }))
}

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let wanted = work.text("create_companies");
    let values = json!({
        "workspace": place.context, "creates_companies": wanted == Some("on"),
    });
    work.call("changeCrmSettings", values).await?;
    Ok(json!({ "workspace": place.shown, "crm": { "create_companies": wanted } }))
}
