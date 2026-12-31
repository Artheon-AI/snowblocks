//! Finds the one record that somebody means by its name, an address, a domain or a number.
use serde_json::{Value, json};

use super::names::{all, called, split};
use super::{nowhere, page, read};
use crate::lookup::{choices, is_id};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{Place, Work};

/// So many are named of those that come close.
const FEW: usize = 5;

/// The ID of the record of one of these kinds that somebody means, and its kind if they gave the link
/// of its page. Nobody guesses between several.
pub(crate) async fn found(
    work: &mut Work<'_>,
    place: &Place,
    kinds: &[&str],
    given: &str,
) -> Result<(String, Option<String>), Outcome> {
    let (id, kind) = page::meant(work, place, given)?;
    let wanted = id.trim();
    if is_id(wanted) {
        return Ok((wanted.to_owned(), kind.map(str::to_owned)));
    }
    // It is a link of the app that leads to no record, and not the web address of a company.
    if wanted.is_empty() || wanted.contains("/instances/") {
        return Err(nowhere(work).into());
    }
    let fits = exactly(work, place, kinds, wanted).await?;
    let is_there = |one: &&Value| one["trashed_at"].is_null();
    let there: Vec<_> = fits.iter().filter(is_there).collect();
    // One in the trash counts only if nothing else is called that.
    let fits = if there.is_empty() {
        fits.iter().collect()
    } else {
        there
    };
    match fits[..] {
        [only] => Ok((text(&only["id"]).to_owned(), None)),
        [] => {
            let message = match kinds {
                [only] => format!("No {only} is called {wanted}."),
                _ => format!("No record has the name, address or number {wanted}."),
            };
            let close = close(work, place, kinds, wanted).await?;
            if close.is_empty() {
                let next = work.said("{record list} shows those that there are.");
                return Err(Problem::new("no_record", message, next).into());
            }
            let problem = Problem::new("no_record", message, "Did you mean one of these?");
            Err(problem.with("choices", offered(&close)).into())
        }
        _ => {
            let what = if let [only] = kinds { only } else { "record" };
            let message = format!("More than one {what} fits {wanted}.");
            let next = "Give the ID of the right one instead.";
            let problem = Problem::new("ambiguous_name", message, next);
            Err(problem
                .with(
                    "choices",
                    offered(&fits.into_iter().cloned().collect::<Vec<_>>()),
                )
                .into())
        }
    }
}

/// With what tells two of the same name apart.
fn offered(records: &[Value]) -> Value {
    let one = |one: &Value| {
        let (name, at) = (called(one), &one["company"]["name"]);
        let about = [&one["kind"], &one["main_email"], &one["domains"][0], at];
        let about = about.into_iter().filter_map(Value::as_str);
        let about: Vec<_> = about.filter(|one| *one != name).collect();
        json!({ "id": one["id"], "name": name, "about": about.join(", ") })
    };
    let records: Vec<_> = records.iter().map(one).collect();
    choices(&records.iter().collect::<Vec<_>>(), "id", "name")
}

/// The records of an answer. One with one company says its name there, because two deals can have the
/// same one. Nobody is shown a company in the trash.
fn with_companies(answer: &Value) -> Vec<Value> {
    let named = |one: &Value| {
        let mut one = one.clone();
        let mut linked = all(&answer["linked"]).iter();
        let company = linked
            .find(|other| other["id"] == one["company"]["id"] && other["trashed_at"].is_null());
        if let Some(company) = company.filter(|_| one["company"].is_object()) {
            one["company"]["name"] = company["name"].clone();
        }
        one
    };
    all(&answer["records"]).iter().map(named).collect()
}

/// The digits of a number without what stands before it at home or abroad.
fn digits(number: &str) -> String {
    let digits: String = number.chars().filter(char::is_ascii_digit).collect();
    digits.trim_start_matches('0').to_owned()
}

