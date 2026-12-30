//! The group `record` in a terminal: how somebody writes a record, and how they read the answers.
//! What each command does is in `crates/actions`.
mod history;
mod written;

use clap::Arg;
use serde_json::Value;
use snowblocks_actions::amount::{Amount, Money};
use snowblocks_actions::person::called;
use snowblocks_actions::record as shared;
use snowblocks_actions::words::time;

use self::history::{history, undone};
pub(crate) use self::written::typed;
use crate::app::quoted;
use crate::ask::text;
use crate::native_blocks::pipeline::option::numbers_of;
use crate::output::Here;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(
            &shared::LIST,
            "Give --where once for each condition: a field, an operator and a value. Options,\n\
             people and companies go by name. is not also finds those that say nothing.\n\n\
             Examples:\n  \
             NAME record list contact --search berg --sort \"created_at desc\"\n  \
             NAME record list contact --where \"status is Customer\"\n  \
             NAME record list contact --where \"owner is not felix\"\n  \
             NAME record list company --where \"employees more than 50\"\n  \
             NAME record list deal --where \"value more than 18k\" --sort \"value desc\"\n  \
             NAME record list deal --where \"expected_close before today\"\n  \
             NAME record list contact --trash",
            &["kind"],
            listed,
        )
        .with(one_condition_each),
        Entry::of(
            &shared::SHOW,
            "Examples:\n  NAME record show \"Nora Lind\"\n  NAME record show lind.example",
            &["record"],
            shown,
        ),
        Entry::of(
            &shared::ADD,
            "Write a field again for each of its values. With - instead of them it reads a\n\
             list of records as JSON from standard input.\n\n\
             Examples:\n  \
             NAME record add contact name=\"Nora Lind\" emails=nora@lind.example\n  \
             NAME record add contact name=\"Omar Berg\" new_company=Berg\n  \
             NAME record add company name=Lind domains=lind.example status=Customer\n  \
             NAME record add deal name=Pilot company=Lind new_contact=\"Nora Lind\"\n  \
             NAME record add deal company=Lind value=\"1,500 + 600/month for 24 months\"\n  \
             echo '[{\"name\":\"Nora\",\"companies\":[\"Lind\",\"Berg\"]}]' |\n    \
             NAME record add contact -",
            &["kind", "records"],
            added,
        ),
        Entry::of(
            &shared::EDIT,
            "The refusal then has both values. Changes that others made to other fields stay.\n\n\
             = sets a field, and with nothing behind it empties it. Where a field has several\n\
             values, += adds one and -= removes one. With - instead of the ID it reads a list\n\
             as JSON from standard input, each with id, version, set, add and remove.\n\n\
             Examples:\n  \
             NAME record edit ID --version 3 name=\"Nora Berg\" owner=felix\n  \
             NAME record edit ID --version 4 emails+=nora@berg.example phones-=\"777 123 456\"\n  \
             NAME record edit ID --version 2 stage=Proposal expected_close=2030-05-31",
            &["records"],
            edited,
        )
        .with(one_or_many),
        Entry::of(
            &shared::REMOVE,
            "NAME record erase erases them before that.\n\n\
             Example:\n  NAME record remove ID",
            &["records"],
            removed,
        ),
        Entry::of(
            &shared::RESTORE,
            "Example:\n  NAME record restore ID",
            &["records"],
            restored,
        ),
        Entry::of(
            &shared::UNDO,
            "A long run takes a while. Whoever stops it can go on with --undo, and record history\n\
             has the ID of that as well.\n\n\
             Example:\n  NAME record undo ID",
            &["id"],
            undone,
        ),
        Entry::of(
            &shared::ERASE,
            "Example:\n  NAME record erase ID",
            &["records"],
            erased,
        ),
        Entry::of(
            &shared::HISTORY,
            "Examples:\n  NAME record history\n  NAME record history nora@lind.example",
            &["record"],
            history,
        ),
        Entry::of(
            &shared::FIELDS,
            "Example:\n  NAME record fields company",
            &["kind"],
            fields,
        ),
    ],
};

/// The record that a terminal edits, and the version that it was decided from.
const RECORD: &str = "record";
const VERSION: &str = "version";

