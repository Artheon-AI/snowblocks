//! The group `crm`: the settings of the CRM, with the currencies that a deal can be in. Its records are
//! in the group `record`.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Refusal, Run};
use crate::outcome::{Outcome, Problem};
use crate::rate;
use crate::text;
use crate::work::{MEMBERS, Work};

/// What stands for a currency that the workspace does not have, and for the rate of the day.
const NONE: &str = "none";
const DAILY: &str = "daily";

pub const GROUP: Group = Group {
    name: "crm",
    about: "Shows and changes the settings of the CRM.",
    actions: &[SHOW, EDIT],
    refusals: &[
        Refusal {
            reason: "settings_changed",
            message: "Someone else changed this currency meanwhile, so nothing was saved.",
            next: "Look at it again with {crm show}, then decide.",
        },
        Refusal {
            reason: "invalid_currency",
            message: "This is no other currency for the workspace, so nothing was saved.",
            next: "Give the ISO code of one that is not its own, such as GBP.",
        },
        Refusal {
            reason: "currency_limit",
            message: "A workspace has up to 20 other currencies, so nothing was saved.",
            next: "Remove one first. {crm show} lists them.",
        },
    ],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows the settings of the CRM, and its currencies with their rates.",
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
    about: "Changes the settings of the CRM, or a currency that a deal can be in.",
    more: "",
    arguments: &[
        Argument::new(
            "create_companies",
            "WANTED",
            Kind::Choice(&["on", "off"]),
            "Whether a new contact creates its company",
        ),
        Argument::new(
            "won_makes_customer",
            "WANTED",
            Kind::Choice(&["on", "off"]),
            "Whether the company of a won deal becomes a customer",
        ),
        Argument::text(
            "currency",
            "CODE",
            "Another currency, such as GBP. Needs a rate",
        ),
        Argument::text(
            "rate",
            "RATE",
            "What one of it is worth in the currency of the workspace, such as 1.2, or daily for \
             the rate of the day, or none to remove it",
        ),
    ],
    in_workspace: true,
    operations: &["changeCrmSettings"],
    effect: Effect::Changes,
    who: "Only the Owner and Admins of a workspace can change the settings of its CRM.",
    look: Some("crm show"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

/// The settings, as people call them.
fn said(saved: &Value) -> Value {
    let on = |key: &str| if saved[key] == true { "on" } else { "off" };
    json!({
        "create_companies": on("creates_companies"),
        "won_makes_customer": on("won_makes_customer"), "currency": saved["currency"],
        "other_currencies": saved["currencies"], "asks_bank": saved["asks_bank"],
    })
}

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let saved = work.find("getCrmSettings", &place).await?;
    Ok(json!({ "workspace": place.shown, "crm": said(&saved) }))
}

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let currency = work.text("currency").map(|code| code.trim().to_uppercase());
    let change = match (&currency, work.text("rate")) {
        (None, None) => None,
        (Some(code), Some(rate)) => Some((code, read(rate)?)),
        (Some(_), None) => {
            let next = "Say what one of it is worth, such as 1.2, or daily for the rate of the day, \
                        or none to remove it.";
            return Err(Problem::new("usage", "This needs a rate.", next).into());
        }
        (None, Some(_)) => {
            let next = "Give its currency too, such as GBP.";
            return Err(Problem::new("usage", "A rate belongs to a currency.", next).into());
        }
    };
    let switches = [
        ("create_companies", "creates_companies"),
        ("won_makes_customer", "won_makes_customer"),
    ];
    let switches = switches.map(|(name, key)| (key, work.text(name)));
    if change.is_none() && switches.iter().all(|(_, wanted)| wanted.is_none()) {
        let next = "Give create_companies or won_makes_customer, on or off, or a currency with its \
                    rate.";
        return Err(Problem::new("usage", "It is not clear what to change.", next).into());
    }
    let place = work.workspace().await?;
    let mut values = json!({ "workspace": place.context });
    for (key, wanted) in switches {
        if let Some(wanted) = wanted {
            values[key] = (wanted == "on").into();
        }
    }
    if let Some((code, to)) = &change {
        let saved = work.find("getCrmSettings", &place).await?;
        let mut all = saved["currencies"].as_array().into_iter().flatten();
        let from = match all.find(|one| one["currency"] == **code) {
            None => NONE,
            Some(one) if one["typed"] == true => text(&one["rate"]),
            Some(_) => DAILY,
        };
        values["currency"] = json!({ "currency": code, "from": from, "to": to });
    }
    if let Err(refused) = work.call("changeCrmSettings", values).await {
        return Err(match refused {
            Outcome::Refused {
                reason,
                status,
                more,
                ..
            } if reason == "currency_used" => {
                let deals = more["deals"].as_i64().unwrap_or_default();
                let deals = if deals == 1 {
                    "1 open deal uses it".to_owned()
                } else {
                    format!("{deals} open deals use it")
                };
                Outcome::Refused {
                    message: format!("{deals}, and the bank has no rate for it, so it stays."),
                    next: "Give those deals another currency first.".to_owned(),
                    reason,
                    status,
                    more,
                }
            }
            other => other,
        });
    }
    let saved = work.find("getCrmSettings", &place).await?;
    let mut answer = json!({ "workspace": place.shown, "crm": said(&saved) });
    if let Some((code, to)) = change {
        answer["changed"] = code.clone().into();
        // The first other currency makes the server ask, and nobody waits for the answer.
        let others = || saved["currencies"].as_array().into_iter().flatten();
        let has = |one: &Value| one["typed"] != true && one["rate"].is_string();
        if to == DAILY && saved["asks_bank"] == true && !others().any(has) {
            answer["asking_bank"] = true.into();
        }
    }
    Ok(answer)
}

/// A rate as the API takes it.
fn read(typed: &str) -> Result<String, Problem> {
    let plain = typed.trim().to_lowercase();
    if [NONE, DAILY].contains(&&*plain) {
        return Ok(plain);
    }
    rate::typed(&plain).ok_or_else(|| {
        let next = "Write what one of it is worth, such as 1.153, or daily, or none.";
        Problem::new("usage", "Not a rate.", next)
    })
}
