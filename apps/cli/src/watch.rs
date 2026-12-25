//! `block watch`: follows the changes in a workspace as one person, as their client does.
use std::time::Duration;

use clap::{Arg, value_parser};
use serde_json::{Map, Value, json};
use snowblocks_actions::block::seen;
use tokio::time::{Instant, sleep, timeout_at};

use crate::block::marked;
use crate::operations::Values;
use crate::outcome::Outcome;
use crate::output::{Here, note_text};
use crate::session::ends_waiting;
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
            Outcome::NotRun(problem) if ends_waiting(&problem) => return Err(problem.into()),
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
            for (at, change) in changes.iter().enumerate() {
                let later = &changes[at + 1..];
                let Some(told) = told(change, later, &mut known, after.is_none()) else {
                    continue;
                };
                work.print(&told, event)?;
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

/// One change as an answer shows it, which goes on with `later`. `whole` says that everything from
/// before is known. Of a personal block the instance tells only how it is now, once for each change
/// to it. That is shown with the last of them, so whoever goes on from there does not hear it again.
fn told(
    change: &Value,
    later: &[Value],
    known: &mut Map<String, Value>,
    whole: bool,
) -> Option<Value> {
    let removed = &change["removed"];
    if change["block"]["version"].as_i64() > change["position"].as_i64()
        || (removed.is_string() && later.iter().any(|change| change["removed"] == *removed))
    {
        return None;
    }
    let mut told = json!({ "position": change["position"] });
    if change["block"].is_object() {
        let block = &change["block"];
        let before = known.insert(id(block), block.clone());
        told["change"] = match &before {
            Some(before) if before["personal"] == true && block["personal"] != true => "shared",
            Some(Value::Object(_)) => "edited",
            _ if whole => "added",
            // Nobody can tell whether it was there.
            _ => "saved",
        }
        .into();
        told["block"] = block.clone();
        if let Some(before) = before.filter(|before| before["name"] != block["name"]) {
            told["was"] = json!({ "name": before["name"] });
        }
    } else if let Some(id) = change["removed"].as_str() {
        told["change"] = "removed".into();
        let block = known.insert(id.to_owned(), Value::Null);
        told["block"] = block.unwrap_or_else(|| json!({ "block_id": id }));
    } else if change["workspace"].is_object() {
        told["change"] = "renamed".into();
        told["workspace"] = change["workspace"].clone();
    } else {
        told["change"] = "arranged".into();
    }
    Some(told)
}

fn event(change: &Value) -> Text {
    let block = &change["block"];
    let id = block["block_id"].as_str().unwrap_or_default();
    let name = match block["name"].as_str() {
        Some(_) => &marked(block),
        None => id,
    };
    let was = change["was"]["name"].as_str();
    match change["change"].as_str().unwrap_or_default() {
        "added" => Text::event("+", &format!("Added {name}")),
        "removed" => Text::event("-", &format!("Removed {name}")),
        "shared" => Text::event("+", &format!("Shared {name} with everyone")),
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Added at 1 and edited at 3, and someone missed both. Whoever goes on from any position of
    /// theirs hears of each state once.
    #[test]
    fn a_personal_block_is_told_once_as_it_is_now() {
        let now = json!({ "block_id": "A", "version": 3, "name": "Mail", "personal": true });
        let mut known = Map::new();
        let mut told = |change: Value, whole| {
            let told = told(&change, &[], &mut known, whole);
            told.map(|told| event(&told).render_event(false))
        };
        assert_eq!(told(json!({ "position": 1, "block": now }), true), None);
        let last = told(json!({ "position": 3, "block": now }), true);
        assert_eq!(last.unwrap(), "  + Added Mail, personal\n");
        let gone = |position| json!({ "position": position, "removed": "A" });
        assert_eq!(told(gone(4), true).unwrap(), "  - Removed Mail, personal\n");
        // Shared at 8 and renamed at 9. A device that was away hears first how it is by then.
        let own = json!({ "block_id": "C", "version": 6, "name": "Post", "personal": true });
        assert!(told(json!({ "position": 6, "block": own }), true).is_some());
        let block = |version, name| json!({ "block_id": "C", "version": version, "name": name, "personal": false });
        assert_eq!(
            told(json!({ "position": 7, "block": block(9, "Team") }), true),
            None
        );
        let shared = told(json!({ "position": 8, "block": block(8, "Post") }), true);
        assert_eq!(shared.unwrap(), "  + Shared Post with everyone\n");
        let edited = told(json!({ "position": 9, "block": block(9, "Team") }), true);
        assert_eq!(edited.unwrap(), "  ~ Changed Post, now Team\n");
    }

    /// Added, edited and removed while nobody watched. All of it says that it is gone.
    #[test]
    fn a_personal_block_that_is_gone_is_told_once() {
        let gone = |id| json!({ "position": 1, "removed": id });
        let mut known = Map::new();
        let mut told = |later: &[Value]| told(&gone("B"), later, &mut known, false);
        assert_eq!(told(&[gone("A"), gone("B")]), None);
        let last = told(&[gone("A")]).unwrap();
        assert_eq!(event(&last).render_event(false), "  - Removed B\n");
    }
}