/// The kind can stand behind a condition, so an option takes only one.
pub(crate) fn one_condition_each(options: Vec<Arg>) -> Vec<Arg> {
    let options = options.into_iter().map(|option| match option.get_id() {
        conditions if ["where", "any"].contains(&conditions.as_str()) => option.num_args(1),
        _ => option,
    });
    options.collect()
}

/// A terminal edits one record, so its ID stands before its fields.
fn one_or_many(options: Vec<Arg>) -> Vec<Arg> {
    let record = Arg::new(RECORD)
        .value_name("ID")
        .help("Its ID, name or address, or - for JSON");
    let version = Arg::new(VERSION)
        .long(VERSION)
        .value_name("NUMBER")
        .help("The version from which you decided this")
        .value_parser(clap::value_parser!(u64).range(1..));
    let options = options.into_iter().map(|option| match option.get_id() {
        fields if fields == "records" => option
            .required(false)
            .num_args(0..)
            .help("What to change, unless it is JSON"),
        _ => option,
    });
    [record.required(true)]
        .into_iter()
        .chain(options)
        .chain([version])
        .collect()
}

/// Some records have only an address.
pub(crate) fn name(record: &Value) -> &str {
    match shared::called(record) {
        "" => "Without a name",
        name => name,
    }
}

/// A value as a person reads it, also somebody.
fn said(value: &Value) -> String {
    said_as(value, &Value::Null)
}

/// The same for a link to a record, with what it says. `reads` has the words for that, see `reads`.
fn said_as(value: &Value, reads: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        Value::Array(all) => {
            let all: Vec<_> = all.iter().map(|one| said_as(one, reads)).collect();
            // Otherwise nobody can tell where one of them ends.
            let has_comma = all.iter().any(|one| one.contains(", "));
            all.join(if has_comma { "; " } else { ", " })
        }
        Value::Object(one) if one.contains_key("username") => {
            let left = if one.get("left") == Some(&true.into()) {
                ", who left"
            } else {
                ""
            };
            called(value) + left
        }
        // Only money has a currency.
        Value::Object(one) if one.contains_key("currency") => priced(value),
        Value::Object(_) => {
            let name = match text(&value["name"]) {
                "" => text(&value["id"]),
                name => name,
            };
            let reads = reads.as_object().into_iter().flatten();
            let parts = reads.map(|(key, reads)| (said(&value[key]), text(reads)));
            let parts = parts.filter(|(part, _)| !part.is_empty());
            parts.fold(name.to_owned(), |name, (part, reads)| {
                // One after the other, because a name can have anything in it.
                let around = reads
                    .split("{record}")
                    .map(|text| text.replace("{part}", &part));
                around.collect::<Vec<_>>().join(&name)
            })
        }
        other => other.to_string(),
    }
}

/// A value in money, with all of it where somebody would have to work that out.
fn priced(value: &Value) -> String {
    let Some(money) = Money::of(value) else {
        return total(value);
    };
    let said = match money.monthly {
        // What Snowblocks worked out is one amount.
        None if value["once"].is_null() => return total(value),
        Some(_) => format!("{}, {} in total", money.said(), total(value)),
        None => money.said(),
    };
    // Only one in another currency than the workspace says what it is worth in that.
    match (&value["worth_in"], &value["worth"]) {
        (Value::Null, _) => said,
        (_, Value::Null) => format!("{said}, without a rate"),
        (own, worth) => format!("{said}, worth {}", amount(worth, own)),
    }
}

/// All of a value in money.
pub(crate) fn total(value: &Value) -> String {
    amount(&value["total"], &value["currency"])
}

/// An exact amount of an answer, as a person reads it.
pub(crate) fn amount(exact: &Value, currency: &Value) -> String {
    Amount::exact(text(exact)).map_or_default(|amount| amount.said(text(currency)))
}

/// What a list is worth, below its last record. A kind that is worth nothing has no sums.
fn worth(answer: &Value) -> Option<String> {
    let sums = Some(&answer["sums"]).filter(|sums| sums.is_object())?;
    let count = answer["count"].as_i64().filter(|count| *count > 0)?;
    Some(worth_of(count, text(&answer["kind"]), sums))
}

