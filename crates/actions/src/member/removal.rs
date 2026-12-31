//! End access once, then ask for one ordinary save at a time. Never start a
//! second removal to resume a handover.
use crate::client::Risk;
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::person::called;
use crate::text;
use crate::work::{Place, Work};
use serde_json::{Value, json};

fn member(team: &Value, wanted: &str) -> Result<Value, Problem> {
    let known = team.as_array().map_or(&[][..], Vec::as_slice);
    let key = if known.iter().any(|m| m["account_id"] == wanted) {
        "account_id"
    } else {
        "membership_id"
    };
    one("member", wanted, known, key, "username")
}

pub(super) async fn count(
    work: &mut Work<'_>,
    place: &Place,
    team: &Value,
    wanted: &str,
    former: bool,
) -> Result<Value, Outcome> {
    let current = member(team, wanted);
    let account = match &current {
        Ok(person) => text(&person["account_id"]),
        Err(problem) if former && problem.error == "unknown_name" => wanted,
        Err(_) => return current.map_err(Into::into),
    };
    let mut before = work
        .look(
            "countAssigned",
            json!({"workspace":place.context,"member":account}),
        )
        .await?;
    match current {
        Ok(person) if before["person"]["membership_id"] == person["membership_id"] => {
            before["person"]["role"] = person["role"].clone();
            Ok(before)
        }
        Ok(_) => Err(Outcome::Wrong(Problem::new(
            "access_changed",
            "The membership changed.",
            "Look at the team again.",
        ))),
        Err(_) if before["person"].is_object() && before["person"]["membership_id"].is_null() => {
            Ok(before)
        }
        Err(problem) => Err(problem.into()),
    }
}

fn recipient(team: &Value, person: &Value, wanted: &str) -> Result<Value, Problem> {
    let me = team
        .as_array()
        .into_iter()
        .flatten()
        .find(|one| one["current"] == true);
    let to = match (wanted, me) {
        ("me", Some(me)) => me.clone(),
        _ => member(team, wanted)?,
    };
    if person["account_id"] == to["account_id"] || to["role"] == "viewer" {
        return Err(Problem::new(
            "recipient_unavailable",
            "The new owner must be another member who can edit records.",
            "Choose an Owner, Admin or Editor.",
        ));
    }
    Ok(to)
}

fn total(counts: &Value) -> u64 {
    counts
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(Value::as_u64)
        .sum()
}

/// A username can also be the shortcut for the caller, or look like an option.
fn argument(person: &Value) -> &str {
    let name = text(&person["username"]);
    if name.starts_with('-') || name == "me" {
        text(&person["account_id"])
    } else {
        name
    }
}

fn confirm(
    work: &Work<'_>,
    place: &Place,
    person: &Value,
    to: Option<&Value>,
    how_many: u64,
) -> Result<(), Outcome> {
    let name = text(&person["username"]);
    if work.confirms(name) {
        return Ok(());
    }
    let mut what = vec![argument(person)];
    let choice = if let Some(to) = to {
        what.extend(["--records-to", argument(to)]);
        format!("go to {}", called(to))
    } else {
        "stay with them".to_owned()
    };
    let happens = format!(
        "{} loses access to {} at once. Their account stays, and they need a new invitation \
         to come back. Their {how_many} records and open tasks {choice}.",
        called(person),
        text(&place.shown["name"])
    );
    work.ask(&Risk {
        happens,
        name,
        command: "member remove",
        what: &what,
    })
}

