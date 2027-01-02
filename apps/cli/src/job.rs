//! Waiting belongs to the terminal. The job continues when it closes.
use std::fmt::Write;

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
    commands: &[
        Entry::of(
            &shared::SHOW,
            "Examples:\n  NAME job show\n  NAME job show ID",
            &["id"],
            shown,
        ),
        Entry::of(
            &shared::STOP,
            "Examples:\n  NAME job stop\n  NAME job stop ID",
            &["id"],
            shown,
        ),
    ],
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

pub(crate) fn options(options: Vec<Arg>) -> Vec<Arg> {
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
    follow(work).await
}

pub(crate) async fn follow(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let program = work.is_for_programs();
    let wait = work.typed.get_flag("wait") || (!program && !work.typed.get_flag("no_wait"));
    let mut job = work.act().await?;
    if !wait || !active(&job) {
        return Ok(job);
    }
    let place = work.workspace().await?;
    let request = json!({"workspace":place.context,"id":job["id"]});
    let command = work
        .here()
        .command(&format!("job show {}", text(&job["id"])));
    let stop = here_stop(work, &job);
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
                    note_text(&Text::default().line("The job continues.").next(&command).next(&stop));
                } else {
                    job["interrupted"] = true.into();
                }
                return Ok(job);
            }
            result = next => job = result?,
        }
        job["workspace"] = place.shown.clone();
        if !active(&job) {
            return Ok(job);
        }
    }
}

fn here_stop(work: &Work<'_>, job: &Value) -> String {
    work.here()
        .command(&format!("job stop {}", text(&job["id"])))
}
fn active(job: &Value) -> bool {
    matches!(text(&job["state"]), "running" | "waiting")
}
pub(crate) fn handover(job: &Value) -> Option<String> {
    use snowblocks_actions::person::called;
    let h = &job["handover"];
    h.is_object().then(|| {
        format!(
            "{} handed over {} records and open tasks from {} to {}",
            called(&h["by"]),
            job["changed"],
            called(&h["from"]),
            called(&h["to"])
        )
    })
}
fn progress(job: &Value) -> String {
    if job["state"] == "waiting" {
        let person = &job["waiting_for"];
        let name = snowblocks_actions::person::called(person);
        let left = if person["left"] == true {
            " (left)"
        } else {
            ""
        };
        return format!("Waiting for {name}{left} to finish");
    }
    let doing = if job["undoes"].is_string() {
        "Undoing changes"
    } else if job["handover"].is_object() {
        "Handing over records and open tasks"
    } else {
        "Changing records"
    };
    format!("{doing}, {} of {}", job["done"], job["total"])
}

pub(crate) fn shown(job: &Value, here: &Here) -> Text {
    let id = text(&job["id"]);
    let command = here.command(&format!("job show {id}"));
    let stop = here.command(&format!("job stop {id}"));
    let mut title = format!(
        "{} of {} changed, {} skipped",
        job["changed"], job["total"], job["skipped"]
    );
    if job["same"].as_i64().is_some_and(|n| n > 0) {
        let _ = write!(title, ", {} already the same", job["same"]);
    }
    let why = match text(&job["reason"]) {
        "recipient_unavailable" => "The recipient left or became a Viewer. Choose another member.",
        "access_changed" => "The former member joined again.",
        "could_not_save" => "Part of the change could not be saved.",
        "cannot_edit" => "Whoever started the change can no longer edit.",
        "left" => "Whoever started the change left the workspace.",
        "field_removed" => "A field used by the change was removed.",
        "option_name_taken" => "Another option has that name. Nothing was taken back.",
        "option_removed" => "An option used by the change was removed.",
        "erased" => "The new value named a record that was erased.",
        _ => "The change ended early.",
    };
    let mut shown = match text(&job["state"]) {
        "running" | "waiting" if job["interrupted"] == true => {
            return Text::default()
                .line("The job continues.")
                .next(&command)
                .next(&stop);
        }
        "running" | "waiting" => {
            return Text::default()
                .line(&progress(job))
                .next(&command)
                .next(&stop);
        }
        "stopped" if job["done"] == 0 => Text::default().line("Stopped. Nothing changed."),
        "stopped" => Text::default()
            .line(&format!(
                "Stopped after {} of {}",
                job["done"], job["total"]
            ))
            .line(&title),
        "failed" => Text::failed(why).line(&title),
        _ if job["changed"] == 0 || job["skipped"] != 0 => Text::default().line(&title),
        _ => Text::done(&title),
    };
    if let Some(line) = handover(job) {
        shown = shown.line(&line);
    }
    for person in job["not_returned"].as_array().into_iter().flatten() {
        shown = shown.line(&format!(
            "{} did not go back to {} because they had left.",
            person["count"],
            snowblocks_actions::person::called(person)
        ));
    }
    let reasons = job["reasons"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|one| one["reason"] != "missing" || !job["not_returned"].is_array())
        .map(|one| {
            let why = match text(&one["reason"]) {
                "nowhere" => "Has no company for a job title.",
                "alone" => "A deal needs a company or a contact.",
                "barred" => "The field does not apply at this stage.",
                "borrowed" | "inherited" => "Takes its status from its company.",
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