/// Such as `3 deals, 1,200 EUR, 300 EUR expected`.
pub(crate) fn worth_of(count: i64, kind: &str, sums: &Value) -> String {
    let what = if count == 1 {
        kind.to_owned()
    } else {
        several(kind)
    };
    let of = |part: &str| amount(&sums[part], &sums["currency"]);
    let said = format!(
        "{count} {what}, {}, {} expected",
        of("total"),
        of("expected")
    );
    match sums["without_rate"].as_i64() {
        Some(1..) => format!("{said}, {} without a rate", sums["without_rate"]),
        _ => said,
    }
}

fn labelled<'a>(answer: &'a Value, field: &str) -> Option<&'a Value> {
    let mut all = answer["labels"].as_array().into_iter().flatten();
    all.find(|one| one[0] == field)
}

/// What people call a field.
fn label<'a>(answer: &'a Value, field: &'a str) -> &'a str {
    labelled(answer, field).map_or(field, |one| text(&one[1]))
}

/// How a link in this field reads with what it says, such as `{part} at {record}` for each part.
fn reads<'a>(answer: &'a Value, field: &str) -> &'a Value {
    labelled(answer, field).map_or(&Value::Null, |one| &one[2])
}

fn capital(word: &str) -> String {
    let mut letters = word.chars();
    let first = letters.next().map(|first| first.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

fn several(kind: &str) -> String {
    match kind.strip_suffix('y') {
        Some(start) => format!("{start}ies"),
        None => format!("{kind}s"),
    }
}

fn records(answer: &Value) -> &[Value] {
    answer["records"].as_array().map_or(&[], Vec::as_slice)
}

/// What somebody asked a list for, as they have to write it again to go on.
pub(crate) fn asked(answer: &Value) -> String {
    let conditions = [("where", "conditions"), ("any", "any")].into_iter();
    let conditions = conditions.flat_map(|(name, all)| {
        let all = answer[all].as_array().into_iter().flatten();
        all.map(move |one| (name, one))
    });
    let all = [("search", &answer["search"]), ("sort", &answer["sort"])];
    let all = all.into_iter().chain(conditions);
    let written = all.filter_map(|(name, value)| {
        let value = quoted(value.as_str()?);
        Some(format!(" --{name} {value}"))
    });
    written.collect()
}

/// A field that somebody asked a list about, and which a row does not have anyway.
struct AskedAbout<'a> {
    field: &'a str,
    label: String,
    reads: &'a Value,
}

impl AskedAbout<'_> {
    /// Such as `expected close 2030-05-31`. Empty where the record says nothing.
    fn said(&self, record: &Value) -> String {
        let value = match text(&record[self.field]) {
            at if self.field == "created_at" => time(at),
            _ => said_as(&record[self.field], self.reads),
        };
        if value.is_empty() {
            return value;
        }
        format!("{} {value}", self.label)
    }
}

/// The fields of the conditions and of the order, as somebody wrote them: by their key or by what
/// people call them.
fn asked_about(answer: &Value) -> Vec<AskedAbout<'_>> {
    const IN_ROW: &[&str] = &["name", "stage", "value", "company"];
    let conditions = ["conditions", "any"].into_iter();
    let conditions = conditions.flat_map(|all| answer[all].as_array().into_iter().flatten());
    let sort = text(&answer["sort"]).split(',');
    let written = conditions.map(text).chain(sort).map(str::trim);
    let labels: Vec<_> = answer["labels"].as_array().into_iter().flatten().collect();
    let mut all: Vec<AskedAbout<'_>> = Vec::new();
    for written in written {
        let written = written.to_lowercase();
        let begins = |name: &str| {
            let rest = written.strip_prefix(&name.to_lowercase());
            rest.is_some_and(|rest| !name.is_empty() && (rest.is_empty() || rest.starts_with(' ')))
        };
        let fits = labels.iter().filter_map(|one| {
            let named = [text(&one[0]), text(&one[1])].into_iter();
            let longest = named.filter(|name| begins(name)).map(str::len).max()?;
            Some((longest, one))
        });
        let Some((_, one)) = fits.max_by_key(|(longest, _)| *longest) else {
            continue;
        };
        let field = text(&one[0]);
        if IN_ROW.contains(&field) || all.iter().any(|known| known.field == field) {
            continue;
        }
        let label = text(&one[1]).to_lowercase();
        all.push(AskedAbout {
            field,
            label,
            reads: &one[2],
        });
    }
    all
}

