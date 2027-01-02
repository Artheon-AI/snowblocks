//! Waiting belongs to the terminal. The job continues when it closes.
use crate::ask::text;
use crate::outcome::{Outcome, Problem};
use crate::output::{Here, note_text};
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};
use crate::work::Work;
use clap::{Arg, ArgAction};
use serde_json::{Value, json};
use snowblocks_actions::job as shared;

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[Entry::of(
        &shared::SHOW,
        "Examples:\n  NAME job show\n  NAME job show ID",
        &["id"],
        shown,
    )],
};

pub(crate) const CHANGE: Entry = Entry::of(
    &snowblocks_actions::record::CHANGE,
    "Give --ids once per record. Scripts return the job unless you give --wait.\n\n\
             Examples:\n  \
             NAME record change contact --where \"status is Customer\" set owner=nora\n  \
             NAME record change company --ids ID set Tier=Gold\n  \
             NAME record change contact --search Berg --count 3 --trash",
    &["kind", "set"],
    shown,
)
.with(options)
.by(|work| Box::pin(change(work)));

fn options(options: Vec<Arg>) -> Vec<Arg> {
    options
        .into_iter()
        .map(|arg| match arg.get_id().as_str() {
            "ids" => arg.num_args(1),
            "set" => arg.num_args(1..).action(ArgAction::Append),
            _ => arg,
        })
        .chain([
            Arg::new("wait")
                .long("wait")
                .action(ArgAction::SetTrue)
                .conflicts_with("no_wait")
                .help("Wait for the result, also in a script"),
            Arg::new("no_wait")
                .long("no-wait")
                .action(ArgAction::SetTrue)
                .help("Return the job at once"),
        ])
        .collect()
}

async fn change(work: &mut Work<'_>) -> Result<Value, Outcome> {
    // A development session can act as a browser, which cannot carry the
    // terminal agent's name. Require its confirmation here as well.
    if crate::automated::agent().is_some() && !work.typed.contains_id("count") {
        return Err(Problem::new(
            "count_required",
            "An agent must give the number of records to change.",
            "Check record list, then give --count with that number.",
        )
        .into());
    }
    let program = work.is_for_programs();
    let wait = work.typed.get_flag("wait") || (!program && !work.typed.get_flag("no_wait"));
    let mut job = work.act().await?;
    if !wait || job["state"] != "running" {
        return Ok(job);
    }
    let place = work.workspace().await?;
    let request = json!({"workspace":place.context,"id":job["id"]});
    let command = work
        .here()
        .command(&format!("job show {}", text(&job["id"])));
    let interrupt = tokio::signal::ctrl_c();
    tokio::pin!(interrupt);
    loop {
        if !program {
            note_text(&Text::default().line(&progress(&job)));
        }
        let next = async {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            work.call("showJob", request.clone()).await
        };
        tokio::select! {
            _ = &mut interrupt => {
                if program {
                    note_text(&Text::default().line("The job continues.").next(&command));
                } else {
                    job["interrupted"] = true.into();
                }
                return Ok(job);
            }
            result = next => job = result?,
        }
        job["workspace"] = place.shown.clone();
        if job["state"] != "running" {
            return Ok(job);
        }
    }
}

fn progress(job: &Value) -> String {
    format!("Changing records, {} of {}", job["done"], job["total"])
}

fn shown(job: &Value, here: &Here) -> Text {
    let id = text(&job["id"]);
    let command = here.command(&format!("job show {id}"));
    let title = format!(
        "{} of {} changed, {} skipped",
        job["changed"], job["total"], job["skipped"]
    );
    let why = match text(&job["reason"]) {
        "cannot_edit" => "Whoever started the change can no longer edit.",
        "left" => "Whoever started the change left the workspace.",
        "field_removed" => "A field used by the change was removed.",
        "option_removed" => "An option used by the change was removed.",
        "erased" => "The new value named a record that was erased.",
        _ => "The change ended early.",
    };
    let mut shown = match text(&job["state"]) {
        "running" if job["interrupted"] == true => {
            return Text::default().line("The job continues.").next(&command);
        }
        "running" => return Text::default().line(&progress(job)).next(&command),
        "failed" => Text::failed(why).line(&title),
        _ if job["changed"] == 0 || job["skipped"] != 0 => Text::default().line(&title),
        _ => Text::done(&title),
    };
    let reasons = job["reasons"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|one| {
            let why = match text(&one["reason"]) {
                "inherited" => "Takes its status from its company.",
                "changed" => "The field changed since.",
                "trashed" => "In the trash.",
                "erased" => "Erased.",
                "taken" => "Another record has this value.",
                "missing" => "A linked record or member is missing.",
                "only_reads" => "The member can only read.",
                "too_many" => "Too many values.",
                "removed" => "This option was removed.",
                _ => "The change does not fit this record.",
            };
            Row::new(text(&one["id"]), why)
        })
        .collect::<Vec<_>>();
    shown = shown.rows(&reasons);
    if job["changed"] != 0
        && let Some(id) = job["run"].as_str().or_else(|| job["mark"].as_str())
    {
        return shown.next(&here.command(&format!("record undo {id}")));
    }
    shown
}
