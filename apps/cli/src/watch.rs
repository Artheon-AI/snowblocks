//! `block watch`: follows the changes in a workspace as one person, as their client does.
use std::time::Duration;

use clap::{Arg, value_parser};
use serde_json::{Map, Value, json};
use tokio::time::{Instant, sleep, timeout_at};

use crate::block::seen;
use crate::operations::Values;
use crate::outcome::Outcome;
use crate::output::{Here, note_text};
use crate::text::{Text, counted};
use crate::work::Work;

pub(crate) const OPERATIONS: &[&str] = &["followBlocks"];
/// How long a client waits before it tries an instance again that is away.
const PAUSE: Duration = Duration::from_millis(500);

pub(crate) fn options() -> Vec<Arg> {
    vec![
        Arg::new("seconds")
            .long("seconds")
            .value_name("NUMBER")
            .value_parser(value_parser!(u64).range(1..=86_400))
            .help("End after this time"),
        Arg::new("changes")
            .long("changes")
            .value_name("NUMBER")
            .value_parser(value_parser!(u64).range(1..))
            .help("End after this many changes"),
        Arg::new("after")
            .long("after")
            .value_name("POSITION")
            .value_parser(value_parser!(i64).range(0..))
            .help("Start with what changed after this position, not from now"),
    ]
}

pub(crate) async fn run(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let blocks = work.blocks(&place).await?;
    let after = work.typed.get_one::<i64>("after").copied();
    let most = work.typed.get_one::<u64>("changes").copied();
    let seconds = work.typed.get_one::<u64>("seconds").copied();
    let until = seconds.map(|seconds| Instant::now() + Duration::from_secs(seconds));

    // What there was, to tell a new block from a changed one and to name one that is gone. Before
    // an earlier position there may have been others.
    let mut known: Map<String, Value> = Map::new();
    if after.is_none() {
        let all = blocks["blocks"].as_array().into_iter().flatten();
        known.extend(all.map(|block| (id(block), block.clone())));
    }
    let start = after.map_or_else(|| blocks["position"].clone(), Value::from);
    let mut request = Values::new();
    request.insert(
        "workspace_id".to_owned(),
        place.context["workspace_id"].clone(),
    );
    request.insert("workspace".to_owned(), place.context.clone());
    request.insert("seen".to_owned(), seen(&blocks));
    request.insert("after".to_owned(), start.clone());

    let workspace = place.shown["name"].as_str().unwrap_or_default();
    note_text(&Text::default().line(&format!(
        "Watching {workspace} from position {start}. Ctrl-C ends it."
    )));
    let (mut count, mut away) = (0, false);
    loop {
        // The last look does not wait, so that nothing from the last moment is missed.
        let last = until.is_some_and(|until| Instant::now() >= until);
        request.insert("wait".to_owned(), (!last).into());
        let sent = work.read(OPERATIONS[0], &request);
        let outcome = match until {
            Some(until) if !last => match timeout_at(until, sent).await {
                Ok(outcome) => outcome?,
                Err(_) => continue,
            },
            _ => sent.await?,
        };
        let mut answer = match outcome {
            Outcome::Done(answer) => answer,
            // It came back with another version, or is another instance. Waiting does not help.
            Outcome::NotRun(problem) if problem.ends_waiting() => return Err(problem.into()),
            Outcome::NotRun(_) | Outcome::Unknown(_) if !last => {
                if !std::mem::replace(&mut away, true) {
                    let text = "Snowblocks does not answer. Trying until it does.";
                    note_text(&Text::default().line(text));
                }
                sleep(PAUSE).await;
                continue;
            }
            failed => return Err(failed),
        };
        away = false;
        let ended = |why: &str, changes: u64, position: &Value| {
            Ok(json!({ "ended": why, "changes": changes, "position": position }))
        };
        if let Value::Array(changes) = answer["changes"].take() {
            for change in changes {
                work.print(&told(&change, &mut known, after.is_none()), event)?;
                count += 1;
                // Another one in the same answer comes after this position, for the next time.
                if most.is_some_and(|most| count >= most) {
                    return ended("changes", count, &change["position"]);
                }
            }
        }
        if last {
            return ended("time", count, &answer["position"]);
        }
        // Go on from there, as a client does.
        request.insert("seen".to_owned(), seen(&answer));
        request.insert("after".to_owned(), answer["position"].take());
        for part in ["role", "people"] {
            request.insert(part.to_owned(), answer[part].take());
        }
    }
}

fn id(block: &Value) -> String {
    block["block_id"].as_str().unwrap_or_default().to_owned()
}

/// One change as an answer shows it. `whole` says that everything from before is known.
fn told(change: &Value, known: &mut Map<String, Value>, whole: bool) -> Value {
    let mut told = json!({ "position": change["position"] });
    if change["block"].is_object() {
        let block = &change["block"];
        let before = known.insert(id(block), block.clone());
        told["change"] = match &before {
            Some(_) => "edited",
            None if whole => "added",
            // Nobody can tell whether it was there.
            None => "saved",
        }
        .into();
        told["block"] = block.clone();
        if let Some(before) = before.filter(|before| before["name"] != block["name"]) {
            told["was"] = json!({ "name": before["name"] });
        }
    } else if let Some(id) = change["removed"].as_str() {
        told["change"] = "removed".into();
        let block = known.remove(id);
        told["block"] = block.unwrap_or_else(|| json!({ "block_id": id }));
    } else if change["workspace"].is_object() {
        told["change"] = "renamed".into();
        told["workspace"] = change["workspace"].clone();
    } else {
        told["change"] = "arranged".into();
    }
    told
}

fn event(change: &Value) -> Text {
    let block = &change["block"];
    let id = block["block_id"].as_str().unwrap_or_default();
    let name = block["name"].as_str().unwrap_or(id);
    let was = change["was"]["name"].as_str();
    match change["change"].as_str().unwrap_or_default() {
        "added" => Text::event("+", &format!("Added {name}")),
        "removed" => Text::event("-", &format!("Removed {name}")),
        "arranged" => Text::event("~", "Arranged your own rail"),
        "renamed" => {
            let name = change["workspace"]["name"].as_str().unwrap_or_default();
            Text::event("~", &format!("Renamed the workspace to {name}"))
        }
        _ => match was {
            Some(was) => Text::event("~", &format!("Changed {was}, now {name}")),
            None => Text::event("~", &format!("Changed {name}")),
        },
    }
}

pub(crate) fn ended(answer: &Value, here: &Here) -> Text {
    let count = match answer["changes"].as_u64().map(usize::try_from) {
        Some(Ok(many)) if many > 0 => counted(many, "change"),
        _ => "Nothing changed".to_owned(),
    };
    let after = format!("block watch --after {}", answer["position"]);
    Text::default().line(&count).next(&here.command(&after))
}