fn listed(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let records = records(answer);
    let count = answer["count"].as_i64().unwrap_or_default();
    let trash = answer["trash"] == true;
    let title = Text::title(
        &format!(
            "{} in {}{}",
            capital(&several(kind)),
            if trash { "the trash of " } else { "" },
            text(&answer["workspace"]["name"])
        ),
        &count.to_string(),
    );
    let more = asked_about(answer);
    let rows: Vec<_> = records
        .iter()
        .map(|record| {
            let id = text(&record["id"]);
            let since = record["trashed_at"].as_str();
            let since = since.map(|at| format!("since {}", time(at)));
            // Two deals can have one name.
            let value = total(&record["value"]);
            let about = [
                text(&record["stage"]),
                &value,
                text(&record["company"]["name"]),
            ];
            let about = [id, since.as_deref().unwrap_or_default()]
                .into_iter()
                .chain(about);
            let more: Vec<_> = more.iter().map(|one| one.said(record)).collect();
            let about = about.chain(more.iter().map(String::as_str));
            let about: Vec<_> = about.filter(|one| !one.is_empty()).collect();
            Row::new(name(record), &about.join(", "))
        })
        .collect();
    let mut list = title.rows(&rows);
    if let Some(worth) = worth(answer) {
        list = list.line(&worth);
    }
    let asked = asked(answer);
    match answer["cursor"].as_str() {
        Some(cursor) => {
            let trash = if trash { " --trash" } else { "" };
            let command = format!("record list {kind}{trash}{asked} --cursor {cursor}");
            list.next(&here.command(&command))
        }
        // Nothing fits, which does not mean that somebody is missing.
        None if rows.is_empty() && !asked.is_empty() => {
            list.next(&here.command(&format!("record list {kind}")))
        }
        None if trash && rows.is_empty() => list,
        None if trash => list.next(&here.command("record restore ID")),
        None if rows.is_empty() => {
            // A deal is about somebody.
            let about = if kind == "deal" {
                "new_company"
            } else {
                "name"
            };
            list.next(&here.command(&format!("record add {kind} {about}=NAME")))
        }
        None => list.next(&here.command("record show ID")),
    }
}

fn shown(answer: &Value, here: &Here) -> Text {
    let record = &answer["record"];
    let title = Text::title(name(record), &format!("version {}", record["version"]));
    let labels = answer["labels"].as_array().into_iter().flatten();
    let mut rows = Vec::new();
    for one in labels {
        let field = text(&one[0]);
        // The title says it.
        if field == "name" {
            continue;
        }
        let value = match text(&record[field]) {
            at if field == "created_at" => time(at),
            _ => said_as(&record[field], &one[2]),
        };
        // It says nothing there, or only somebody in the trash, whom nobody is shown.
        if value.is_empty() {
            continue;
        }
        rows.push(Row::new(text(&one[1]), &value));
    }
    if let Some(since) = record["trashed_at"].as_str() {
        rows.push(Row::new("In the trash since", &time(since)));
    }
    let id = text(&record["id"]);
    rows.push(Row::new("ID", id));
    title
        .rows(&rows)
        .next(&here.command(&format!("record history {id}")))
}

/// What two records have in common.
fn because(all: &Value) -> String {
    let words = all
        .as_array()
        .into_iter()
        .flatten()
        .map(|one| match text(one) {
            "email" => "same email address",
            "profile" => "same profile",
            "domain" => "same domain",
            "phone" => "same phone",
            _ => "similar name",
        });
    words.collect::<Vec<_>>().join(", ")
}

/// Who was added by the same save, because one of its records names them.
fn also(answer: &Value) -> impl Iterator<Item = Row> {
    let also = answer["also"].as_array().into_iter().flatten();
    let added = also.filter(|one| one["replaced"].is_null());
    added.map(|one| {
        let label = format!("Also added {}", text(&one["name"]));
        Row::new(&label, text(&one["id"]))
    })
}