pub(super) async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    work.only(&["owner", "admin"], &place, super::MANAGERS)?;
    let team = work.find("listMembers", &place).await?;
    let wanted = work.text("member").unwrap_or_default();
    let choice = work.text("records_to");
    let before = count(work, &place, &team, wanted, choice.is_some()).await?;
    let person = &before["person"];
    let to = choice
        .map(|name| recipient(&team, person, name))
        .transpose()?;
    let active = person["membership_id"].is_string();
    if active {
        confirm(work, &place, person, to.as_ref(), total(&before["counts"]))?;
        let mut input = json!({"workspace":place.context,"membership_id":person["membership_id"]});
        if let Some(to) = &to {
            input["records_to"] = to["account_id"].clone();
        }
        work.call("removeMember", input).await?;
    }
    let mut answer = json!({"workspace":place.shown,"removed":person,"already_left":!active,
        "moved":{},"left":before["counts"],"changes":[]});
    if let Some(to) = to {
        answer["records_to"] =
            json!({"username":to["username"],"name":to["name"],"account_id":to["account_id"]});
        loop {
            let input = json!({"workspace":place.context,"from":person["account_id"],"to":to["account_id"]});
            let part = match work.call("handOverRecords", input).await {
                Ok(part) => part,
                Err(failed) => return Err(stopped(work, &place, answer, failed).await),
            };
            for (kind, n) in part["moved"].as_object().into_iter().flatten() {
                let was = answer["moved"][kind].as_u64().unwrap_or_default();
                answer["moved"][kind] = (was + n.as_u64().unwrap_or_default()).into();
            }
            if let Some(changes) = answer["changes"]
                .as_array_mut()
                .filter(|_| part["mark"].is_string())
            {
                changes.push(part["mark"].clone());
            }
            answer["left"] = part["left"].clone();
            if total(&answer["left"]) == 0 {
                break;
            }
        }
    } else {
        match recount(work, &place, person).await {
            Ok(now) => answer["left"] = now,
            Err(failed) => return Err(stopped(work, &place, answer, failed).await),
        }
        if total(&answer["left"]) > 0 {
            resume(work, &mut answer);
        }
    }
    Ok(answer)
}

async fn recount(work: &mut Work<'_>, place: &Place, person: &Value) -> Result<Value, Outcome> {
    let input = json!({"workspace":place.context,"member":person["account_id"]});
    let now = work.call("countAssigned", input).await?;
    Ok(now["counts"].clone())
}

fn resume(work: &Work<'_>, answer: &mut Value) {
    let who = &answer["removed"];
    let to = &answer["records_to"];
    if work.is_agent() {
        answer["resume"] = json!({"member":who["account_id"],"workspace":answer["workspace"]["workspace_id"],
            "records_to":to["account_id"].as_str().unwrap_or("me")});
        answer["next"] =
            "Use member_remove with the arguments in resume. Choose another records_to if needed."
                .into();
    } else {
        let name = argument(who);
        let recipient = if to.is_object() { argument(to) } else { "me" };
        answer["next_command"] = work
            .command(&format!("member remove {name} --records-to {recipient}"))
            .into();
    }
}

/// Access ended in its own request. Preserve that fact even if there is no
/// server left to tell us what happened to the last part.
async fn stopped(
    work: &mut Work<'_>,
    place: &Place,
    mut answer: Value,
    failed: Outcome,
) -> Outcome {
    let unknown = matches!(failed, Outcome::Unknown(_)) && answer["records_to"].is_object();
    let cause = failed.output(None);
    let name = called(&answer["removed"]);
    let who = work.written(&name, "The former member");
    let moved = total(&answer["moved"]);
    let left = if let Ok(now) = recount(work, place, &answer["removed"]).await {
        answer["left"] = now;
        format!("{} left.", total(&answer["left"]))
    } else {
        let last = total(&answer["left"]);
        answer["last_count"] = answer["left"].take();
        format!("At the last count {last} remained. The current count is unknown.")
    };
    let why = match text(&cause["error"]) {
        "recipient_unavailable" => "The recipient left or became a Viewer. Choose another member.",
        "access_changed" => "They joined again. Check the team before removing them.",
        "forbidden" => "You no longer have permission to hand them over.",
        _ if !answer["records_to"].is_object() => "No records were handed over.",
        _ if unknown => "The last save may have gone through.",
        _ => "The handover could not finish.",
    };
    let message = if answer["records_to"].is_object() {
        format!(
            "{who} lost access. We confirmed the transfer of {moved} records and open tasks. {left} {why}"
        )
    } else {
        format!("{who} lost access. {why} {left}")
    };
    resume(work, &mut answer);
    let next = match text(&cause["error"]) {
        "recipient_unavailable" => "Choose another recipient before running this again.",
        "access_changed" => "Check the membership before you continue.",
        _ => answer["next"]
            .as_str()
            .unwrap_or("Run this again to hand over what remains."),
    };
    let mut problem =
        Problem::new("handover_incomplete", message, next).with("cause", cause["error"].clone());
    if let Value::Object(more) = answer {
        for (key, value) in more {
            if key != "next" {
                problem = problem.with(&key, value);
            }
        }
    }
    if unknown {
        Outcome::Unknown(problem)
    } else {
        Outcome::Wrong(problem)
    }
}
