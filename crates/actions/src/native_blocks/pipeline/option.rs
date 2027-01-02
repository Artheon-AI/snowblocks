//! The options of a field and the words for a change in its history.
use serde_json::{Map, Value, json};

use super::fields;
use crate::action::{Action, Argument, Effect, Group, Need, Refusal, Run};
use crate::outcome::{Outcome, Problem};
use crate::record::names::{all, choice};
use crate::text;
use crate::work::{Place, Work};

const WHO: &str =
    "Editors change options of own fields. Only the Owner and Admins change the others.";
const STAGE: &str = "stage";
const LOST_BECAUSE: &str = "lost_because";
pub const COLOURS: &[&str] = &["grey", "blue", "violet", "amber", "teal", "green", "red"];

pub const GROUP: Group = Group {
    name: "option",
    about: "Adds, edits and removes the options of a field.",
    actions: &[ADD, EDIT, REMOVE],
    refusals: &[
        Refusal {
            reason: "invalid_name",
            message: "This name does not work, so nothing was saved.",
            next: "Use 1 to 60 characters.",
        },
        Refusal {
            reason: "option_unknown",
            message: "Someone removed one of these meanwhile, so nothing was saved.",
            next: "{record fields} lists those that there are.",
        },
        Refusal {
            reason: "operation_reused",
            message: "This operation ID stands for another change already.",
            next: "Run it again without the ID.",
        },
    ],
};

const KIND: Argument = Argument::text(
    "kind",
    "FIELD",
    "Field, e.g. industry, stage, reason or company.Tier",
)
.needed(Need::Required);
const OPTION: Argument = Argument::text("option", "NAME", "").needed(Need::Required);
/// Says that it goes to the end, where another one can be named.
const LAST: &str = "last";
const BEFORE: Argument = Argument::text("before", "OTHER", "Where it goes. Or last");
// A refusal names them, so an agent does not read them in each conversation.
const COLOUR: Argument = Argument::text("colour", "COLOUR", "");
const CHANCE: Argument = Argument::text("chance", "PERCENT", "");
const DAYS: Argument = Argument::text("days", "DAYS", "Longer in a stage stands out. Or none");