fn added(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let workspace = text(&answer["workspace"]["name"]);
    let records = records(answer);
    let (what, next) = match records {
        [record] => {
            let what = match shared::called(record) {
                "" => format!("a {kind}"),
                name => name.to_owned(),
            };
            (what, format!("record show {}", text(&record["id"])))
        }
        _ => (
            format!("{} {}", records.len(), several(kind)),
            format!("record list {kind}"),
        ),
    };
    let mut rows: Vec<_> = records
        .iter()
        .take(if records.len() > 20 { 0 } else { 20 })
        .map(|one| {
            Row::new(
                if records.len() == 1 { "ID" } else { name(one) },
                text(&one["id"]),
            )
        })
        .collect();
    rows.extend(also(answer));
    let mut done = Text::done(&format!("Added {what} to {workspace}")).rows(&rows);
    for record in records {
        let similar = record["similar"].as_array().into_iter().flatten();
        let similar = similar.map(|one| {
            let trash = if one["trashed_at"].is_null() {
                ""
            } else {
                ", in the trash"
            };
            let says = format!("{}{trash}, {}", because(&one["because"]), text(&one["id"]));
            Row::new(name(one), &says)
        });
        let similar: Vec<_> = similar.collect();
        if !similar.is_empty() {
            let line = format!("{} may be the same as:", name(record));
            done = done.line(&line).rows(&similar);
        }
    }
    let done = also_changed(done, answer);
    done.next(&here.command(&next))
}

/// Whoever changed because of this, such as a company that became a customer.
pub(crate) fn also_changed(done: Text, answer: &Value) -> Text {
    let also = answer["also"].as_array().into_iter().flatten();
    also.fold(done, |done, one| match changes(answer, &one["replaced"]) {
        rows if rows.is_empty() => done,
        rows => done
            .line(&format!("Also changed {}", name(one)))
            .rows(&rows),
    })
}

fn or_nothing(value: &Value, reads: &Value) -> String {
    match said_as(value, reads) {
        value if value.is_empty() => "nothing".to_owned(),
        value => value,
    }
}

/// What a field said and what it says now. Of an address that came or went there is only one.
fn changes(answer: &Value, fields: &Value) -> Vec<Row> {
    let all = fields.as_array().into_iter().flatten();
    all.map(|one| {
        let field = text(&one["field"]);
        let [before, after] =
            ["before", "after"].map(|part| or_nothing(&one[part], reads(answer, field)));
        Row::new(label(answer, field), &format!("{before} → {after}"))
    })
    .collect()
}

fn edited(answer: &Value, here: &Here) -> Text {
    let records = records(answer);
    let next = match records {
        [record] => format!("record show {}", text(&record["id"])),
        _ => "record show ID".to_owned(),
    };
    let says = |record: &Value| {
        if changes(answer, &record["replaced"]).is_empty() {
            format!("{} said this already", name(record))
        } else {
            let version = &record["version"];
            format!("Changed {}, which is version {version} now", name(record))
        }
    };
    let changes = |record: &Value| changes(answer, &record["replaced"]);
    let done = if let [record] = records {
        Text::done(&says(record)).rows(&changes(record))
    } else {
        let many = Text::done(&format!("Saved {} records", records.len()));
        let all = records.iter();
        all.fold(many, |text, one| text.line(&says(one)).rows(&changes(one)))
    };
    let done = done.rows(&also(answer).collect::<Vec<_>>());
    let done = also_changed(done, answer);
    done.next(&here.command(&next))
}

fn removed(answer: &Value, here: &Here) -> Text {
    match records(answer) {
        [record] => Text::done(&format!("Moved {} to the trash", name(record)))
            .next(&here.command(&format!("record restore {}", text(&record["id"])))),
        all => Text::done(&format!("Moved {} records to the trash", all.len()))
            .next(&here.command("record restore ID")),
    }
}

