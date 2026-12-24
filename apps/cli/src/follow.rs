//! Follows the changes in a workspace as one person, as their client does.
use std::time::Duration;

use clap::{Arg, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use tokio::time::{Instant, sleep, timeout_at};

use crate::api::workspace_option;
use crate::app::App;
use crate::operations::Values;
use crate::outcome::{Outcome, Problem};
use crate::program::Caller;
use crate::{meaning, note};

pub(crate) const NAME: &str = "follow";
/// How long a client waits before it tries an instance again that is away.
const PAUSE: Duration = Duration::from_millis(500);

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Follows the changes in a workspace that a person is told about, for a set time.")
        .after_help(
            "Prints one answer at the end, with every change in order and whether the time or \
             the number of changes ended it. It carries on while the instance restarts.\n\
             Start it before the change, or give --after a position from before it.",
        )
        .args([
            workspace_option().required(true),
            Arg::new("seconds")
                .long("seconds")
                .value_name("NUMBER")
                .value_parser(value_parser!(u64).range(1..=3600))
                .default_value("10")
                .help("End after this time"),
            Arg::new("changes")
                .long("changes")
                .value_name("NUMBER")
                .value_parser(value_parser!(u64).range(1..))
                .help("End as soon as there are this many changes"),
            Arg::new("after")
                .long("after")
                .value_name("POSITION")
                .value_parser(value_parser!(i64).range(0..))
                .help("Start after this position instead of now"),
        ])
}

pub(crate) fn values(typed: &ArgMatches) -> Values {
    let mut values = Values::new();
    let workspace = typed.get_one::<String>("workspace");
    values.extend(workspace.map(|name| ("workspace".to_owned(), json!(name))));
    values.extend(["seconds", "changes"].into_iter().filter_map(|name| {
        let number = typed.get_one::<u64>(name)?;
        Some((name.to_owned(), json!(number)))
    }));
    let after = typed.get_one::<i64>("after");
    values.extend(after.map(|after| ("after".to_owned(), json!(after))));
    values
}

pub(crate) async fn run(
    app: &App<'_>,
    caller: Option<&Caller>,
    values: &mut Values,
) -> Result<Outcome, Problem> {
    let operation = app.operation("followBlocks")?;
    let seconds = values["seconds"].as_u64().unwrap_or_default();
    let most = values.get("changes").and_then(Value::as_u64);
    let cookie = caller.map(|caller| caller.cookie.as_str());
    meaning::fill(app, operation, caller, values).await?;

    let until = Instant::now() + Duration::from_secs(seconds);
    note(&format!(
        "Following from position {} for up to {seconds} s.\n",
        values["after"]
    ));
    let mut request = values.clone();
    let mut changes = Vec::new();
    loop {
        // The last look does not wait, so that nothing from the last moment is missed.
        let last = Instant::now() >= until;
        request.insert("wait".to_owned(), (!last).into());
        let sent = app.send(operation, &request, cookie);
        let outcome = if last {
            sent.await.0
        } else {
            match timeout_at(until, sent).await {
                Ok((outcome, _)) => outcome,
                Err(_) => continue,
            }
        };
        let mut answer = match outcome {
            Outcome::Done(answer) => answer,
            Outcome::NotRun(_) | Outcome::Unknown(_) if !last => {
                sleep(PAUSE).await;
                continue;
            }
            // What was seen until then is still worth knowing.
            failed => return Ok(failed.with("changes", changes.into())),
        };
        if let Value::Array(new) = answer["changes"].take() {
            changes.extend(new);
        }
        let enough = most.is_some_and(|most| changes.len() as u64 >= most);
        if enough || last {
            return Ok(Outcome::Done(json!({
                "ended": if enough { "changes" } else { "time" },
                "changes": changes,
                "position": answer["position"],
                "role": answer["role"],
            })));
        }
        // Go on from there, as a client does.
        let point = json!([{ "position": answer["position"], "mark": answer["mark"] }]);
        request.insert("seen".to_owned(), point);
        request.insert("after".to_owned(), answer["position"].take());
        for part in ["role", "people"] {
            request.insert(part.to_owned(), answer[part].take());
        }
    }
}