pub const ADD: Action = Action {
    name: "add",
    about: "Adds an option.",
    more: "",
    arguments: &[
        KIND,
        Argument::text("name", "NAME", "").needed(Need::Required),
        BEFORE,
        COLOUR,
        CHANCE,
        DAYS,
    ],
    in_workspace: true,
    operations: &["changeOption"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("record fields deal"),
    run: Run::Everywhere(|work| Box::pin(add(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes an option.",
    more: "Won and Lost take only another name.",
    arguments: &[
        KIND,
        OPTION,
        Argument::text("name", "NAME", "A new one"),
        BEFORE,
        COLOUR,
        CHANCE,
        DAYS,
    ],
    in_workspace: true,
    operations: &["changeOption"],
    effect: Effect::Changes,
    who: WHO,
    look: Some("record fields deal"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Removes an option.",
    more: "Above 500 records this starts a job. {job show} follows it. {record undo} brings the option back.",
    arguments: &[
        KIND,
        OPTION,
        Argument::text("to", "OTHER", "Replacement or none"),
    ],
    in_workspace: true,
    operations: &["changeOption"],
    effect: Effect::Removes,
    who: WHO,
    look: Some("record fields deal"),
    run: Run::Everywhere(|work| Box::pin(remove(work))),
};

/// What somebody calls the options of a list.
fn noun(list: &str) -> &str {
    match list {
        LOST_BECAUSE => "reason",
        list if list.contains(".own.") => "option",
        list => list,
    }
}

/// The list that an action is about, with its options.
struct Asked<'p> {
    place: &'p Place,
    /// What the API calls the list.
    list: String,
    offered: Vec<Value>,
}

impl<'p> Asked<'p> {
    async fn read(work: &mut Work<'_>, place: &'p Place) -> Result<Self, Outcome> {
        let field = fields::find(work, place).await?;
        Ok(Self {
            place,
            list: field.list,
            offered: field.offered,
        })
    }

    /// The one that somebody named in this argument.
    fn named(&self, work: &Work<'_>, argument: &str) -> Result<Option<&Value>, Problem> {
        let Some(wanted) = work.text(argument).map(str::trim) else {
            return Ok(None);
        };
        let found = choice(noun(&self.list), wanted, &self.offered);
        let found = found.map_err(|problem| problem.with("argument", argument.into()))?;
        Ok(self.offered.iter().find(|one| one["id"] == found["id"]))
    }

    /// Where somebody wants it, as the API takes it. One that is called like the word for the end is
    /// meant before the end is.
    fn place(&self, work: &Work<'_>) -> Result<Option<Value>, Problem> {
        let Some(typed) = work.text("before") else {
            return Ok(None);
        };
        match self.named(work, "before") {
            Err(_) if typed.trim().eq_ignore_ascii_case(LAST) => {}
            other => return Ok(other?.map(|one| json!({ "above": one["id"] }))),
        }
        // Won and Lost stay behind the others.
        let own = self.named(work, "option").ok().flatten();
        let others = self
            .offered
            .iter()
            .filter(|one| self.list != STAGE || one["means"].is_null());
        let mut others =
            others.filter(|one| Some(one["id"].as_str()) != own.map(|own| own["id"].as_str()));
        Ok(others.next_back().map(|one| json!({ "below": one["id"] })))
    }

    /// What a new option or another one says, as the API takes it.
    fn says(&self, work: &Work<'_>) -> Result<Map<String, Value>, Problem> {
        let mut says = Map::new();
        if let Some(name) = work.text("name") {
            says.insert("name".to_owned(), name.into());
        }
        if let Some(typed) = work.text("colour") {
            let mut all = COLOURS.iter();
            let colour = all.find(|one| one.eq_ignore_ascii_case(typed.trim()));
            let colour = colour.ok_or_else(|| {
                let message = format!("{typed} is not one of the colours.");
                let next = format!("Choose one of these: {}.", COLOURS.join(", "));
                Problem::new("usage", message, next)
            })?;
            says.insert(
                "colour".to_owned(),
                (if *colour == "grey" { "slate" } else { *colour }).into(),
            );
        }
        if let Some(place) = self.place(work)? {
            says.insert("place".to_owned(), place);
        }
        let mut numbers = Map::new();
        for (argument, name, from, to) in
            [("chance", "chance", 0, 100), ("days", "most_days", 1, 9999)]
        {
            let Some(typed) = work.text(argument).map(str::trim) else {
                continue;
            };
            let empties = name == "most_days" && typed.eq_ignore_ascii_case("none");
            let number = typed.trim_end_matches('%').trim_end().parse::<i64>().ok();
            let number = number.filter(|number| (from..=to).contains(number));
            if number.is_none() && !empties {
                let message = work.said(&format!("{{{argument}}} cannot be {typed}."));
                let or = if name == "most_days" { ", or none" } else { "" };
                let next = format!("Give a whole number from {from} to {to}{or}.");
                return Err(Problem::new("usage", message, next));
            }
            numbers.insert(name.to_owned(), number.into());
        }
        if !numbers.is_empty() {
            if self.list != STAGE {
                let message = "Only a stage has a chance or days.";
                return Err(Problem::new("usage", message, "Leave them out."));
            }
            says.insert("numbers".to_owned(), numbers.into());
        }
        Ok(says)
    }

    /// Send it, and say what became of the list.
    async fn change(
        &self,
        work: &mut Work<'_>,
        id: Option<&Value>,
        what: &str,
        wish: Value,
    ) -> Result<Value, Outcome> {
        let mut input = json!({ "workspace": self.place.context, "list": self.list });
        if let Some(id) = id {
            input["id"] = id.clone();
        }
        input[what] = wish;
        let done = work.call("changeOption", input).await;
        let done = done.map_err(|outcome| self.explained(work, outcome))?;
        if done["job"].is_object() {
            let mut job = done["job"].clone();
            job["workspace"] = self.place.shown.clone();
            return Ok(job);
        }
        let mut answer = json!({
            "workspace": self.place.shown, "change": done["mark"], "kind": noun(&self.list),
            "records":done["records"],
            "did": Value::Null,
        });
        if matches!(self.list.as_str(), STAGE | LOST_BECAUSE) {
            answer["deals"] = done["records"].clone();
        }
        if !done["option"].is_null() {
            answer["did"] = sentence(&done["option"], done["records"].as_i64()).into();
        }
        // It is saved by now, so nothing that fails here may say anything else.
        if let Ok(field) = fields::find(work, self.place).await
            && field.list == self.list
        {
            answer["options"] = field.offered.iter().map(short).collect();
        }
        Ok(answer)
    }

    /// Whether this argument names an option that Snowblocks knows by what it means.
    fn is_fixed(&self, work: &Work<'_>, argument: &str) -> bool {
        let one = self.named(work, argument).ok().flatten();
        one.is_some_and(|one| !one["means"].is_null())
    }

    /// What Won and Lost are called here.
    fn ends(&self) -> String {
        let ends = self.offered.iter().filter(|one| !one["means"].is_null());
        let ends: Vec<_> = ends.map(|one| text(&one["name"])).collect();
        ends.join(" and ")
    }

    fn used(
        &self,
        work: &Work<'_>,
        option: &str,
        more: &mut Map<String, Value>,
    ) -> (String, String) {
        let kind = noun(&self.list);
        let count = |key: &str| more.get(key).and_then(Value::as_i64).unwrap_or_default();
        let (all, trashed) = (count("records"), count("trashed"));

        let have = match (kind, all) {
            (STAGE, 1) => format!("1 deal is in {option}"),
            (STAGE, all) => format!("{all} deals are in {option}"),
            ("reason", 1) => format!("1 deal was lost because of {option}"),
            ("reason", all) => format!("{all} deals were lost because of {option}"),
            (_, 1) => format!("1 record has {option}"),
            (_, all) => format!("{all} records have {option}"),
        };
        let trash = match trashed {
            0 => String::new(),
            trashed if trashed == all => ", in the trash".to_owned(),
            trashed => format!(", {trashed} of them in the trash"),
        };
        let to = more.remove("to").unwrap_or_default();
        let to = self.offered.iter().find(|one| one["id"] == to);
        let to = to.map_or("none", |one| text(&one["name"]));
        more.insert("to".to_owned(), to.into());
        (
            format!("{have}{trash}, so it stays."),
            work.said(&format!(
                "Say in {{to}} which {kind} they get, such as {to}."
            )),
        )
    }

    /// Say why it was refused, with what this list has.
    fn explained(&self, work: &Work<'_>, outcome: Outcome) -> Outcome {
        let Outcome::Refused {
            reason,
            status,
            message,
            next,
            mut more,
        } = outcome
        else {
            return outcome;
        };
        let kind = noun(&self.list);
        let called = |argument: &str| {
            let one = self.named(work, argument).ok().flatten();
            one.map_or_default(|one| text(&one["name"]).to_owned())
        };
        let said = match &*reason {
            "option_used" => Some(self.used(work, &called("option"), &mut more)),
            "last_option" if kind == STAGE => Some((
                "It is the last open stage, and a deal needs one, so it stays.".to_owned(),
                work.said(
                    "Add another one first with {option add}, or give this one another name.",
                ),
            )),
            "last_option" => Some((
                "It is the last reason, and a lost deal needs one, so it stays.".to_owned(),
                work.said(
                    "Add another one first with {option add}, or give this one another name.",
                ),
            )),
            "option_fixed" if kind != "stage" => Some((
                if self.is_fixed(work, "option") && work.text("to") != Some("none") {
                    format!("{} has to stay.", called("option"))
                } else {
                    "This field cannot be empty.".to_owned()
                },
                "Choose another option.".to_owned(),
            )),
            "option_fixed" => {
                let ends = self.ends();
                Some(if self.is_fixed(work, "option") {
                    (
                        format!("{ends} always stay the last stages, so nothing was saved."),
                        "Only their names can change.".to_owned(),
                    )
                } else if self.is_fixed(work, "to") {
                    (
                        format!("No deal ends because its stage goes, so {ends} do not take them."),
                        work.said("Name an open stage in {to}."),
                    )
                } else {
                    (
                        format!("An open stage stands before {ends}, so nothing was saved."),
                        "Name another stage that it goes before.".to_owned(),
                    )
                })
            }
            "option_limit" => {
                let most = more.get("most").cloned().unwrap_or_default();
                let what = match kind {
                    STAGE => "open stages",
                    "reason" => "reasons",
                    _ => "options",
                };
                Some((
                    format!("There are {most} {what} already, which is the most."),
                    work.said("Remove one first with {option remove}."),
                ))
            }
            "option_name_taken" => Some((
                format!(
                    "This field already has an option called {}.",
                    work.text("name").unwrap_or_default().trim()
                ),
                "Choose another name.".to_owned(),
            )),
            _ => None,
        };
        let (message, next) = said.unwrap_or((message, next));
        Outcome::Refused {
            reason,
            status,
            message,
            next,
            more,
        }
    }
}

/// An option without what only a page needs.
fn short(one: &Value) -> Value {
    let colour = if one["colour"] == "slate" {
        "grey"
    } else {
        text(&one["colour"])
    };
    let mut said = json!({ "name": one["name"], "colour":colour });
    if one["removing"] == true {
        said["removing"] = true.into();
    }
    for number in ["chance", "most_days"] {
        if let Some(value) = one["numbers"].get(number) {
            said[number] = value.clone();
        }
    }
    said
}

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let asked = Asked::read(work, &place).await?;
    let says = asked.says(work)?;
    asked.change(work, None, "add", says.into()).await
}

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let asked = Asked::read(work, &place).await?;
    let id = asked.named(work, "option")?.map(|one| one["id"].clone());
    let says = asked.says(work)?;
    if says.is_empty() {
        let message = "It is not clear what to change.";
        let next = work.said("Give {name}, {before}, {colour}, {chance} or {days}.");
        return Err(Problem::new("usage", message, next).into());
    }
    asked.change(work, id.as_ref(), "edit", says.into()).await
}

async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let asked = Asked::read(work, &place).await?;
    let id = asked.named(work, "option")?.map(|one| one["id"].clone());
    let to = if work.text("to") == Some("none") {
        Some(json!("none"))
    } else {
        asked.named(work, "to")?.map(|one| one["id"].clone())
    };
    if to.is_some() && to == id {
        let message = "Its records cannot go to the one that is removed, so nothing was saved.";
        let next = work.said("Name another one in {to}.");
        return Err(Problem::new("usage", message, next).into());
    }
    let wish = json!({ "to": to });
    asked.change(work, id.as_ref(), "remove", wish).await
}

/// What a change did to an option, such as `renamed the stage Meeting to Demo`. `records` are those
/// that went with it, if somebody knows how many.
pub fn sentence(change: &Value, records: Option<i64>) -> String {
    sentence_about(change, records, None)
}

pub(crate) fn sentence_about(change: &Value, records: Option<i64>, field: Option<&str>) -> String {
    let (kind, name) = (noun(text(&change["list"])), text(&change["name"]));
    let qualified;
    let name = if let Some(field) = field {
        qualified = format!("{name} of {field}");
        &qualified
    } else {
        name
    };
    let record = if matches!(kind, STAGE | "reason" | "type" | "role") {
        "deal"
    } else {
        "record"
    };
    let deals = match records {
        None => format!("{record}s"),
        Some(1) => format!("1 {record}"),
        Some(n) => format!("{n} {record}s"),
    };
    let to = change["to"]["name"].as_str().filter(|_| records != Some(0));
    let emptied = change["empty"] == true && records != Some(0);
    match (text(&change["what"]), to) {
        ("added", _) => format!("added the {kind} {name}"),
        ("removed", Some(to)) if kind == STAGE => {
            format!("removed the stage {name} and moved its {deals} to {to}")
        }
        ("removed", Some(to)) => format!("removed the {kind} {name} and gave its {deals} {to}"),
        ("removed", None) if emptied => {
            format!("removed the {kind} {name} and left its {deals} without one")
        }
        ("removed", None) => format!("removed the {kind} {name}"),
        ("restored", Some(to)) => {
            format!("brought the {kind} {name} back, with {deals} from {to}")
        }
        ("restored", None) if emptied => {
            format!("brought the {kind} {name} back, with {deals}")
        }
        ("restored", None) => format!("brought the {kind} {name} back"),
        _ => match all(&change["fields"]) {
            [only] if only["field"] == "name" => format!(
                "renamed the {kind} {} to {}",
                text(&only["before"]),
                text(&only["after"])
            ),
            [only] if only["field"] == "place" => format!("moved the {kind} {name}"),
            fields => {
                let parts = fields.iter().map(|one| {
                    let field = text(&one["field"]);
                    if field == "place" {
                        return "its place".to_owned();
                    }
                    let [before, after] = ["before", "after"].map(|part| value(field, &one[part]));
                    format!("{} from {before} to {after}", label(field).to_lowercase())
                });
                let parts: Vec<_> = parts.collect();
                format!("changed the {kind} {name}: {}", parts.join(", "))
            }
        },
    }
}

/// What people call a field of an option.
pub(crate) fn label(field: &str) -> &str {
    match field {
        "name" => "Name",
        "colour" => "Colour",
        "place" => "Place",
        "chance" => "Chance",
        "most_days" => "Days",
        other => other,
    }
}

fn value(field: &str, value: &Value) -> String {
    match (field, value) {
        (_, Value::Null) => "none".to_owned(),
        ("chance", value) => format!("{value}%"),
        (_, Value::String(text)) => text.clone(),
        (_, value) => value.to_string(),
    }
}

/// An option that an undo left as it is, in the words of a list of what stayed.
pub(crate) fn stayed(one: &Value) -> Value {
    let kind = noun(text(&one["option"]["list"]));
    let name = text(&one["option"]["name"]);
    let field = text(&one["field"]);
    let [want, now] = ["want", "now"].map(|part| value(field, &one[part]));
    let why = match (text(&one["because"]), field) {
        ("changed", "place") => "somebody moved it since".to_owned(),
        ("changed", _) => format!("somebody made it {now} since, and it was {want}"),
        ("taken", _) => format!("another {kind} is called {want} by now"),
        ("linked", _) => "records have it by now".to_owned(),
        ("last", _) => format!("it is the last {kind}"),
        (other, _) => other.to_owned(),
    };
    json!({
        "kind": kind, "name": name, "because": one["because"], "why": why,
        "field": one["field"], "label": one["field"].as_str().map(label),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_history_says_what_became_of_an_option() {
        let change = |what: &str, fields: Value, to: Value| json!({ "list": "stage", "name": "Demo", "what": what, "fields": fields, "to": to });
        let field = |name: &str, before: Value, after: Value| json!({ "field": name, "before": before, "after": after });
        let named = field("name", "Meeting".into(), "Demo".into());
        let likely = field("chance", 30.into(), 40.into());
        let days = field("most_days", Value::Null, 7.into());
        let place = field("place", "2".into(), "2.5".into());
        let to = json!({ "name": "Proposal" });
        for (one, records, says) in [
            (
                change("added", json!([]), Value::Null),
                None,
                "added the stage Demo",
            ),
            (
                change("edited", json!([named]), Value::Null),
                Some(0),
                "renamed the stage Meeting to Demo",
            ),
            (
                change("edited", json!([place]), Value::Null),
                None,
                "moved the stage Demo",
            ),
            (
                change("edited", json!([likely, days, place]), Value::Null),
                None,
                "changed the stage Demo: chance from 30% to 40%, days from none to 7, its place",
            ),
            (
                change("removed", json!([]), to.clone()),
                Some(34),
                "removed the stage Demo and moved its 34 deals to Proposal",
            ),
            (
                change("removed", json!([]), to.clone()),
                Some(0),
                "removed the stage Demo",
            ),
            (
                change("restored", json!([]), to),
                Some(1),
                "brought the stage Demo back, with 1 deal from Proposal",
            ),
        ] {
            assert_eq!(sentence(&one, records), says);
        }
        let lost = json!({ "list": "lost_because", "name": "Price", "what": "added" });
        assert_eq!(sentence(&lost, None), "added the reason Price");
        let tier = json!({"list":"company.own.tier","name":"Silver","what":"removed","empty":true});
        assert_eq!(
            sentence_about(&tier, Some(3), Some("Tier")),
            "removed the option Silver of Tier and left its 3 records without one"
        );
        let gone =
            |what: &str| json!({ "list": "source", "name": "Fair", "what": what, "empty": true });
        for (what, records, says) in [
            (
                "removed",
                3,
                "removed the source Fair and left its 3 records without one",
            ),
            ("removed", 0, "removed the source Fair"),
            (
                "restored",
                3,
                "brought the source Fair back, with 3 records",
            ),
        ] {
            assert_eq!(sentence(&gone(what), Some(records)), says);
        }
    }
}