fn restored(answer: &Value, here: &Here) -> Text {
    let records = records(answer);
    let (what, next) = match records {
        [record] => (name(record).to_owned(), text(&record["id"])),
        all => (format!("{} records", all.len()), "ID"),
    };
    let mut done = Text::done(&format!("Brought {what} back"));
    for record in records {
        let taken = record["taken"].as_array().into_iter().flatten();
        let taken: Vec<_> = taken
            .map(|one| Row::new(&said(&one["value"]), &whose(&one["has"])))
            .collect();
        if !taken.is_empty() {
            let line = format!("{} comes back without what others have now:", name(record));
            done = done.line(&line).rows(&taken);
        }
    }
    done.next(&here.command(&format!("record show {next}")))
}

/// Who has an address now.
fn whose(has: &Value) -> String {
    if has.is_null() {
        return "nobody has it now".to_owned();
    }
    format!("belongs to {}, {}", name(has), text(&has["id"]))
}

fn erased(answer: &Value, here: &Here) -> Text {
    let what = match records(answer) {
        [record] => name(record).to_owned(),
        all => format!("{} records", all.len()),
    };
    Text::done(&format!("Erased {what} for good")).next(&here.command("record history"))
}

fn fields(answer: &Value, here: &Here) -> Text {
    let kind = text(&answer["kind"]);
    let mut list = Text::title(&format!("What a {kind} can say"), "");
    let all = answer["fields"].as_array().into_iter().flatten();
    let rows: Vec<_> = all
        .filter(|one| one["made"] != true)
        .map(|one| {
            let options = one["options"].as_array().into_iter().flatten();
            let options = options.map(|option| {
                let name = text(option);
                let numbers = &one["numbers"][name];
                match &*numbers_of(numbers) {
                    "" => name.to_owned(),
                    says => format!("{name} ({says})"),
                }
            });
            let options = options.collect::<Vec<_>>().join(", ");
            let most = one["most"].as_u64();
            let parts = [
                text(&one["name"]).to_owned(),
                options,
                text(&one["about"]).to_owned(),
                most.map_or_default(|most| format!("Up to {most}")),
            ];
            let parts: Vec<_> = parts.into_iter().filter(|part| !part.is_empty()).collect();
            Row::new(text(&one["field"]), &parts.join(". "))
        })
        .collect();
    list = list.rows(&rows);
    list.next(&here.command(&format!("record list {kind}")))
}

/// Who changed something meanwhile, if somebody knows that.
fn by(changed: &Value) -> Option<String> {
    let person = Some(&changed["person"]).filter(|person| person.is_object());
    let agent = changed["agent"].as_str();
    let agent = agent.map_or_default(|agent| format!(" with {agent}"));
    person.map(|person| format!("{}{agent}", called(person)))
}

