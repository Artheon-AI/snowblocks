//! The group `crm` in a terminal.
use serde_json::Value;
use snowblocks_actions::native_blocks::crm as shared;
use snowblocks_actions::rate;
use snowblocks_actions::words::day;

use crate::ask::text;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME record has its contacts, companies and deals.",
    commands: &[
        Entry::of(&shared::SHOW, "", &[], shown),
        Entry::of(
            &shared::EDIT,
            "Examples:\n  NAME crm edit --create-companies off\n  NAME crm edit --won-makes-customer off\n  NAME crm edit --currency GBP \
             --rate daily\n  NAME crm edit --currency GBP --rate 1.2",
            &[],
            edited,
        ),
    ],
};

fn others(answer: &Value) -> impl Iterator<Item = &Value> {
    answer["crm"]["other_currencies"]
        .as_array()
        .into_iter()
        .flatten()
}

/// What one of another currency is worth, and who says so.
fn worth(one: &Value, crm: &Value) -> String {
    let Some(exact) = one["rate"].as_str() else {
        return match crm["asks_bank"].as_bool() {
            Some(false) => "no rate, because this server does not ask the bank".to_owned(),
            _ => "no rate".to_owned(),
        };
    };
    let is = format!("{} {}", rate::said(exact), text(&crm["currency"]));
    if one["typed"] == true {
        format!("{is}, typed by hand")
    } else if one["old"] == true {
        format!("{is}, rate of {}", day(text(&one["day"])))
    } else {
        format!("{is}, rate of the day")
    }
}

fn switches(crm: &Value) -> [Row; 2] {
    [
        Row::new(
            "Create the company of a new contact",
            text(&crm["create_companies"]),
        ),
        Row::new(
            "Make the company of a won deal a customer",
            text(&crm["won_makes_customer"]),
        ),
    ]
}

fn shown(answer: &Value, here: &Here) -> Text {
    let crm = &answer["crm"];
    let name = text(&answer["workspace"]["name"]);
    let worths: Vec<_> = others(answer)
        .map(|one| (text(&one["currency"]), worth(one, crm)))
        .collect();
    let mut rows = Vec::from(switches(crm));
    rows.push(Row::new("Workspace currency", text(&crm["currency"])));
    rows.extend(worths.iter().map(|(code, worth)| Row::new(code, worth)));
    Text::title(&format!("CRM in {name}"), "")
        .rows(&rows)
        .next(&here.command("record list contact"))
}

fn edited(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    let does = match answer["changed"].as_str() {
        Some(code) => match others(answer).find(|one| one["currency"] == code) {
            Some(_) if answer["asking_bank"] == true => {
                format!(
                    "Deals in {name} can be in {code} now. The bank is being asked for its rate"
                )
            }
            Some(one) => {
                let worth = worth(one, &answer["crm"]);
                format!("Deals in {name} can be in {code} now. 1 {code}: {worth}")
            }
            None => format!("{name} has no {code} any more"),
        },
        None => format!("Changed the CRM in {name}"),
    };
    let crm = &answer["crm"];
    let rows = match answer["changed"].as_str() {
        Some(_) => Vec::new(),
        None => switches(crm).into(),
    };
    Text::done(&does)
        .rows(&rows)
        .next(&here.command("crm show"))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_rate_says_who_it_is_from() {
        let crm = json!({ "currency": "EUR", "asks_bank": true });
        for (one, says) in [
            (
                json!({ "rate": "1.2", "typed": true }),
                "1.2 EUR, typed by hand",
            ),
            (
                json!({ "rate": "1.149724071123", "typed": false, "day": "2026-12-24", "old": false }),
                "1.14972 EUR, rate of the day",
            ),
            (
                json!({ "rate": "1.15", "typed": false, "day": "2026-12-04", "old": true }),
                "1.15 EUR, rate of 4 Dec",
            ),
            (json!({ "typed": false }), "no rate"),
        ] {
            assert_eq!(worth(&one, &crm), says);
        }
        let off = json!({ "currency": "EUR", "asks_bank": false });
        let says = worth(&json!({ "typed": false }), &off);
        assert_eq!(says, "no rate, because this server does not ask the bank");
    }
}
