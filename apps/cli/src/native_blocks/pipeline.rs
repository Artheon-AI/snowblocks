//! The group `pipeline` in a terminal.
pub(crate) mod option;

use serde_json::Value;
use snowblocks_actions::native_blocks::pipeline as shared;

use crate::ask::text;
use crate::output::Here;
use crate::record::{also_changed, amount, asked, name, one_condition_each, total, worth_of};
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "NAME record list deal has all deals, and NAME record edit changes what one says.",
    commands: &[
        Entry::of(
            &shared::SHOW,
            "Won and Lost are of this month and of the last 91 days. record list says how to write a\n\
             condition and an order.\n\n\
             Examples:\n  \
             NAME pipeline show\n  \
             NAME pipeline show --where \"owner is felix\" --sort \"value desc\"\n  \
             NAME pipeline show --search lind --where \"expected_close is this month\"\n  \
             NAME pipeline show --any \"value more than 18k\" --any \"days_in_stage more than 30\"",
            &[],
            shown,
        )
        .with(one_condition_each),
        Entry::of(
            &shared::MOVE,
            "Won and Lost begin with what closed last, so nobody chooses a place there.\n\n\
             Examples:\n  \
             NAME pipeline move \"Lind pilot\" --to Meeting\n  \
             NAME pipeline move \"Lind pilot\" --to Meeting --below \"Berg pilot\"\n  \
             NAME pipeline move \"Lind pilot\" --above \"Berg pilot\"\n  \
             NAME pipeline move \"Lind pilot\" --to Lost --lost-because Price",
            &["deal"],
            moved,
        ),
    ],
};

fn all(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn number(value: &Value) -> i64 {
    value.as_i64().unwrap_or_default()
}

/// What deals are worth together. Of what has ended nothing is expected any more.
fn worth(of: &Value, ended: bool) -> String {
    let (count, sums) = (number(&of["count"]), &of["sums"]);
    match count {
        0 => "no deals".to_owned(),
        _ if !ended => worth_of(count, "deal", sums),
        _ => {
            let deals = if count == 1 { "deal" } else { "deals" };
            let total = amount(&sums["total"], &sums["currency"]);
            match number(&sums["without_rate"]) {
                0 => format!("{count} {deals}, {total}"),
                without => format!("{count} {deals}, {total}, {without} without a rate"),
            }
        }
    }
}

fn shown(answer: &Value, here: &Here) -> Text {
    let title = format!("Pipeline in {}", text(&answer["workspace"]["name"]));
    let mut rows = Vec::new();
    for stage in all(&answer["stages"]) {
        let ended = stage["last_91_days"].is_object();
        let of = if ended { &stage["this_month"] } else { stage };
        let mut says = worth(of, ended);
        if ended {
            says += " this month";
        }
        rows.push(Row::new(text(&stage["stage"]), &says));
        if ended {
            let recent = &stage["last_91_days"];
            rows.push(Row::new("Last 91 days", &worth(recent, true)).inside(true));
            let because = all(&recent["lost_because"]).map(|one| {
                let reason = one["reason"].as_str().unwrap_or("No reason");
                format!("{reason} {}", one["count"])
            });
            let because = because.collect::<Vec<_>>().join(", ");
            if !because.is_empty() {
                rows.push(Row::new("Because", &because).inside(true));
            }
            rows.push(Row::new("In all", &stage["count"].to_string()).inside(true));
        }
        rows.extend(all(&stage["first"]).map(|deal| {
            let value = total(&deal["value"]);
            let about = [
                text(&deal["company"]["name"]),
                &value,
                text(&deal["next_step"]["name"]),
                text(&deal["next_step"]["due"]),
            ];
            let about = about.into_iter().filter(|one| !one.is_empty());
            Row::new(name(deal), &about.collect::<Vec<_>>().join(", ")).inside(true)
        }));
    }
    let list = format!("record list deal{}", asked(answer));
    crate::record::dated(Text::title(&title, ""), answer)
        .rows(&rows)
        .next(&here.command(&list))
}

fn moved(answer: &Value, here: &Here) -> Text {
    let deal = &answer["deal"];
    let (called, stage) = (name(deal), text(&answer["stage"]));
    let (moves, places) = (
        all(&deal["replaced"]).any(|one| one["field"] == "stage"),
        deal["stood"].is_object(),
    );
    let done = match (moves, places) {
        (true, _) => format!("Moved {called} to {stage}"),
        (false, true) => format!("Moved {called} within {stage}"),
        (false, false) => format!("{called} is in {stage} already"),
    };
    let mut rows = Vec::new();
    if let Some(place) = answer["place"].as_u64() {
        rows.push(Row::new("Place", &format!("{place} from the top")));
    }
    let stood = deal["stood"].as_object().and_then(|one| one.iter().next());
    if let Some((side, other)) = stood {
        rows.push(Row::new("Stood", &format!("{side} {}", name(other))));
    }
    let mut done = Text::done(&done).rows(&rows);
    if let Some(note) = answer["note"].as_str() {
        done = done.line(note);
    }
    also_changed(done, answer).next(&here.command("pipeline show"))
}