/// What is in the way of a change that was refused. `answer` has the labels of the fields.
pub(crate) fn problems(all: &[Value], answer: &Value) -> Vec<Row> {
    let several = all.iter().any(|one| one["at"] != 0);
    let row = |one: &Value| {
        let reads = reads(answer, text(&one["field"]));
        let or_nothing = |value: &Value| or_nothing(value, reads);
        let want = match &one["want"] {
            Value::Null => or_nothing(&one["saw"]),
            want => said_as(want, reads),
        };
        let says = match text(&one["reason"]) {
            "changed" => {
                let [want, saved] = ["want", "saved"].map(|part| or_nothing(&one[part]));
                match by(&one["changed"]) {
                    Some(who) => format!("you want {want}, and {who} changed it to {saved}"),
                    None => format!("you want {want}, and it says {saved} now"),
                }
            }
            "taken" => {
                let has = &one["has"];
                format!("{want} belongs to {}, {}", name(has), text(&has["id"]))
            }
            "missing" => format!("{want} is not in this workspace"),
            "too_many" => "too many".to_owned(),
            "removed" => format!("{want} was removed"),
            _ if one["want"].is_null() => "cannot be saved like this".to_owned(),
            _ => format!("{want} cannot be saved"),
        };
        let field = one["field"].as_str()?;
        let field = labelled(answer, field).map_or_else(
            || capital(&field.trim_start_matches("own.").replace('_', " ")),
            |one| text(&one[1]).to_owned(),
        );
        let at = one["at"].as_u64().unwrap_or_default() + 1;
        // Where there are many, somebody has to find the one it is about.
        let label = if several {
            format!("{at}. {field}")
        } else {
            field
        };
        Some(Row::new(&label, &says))
    };
    all.iter().filter_map(row).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn rendered(text: fn(&Value, &Here) -> Text, answer: &Value) -> String {
        text(answer, &Here::named("snowblocks")).render(false)
    }

    #[test]
    fn a_list_goes_on_with_the_same_question() {
        let mut answer = json!({
            "workspace": { "name": "North" }, "kind": "contact", "trash": false, "count": 60,
            "search": "berg", "sort": "created_at desc", "conditions": ["owner is not o'hara"],
            "records": [{ "id": "c1", "name": "Nora Berg" }], "cursor": "abc",
        });
        let next = |answer: &Value| {
            let text = rendered(listed, answer);
            let (_, next) = text.split_once("Next: ").unwrap();
            // A long command goes on in the next line.
            next.replace(" \\\n", " ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        };
        assert_eq!(
            next(&answer),
            r"snowblocks record list contact --search berg --sort 'created_at desc' --where 'owner is not o'\''hara' --cursor abc"
        );
        answer["records"] = json!([]);
        answer["cursor"] = Value::Null;
        assert_eq!(next(&answer), "snowblocks record list contact");
    }

    #[test]
    fn two_deals_of_one_name_are_told_apart() {
        let answer = json!({
            "workspace": { "name": "North" }, "kind": "deal", "trash": false, "count": 2,
            "records": [
                { "id": "d1", "name": "Pilot", "stage": "New", "company": { "id": "k1", "name": "Berg" },
                    "value": { "monthly": "833.333333", "months": 12, "currency": "EUR", "total": "10000" } },
                { "id": "d2", "name": "Pilot", "stage": "Proposal" },
            ],
            "sums": { "currency": "EUR", "total": "10000", "expected": "1000.50", "without_rate": 0 },
        });
        let mut lacks = answer.clone();
        lacks["sums"]["without_rate"] = 1.into();
        let lacks = rendered(listed, &lacks);
        assert!(
            lacks.contains("€1,000.50 expected, 1 without a rate\n"),
            "{lacks}"
        );
        let text = rendered(listed, &answer);
        assert!(
            text.contains("  Pilot  d1, New, €10,000, Berg\n  Pilot  d2, Proposal\n\n  2 deals, €10,000, €1,000.50 expected\n"),
            "{text}"
        );
    }

    #[test]
    fn a_list_says_the_fields_that_somebody_asked_about() {
        let mut answer = json!({
            "workspace": { "name": "North" }, "kind": "deal", "trash": false, "count": 1,
            "conditions": ["expected_close before today", "stage is New"],
            "sort": "Owner desc, expected close",
            "labels": [["stage", "Stage"], ["expected", "Expected"], ["owner", "Owner"],
                ["expected_close", "Expected close"], ["created_at", "Created"]],
            "records": [{ "id": "d1", "name": "Pilot", "stage": "New", "expected": "no",
                "expected_close": "2030-05-31", "owner": { "username": "nora", "name": "Nora" } }],
        });
        let row = |answer: &Value| {
            let text = rendered(listed, answer);
            let mut lines = text.lines();
            let row = lines.find(|line| line.contains("Pilot"));
            row.unwrap().trim().to_owned()
        };
        let owner = called(&answer["records"][0]["owner"]);
        let whole = format!("Pilot  d1, New, expected close 2030-05-31, owner {owner}");
        assert_eq!(row(&answer), whole);
        answer["records"][0]["expected_close"] = Value::Null;
        answer["sort"] = Value::Null;
        assert_eq!(row(&answer), "Pilot  d1, New");
    }

    #[test]
    fn several_contacts_stay_apart_from_their_roles() {
        let [nora, omar, zoe] = [("Nora", "Decides"), ("Omar", "Signs"), ("Zoe", "")]
            .map(|(name, role)| json!({ "id": "c", "name": name, "role": role }));
        let reads = json!({ "role": "{record}, {part}" });
        let said = |all: &[&Value]| said_as(&json!(all), &reads);
        assert_eq!(
            said(&[&nora, &omar, &zoe]),
            "Nora, Decides; Omar, Signs; Zoe"
        );
        assert_eq!(said(&[&zoe, &zoe]), "Zoe, Zoe");
    }

    #[test]
    fn a_value_is_said_in_words_with_all_of_it() {
        let year = json!({ "monthly": "833.333333", "months": 12, "currency": "EUR",
            "total": "10000", "worth": "10000" });
        assert_eq!(
            said(&year),
            "€833.33 a month for 12 months, €10,000 in total"
        );
        let once = json!({ "once": "1250.50", "currency": "USD", "total": "1250.50" });
        assert_eq!(said(&once), "$1,250.50 one-off");
        // One in another currency than the workspace.
        let mut pounds = json!({ "once": "6600", "currency": "GBP", "total": "6600",
            "worth": "7590", "worth_in": "EUR" });
        assert_eq!(said(&pounds), "£6,600 one-off, worth €7,590");
        pounds["worth"] = Value::Null;
        assert_eq!(said(&pounds), "£6,600 one-off, without a rate");
    }

    #[test]
    fn nobody_in_the_trash_leaves_an_empty_line() {
        let answer = json!({
            "record": { "id": "d1", "version": 2, "name": "Pilot", "company": null, "contacts": [],
                "stage": "New", "before": [{ "name": "Talks", "days": 5 }] },
            "labels": [["name", "Name"], ["company", "Company"], ["contacts", "Contacts"],
                ["stage", "Stage"], ["before", "Before", { "days": "{record} {part}" }]],
        });
        assert_eq!(
            rendered(shown, &answer),
            "
  Pilot  version 2

  Stage   New
  Before  Talks 5
  ID      d1

  Next: snowblocks record history d1

"
        );
    }

    #[test]
    fn a_change_says_what_was_there_before() {
        let answer = json!({
            "workspace": { "name": "North" },
            "labels": [["last_name", "Last name"], ["owner", "Owner"],
                ["companies", "Companies", { "job_title": "{part} at {record}" }]],
            "records": [{
                "kind": "contact", "id": "c1", "version": 4, "name": "Nora Berg",
                "replaced": [
                    { "field": "last_name", "before": "Lind", "after": "Berg" },
                    { "field": "owner", "before": { "username": "mia", "name": "Mia Lee", "left": true }, "after": null },
                    { "field": "companies", "before": null, "after": { "id": "k1", "name": "Berg", "job_title": "Adviser" } },
                ],
            }],
        });
        assert_eq!(
            rendered(edited, &answer),
            "
  ✓ Changed Nora Berg, which is version 4 now

  Last name  Lind → Berg
  Owner      Mia Lee (mia), who left → nothing
  Companies  nothing → Adviser at Berg

  Next: snowblocks record show c1

"
        );
    }

    #[test]
    fn a_refusal_names_both_values_and_who_has_an_address() {
        let rows = problems(
            &[
                json!({ "at": 0, "reason": "changed", "field": "last_name", "saw": "Lind", "want": "Holm", "saved": "Berg" }),
                json!({ "at": 0, "reason": "changed", "field": "stage", "want": "Meeting", "saved": "Proposal",
                    "changed": { "person": { "username": "mia", "name": "Mia Lee" }, "agent": "Helper" } }),
                json!({ "at": 0, "reason": "taken", "field": "emails", "want": "n@x.example", "has": { "id": "c2", "name": "Omar" } }),
                json!({ "at": 0, "reason": "too_many", "field": "contacts", "want": null }),
                json!({ "at": 0, "reason": "invalid", "field": "lost_note", "want": "No" }),
                json!({ "at": 0, "reason": "missing" }),
            ],
            &json!({ "labels": [["lost_note", "Note on losing"]] }),
        );
        assert_eq!(
            Text::default().rows(&rows).render(false),
            "
  Last name       you want Holm, and it says Berg now
  Stage           you want Meeting, and Mia Lee (mia) with Helper changed it to
                  Proposal
  Emails          n@x.example belongs to Omar, c2
  Contacts        too many
  Note on losing  No cannot be saved

"
        );
    }
}