/// Those of these kinds that have exactly this. What a draft of a new one would be alike to is what
/// the instance finds by its indexes, and it leaves out what a text cannot be, such as an address.
async fn exactly(
    work: &mut Work<'_>,
    place: &Place,
    kinds: &[&str],
    wanted: &str,
) -> Result<Vec<Value>, Outcome> {
    let (first, last) = split(wanted);
    let several = json!([wanted]);
    let mut alike: Vec<Value> = Vec::new();
    for kind in kinds {
        let mut add = json!({
            "emails": several, "phones": several, "domains": several, "linkedin": wanted,
        });
        if *kind == "contact" {
            add["first_name"] = first.into();
            add["last_name"] = last.into();
        } else {
            add["name"] = wanted.into();
        }
        // A shared title is never a reason to suggest a duplicate. Look up the name directly.
        let input = if matches!(*kind, "task" | "note" | "file") {
            json!({ "workspace": place.context, "called": { "kind": kind, "name": wanted } })
        } else {
            json!({ "workspace": place.context, "draft": { "kind": kind, "add": add } })
        };
        let said = work.look("findSimilar", input).await?;
        for one in all(&said["similar"][0]["records"]) {
            if !alike.iter().any(|known| known["id"] == one["id"]) {
                alike.push(one.clone());
            }
        }
    }
    if alike.is_empty() {
        return Ok(alike);
    }
    let ids: Vec<_> = alike.iter().map(|one| &one["id"]).collect();
    let read = read(work, place, &ids, None).await?;
    let because = |one: &Value, all_of: &[&str]| {
        let one = alike.iter().find(|alike| alike["id"] == one["id"]);
        let because = one.map_or(&[][..], |one| all(&one["because"]));
        because.iter().any(|why| all_of.contains(&text(why)))
    };
    let is_called = |one: &Value| text(&one["name"]).to_lowercase() == wanted.to_lowercase();
    // The instance compares only the end of a number, which another country can have too.
    let number = digits(wanted);
    let has_number = |one: &Value| {
        all(&one["phones"])
            .iter()
            .any(|has| digits(text(has)).ends_with(&number))
    };
    let exact = |one: &&Value| {
        is_called(one)
            || because(one, &["email", "profile", "domain"])
            || (because(one, &["phone"]) && has_number(one))
    };
    let records = &with_companies(&read)[..];
    let exact: Vec<_> = records.iter().filter(exact).cloned().collect();
    if !exact.is_empty() {
        return Ok(exact);
    }
    // Without its legal form or its accents a name can still be the only one.
    let same = records.iter().filter(|one| because(one, &["name"]));
    Ok(same.cloned().collect())
}

/// Those that a search finds, if nothing has exactly this, or else those with almost this name.
async fn close(
    work: &mut Work<'_>,
    place: &Place,
    kinds: &[&str],
    wanted: &str,
) -> Result<Vec<Value>, Outcome> {
    let mut close = Vec::new();
    let search: String = wanted.chars().take(super::condition::LONGEST).collect();
    for kind in kinds {
        let input = json!({ "workspace": place.context, "kind": kind, "search": search });
        let list = work.look("listRecords", input).await?;
        close.extend(with_companies(&list).into_iter().take(FEW));
    }
    if !close.is_empty() {
        return Ok(close);
    }
    let mut like = Vec::new();
    for kind in kinds {
        let input = json!({
            "workspace": place.context, "called": { "kind": kind, "name": search },
        });
        let said = work.look("findSimilar", input).await?;
        let ids = all(&said["closest"]).iter().take(FEW);
        like.extend(ids.map(|one| one["id"].clone()));
    }
    if like.is_empty() {
        return Ok(close);
    }
    let like: Vec<_> = like.iter().collect();
    Ok(with_companies(&read(work, place, &like, None).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_deals_are_told_apart_by_companies_that_are_not_in_the_trash() {
        let deal = |id, company| json!({ "id": id, "kind": "deal", "name": "Pilot", "company": { "id": company } });
        let answer = json!({
            "records": [deal("d1", "c1"), deal("d2", "c2")],
            "linked": [{ "id": "c1", "name": "Fjord" },
                { "id": "c2", "name": "Secret", "trashed_at": "2030-01-31" }],
        });
        let offered = offered(&with_companies(&answer)).to_string();
        assert!(offered.contains("deal, Fjord"), "{offered}");
        assert!(!offered.contains("Secret"), "{offered}");
    }
}
