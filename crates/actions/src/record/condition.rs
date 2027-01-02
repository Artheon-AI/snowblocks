//! A condition and an order as people write them, such as `status is Customer` and `name desc`.
//! What a field can be asked comes from the instance, so a field of a team is one like every other.
use serde_json::{Value, json};

use super::names::{all, not_an_amount};
use crate::amount::Money;
use crate::outcome::Problem;
use crate::text;

/// The most conditions for one list, and the most letters in one text.
pub(super) const MOST: usize = 20;
pub(super) const LONGEST: usize = 200;
const MOST_DAYS: u64 = 36_500;

/// What the API calls an operator, and how people write it. The first way is in the examples.
/// Each can have an `is` before it.
const OPERATORS: &[(&str, &[&str])] = &[
    ("contains", &["contains"]),
    ("empty", &["is empty", "empty"]),
    (
        "filled",
        &["is filled in", "filled in", "filled", "not empty"],
    ),
    ("is_not", &["is not", "is_not"]),
    ("is", &["is"]),
    ("more_than_ago", &["more than", "more_than_ago"]),
    ("more_than_away", &["more than", "more_than_away"]),
    ("more_than", &["more than", "more_than"]),
    ("less_than", &["less than", "less_than"]),
    ("before", &["before"]),
    ("after", &["after"]),
    ("in_last", &["in the last", "in last", "in_last"]),
    ("in_next", &["in the next", "in next", "in_next"]),
    // The last one, so that `is before` is no period.
    ("during", &["during", "is in", "is", "in"]),
];

/// A condition whose field and operator are known. An option, a person or a record in it still goes
/// by name.
#[derive(Debug, PartialEq)]
pub(super) struct Condition {
    pub(super) field: Value,
    pub(super) is: &'static str,
    pub(super) value: Value,
    /// Those that say nothing there fit too.
    pub(super) or_empty: bool,
}

/// The names in `Prospect or Customer`, if it has several. An `or` in quotes belongs to its name.
pub(super) fn several(value: &Value) -> Option<Vec<Value>> {
    const OR: &str = " or ";
    let mut rest = Some(value.as_str()?);
    let mut parts: Vec<Value> = Vec::new();
    while let Some(text) = rest.map(str::trim_start) {
        let quote = text.chars().next().filter(|one| ['"', '\''].contains(one));
        let end = match quote {
            Some(quote) if text.contains(&format!("{quote}{OR}")) => {
                text.find(&format!("{quote}{OR}")).map(|at| at + 1)
            }
            Some(quote) if text.len() > 1 && text.ends_with(quote) => None,
            _ => text.find(OR),
        };
        let (one, more) = match end {
            Some(end) => (&text[..end], text[end..].strip_prefix(OR)),
            None => (text, None),
        };
        parts.push(plain(one.trim()).into());
        rest = more;
    }
    (parts.len() > 1).then_some(parts)
}

/// What comes behind these words, if the text begins with them. Letter case makes no difference.
fn behind<'a>(text: &'a str, words: &str) -> Option<&'a str> {
    let (start, rest) = text.split_at_checked(words.len())?;
    let ends = rest.is_empty() || rest.starts_with(char::is_whitespace);
    (ends && start.to_lowercase() == words.to_lowercase()).then(|| rest.trim_start())
}

/// The same without this word at its end.
fn before<'a>(text: &'a str, word: &str) -> Option<&'a str> {
    let at = text.len().checked_sub(word.len())?;
    let (rest, end) = text.split_at_checked(at)?;
    let ends = rest.is_empty() || rest.ends_with(char::is_whitespace);
    (ends && end.eq_ignore_ascii_case(word)).then(|| rest.trim_end())
}

/// The field with which a text begins, by its key or by what people call it, and the rest of it.
pub(super) fn named<'t>(
    kind: &str,
    fields: &[Value],
    given: &'t str,
) -> Result<(Value, &'t str), Problem> {
    let mut found: Vec<(&Value, bool, &str)> = Vec::new();
    for field in fields {
        let key = behind(given, text(&field["field"]))
            .or_else(|| field["id"].as_str().and_then(|id| behind(given, id)))
            .map(|rest| (field, true, rest));
        let label = text(&field["name"]);
        let alternate = all(&field["aliases"])
            .iter()
            .find_map(|name| behind(given, text(name)));
        let label = behind(given, label)
            .or_else(|| behind(given, &format!("\"{label}\"")))
            .or_else(|| behind(given, &format!("'{label}'")))
            .or(alternate)
            .map(|rest| (field, false, rest));
        found.extend(key.or(label));
    }
    // The longest one is meant, and of two that are called the same the one with this key.
    let best = found.iter().map(|(_, key, rest)| (rest.len(), !key)).min();
    found.retain(|(_, key, rest)| Some((rest.len(), !key)) == best);
    match found[..] {
        [(field, _, rest)] => Ok((field.clone(), rest)),
        [] => {
            let message = format!("A {kind} has no field with this name.");
            Err(Problem::new("no_field", message, "Take one of these.")
                .with("choices", those(fields.iter())))
        }
        _ => {
            let message = "More than one field is called that.";
            let fields = found.iter().map(|(field, ..)| *field);
            Err(
                Problem::new("ambiguous_name", message, "Take one of these instead.")
                    .with("choices", those(fields)),
            )
        }
    }
}

fn those<'a>(fields: impl Iterator<Item = &'a Value>) -> Value {
    fields
        .map(|one| json!({ "name": one["field"], "about": one["name"] }))
        .collect()
}

impl Condition {
    /// `fields` are those that a list can be asked about.
    pub(super) fn read(kind: &str, fields: &[Value], given: &str) -> Result<Self, Problem> {
        let given = given.trim();
        let about = |problem: Problem| problem.with("condition", given.into());
        if let Some(rest) = before(given, "or empty")
            && let Ok(read) = Self::read(kind, fields, rest)
            && !read.value.is_null()
        {
            return Ok(Self {
                or_empty: true,
                ..read
            });
        }
        let (field, rest) = named(kind, fields, given).map_err(about)?;
        let has = |is: &str| all(&field["operators"]).iter().any(|one| one == is);
        let refused = |message: String| {
            let next = "Write it like one of these.";
            about(Problem::new("usage", message, next).with("choices", examples(&field)))
        };
        let key = text(&field["field"]);
        let ahead = has("in_next");
        let no_days_ahead = || refused(format!("The field {key} has no days ahead."));
        let ways = Self::ways(rest);
        let Some(&(is, value)) = ways.iter().find(|(is, _)| has(is)) else {
            let mut asked = ways.iter().map(|(is, _)| *is);
            let days = asked.any(|is| ["in_next", "more_than_away"].contains(&is));
            return Err(if days && has("in_last") {
                no_days_ahead()
            } else {
                refused(format!(
                    "This is nothing that the field {key} can be asked."
                ))
            });
        };
        if is == "during" && !ahead && is_ahead(plain(value)) {
            return Err(no_days_ahead());
        }
        let value = valued(&field, is, value, ahead).map_err(about)?;
        Ok(Self {
            field,
            is,
            value,
            or_empty: false,
        })
    }

    /// Every way to read what comes behind the field.
    fn ways(rest: &str) -> Vec<(&'static str, &str)> {
        let mut ways = Vec::new();
        let inside = behind(rest, "is in").or_else(|| behind(rest, "in"));
        let names_period = inside.is_some_and(is_period);
        for (is, words) in OPERATORS {
            for start in [Some(rest), behind(rest, "is")].into_iter().flatten() {
                for word in *words {
                    let Some(value) = behind(start, word) else {
                        continue;
                    };
                    let value = value.trim();
                    let days = |value| {
                        let day = ["days", "day"].into_iter();
                        let mut day = day.filter_map(|day| before(value, day));
                        day.next().unwrap_or(value)
                    };
                    let ends = |word: &&str| before(value, word).is_some();
                    let value = match *is {
                        "empty" | "filled" if value.is_empty() => value,
                        "empty" | "filled" => continue,
                        "more_than_ago" | "more_than_away" => {
                            match before(value, &is["more_than_".len()..]) {
                                Some(value) => days(value),
                                None if word.contains('_') => days(value),
                                None => continue,
                            }
                        }
                        "more_than" if ["ago", "away"].iter().any(ends) => continue,
                        // "In next month" is the name of a month, and counts no days.
                        "in_last" | "in_next" if names_period => continue,
                        "during" if word.ends_with("in") && !names_period => continue,
                        "in_last" | "in_next" => days(value),
                        _ => value,
                    };
                    if !value.is_empty() || matches!(*is, "empty" | "filled") {
                        ways.push((*is, value));
                    }
                }
            }
        }
        ways
    }
}

/// Without the quotes that somebody put around it. Those of `"A" or "B"` belong to two names.
fn plain(value: &str) -> &str {
    let mut quotes = ['"', '\''].into_iter();
    let inside = quotes.find_map(|quote| {
        let inside = value.strip_prefix(quote)?.strip_suffix(quote)?;
        let several = [format!("{quote} or "), format!(" or {quote}")];
        (!several.iter().any(|one| inside.contains(one))).then_some(inside)
    });
    inside.unwrap_or(value)
}

/// `ahead` says whether the days of the field can lie ahead.
fn valued(field: &Value, is: &str, value: &str, ahead: bool) -> Result<Value, Problem> {
    let value = plain(value);
    let wrong = |message: &str, next: String| Err(Problem::new("usage", message, next));
    match is {
        "empty" | "filled" => Ok(Value::Null),
        "more_than" | "less_than" if field["type"] == "money" => {
            let money = Money::given(&value.into()).unwrap_or_default();
            let next = "Write one amount, such as 18k. It is compared with the whole value.";
            let (Some(once), None) = (money.once, money.monthly) else {
                return Err(not_an_amount("Not an amount.", next));
            };
            // Deals of all currencies are compared by what they are worth here.
            let own = text(&field["currencies"][0]);
            if money.currency.is_some_and(|currency| currency != own) {
                let message = format!("Values are compared in {own}.");
                let next = "Write the amount in that currency, or leave the currency out.";
                return Err(not_an_amount(&message, next));
            }
            Ok(once.to_string().into())
        }
        "more_than" | "less_than" => super::names::number(field, value),
        "in_last" | "in_next" | "more_than_ago" | "more_than_away" => match value.parse::<u64>() {
            Ok(days) if (1..=MOST_DAYS).contains(&days) => Ok(days.into()),
            _ => wrong(
                "This is no number of days.",
                format!("Write one from 1 to {MOST_DAYS}, such as 30 days."),
            ),
        },
        "before" | "after" | "during"
            if super::days::weekday(&value.to_ascii_lowercase()).is_some() || is_day(value) =>
        {
            Ok(value.into())
        }
        "during" if !is_period(value) => {
            let (days, which) = if ahead {
                ("today, tomorrow", "this, last or next")
            } else {
                ("today", "this or last")
            };
            wrong(
                "This is no period.",
                format!("Write {days}, or {which} with week, month, quarter or year."),
            )
        }
        "during" => Ok(value.to_lowercase().into()),
        "before" | "after" if is_period(value) => Ok(value.to_lowercase().into()),
        "before" | "after" if !is_day(value) => wrong(
            "This is no day.",
            "Write a day such as 2026-12-27, or today, or this week.".to_owned(),
        ),
        "contains" if value.chars().count() > LONGEST => wrong(
            "This is too long to look for.",
            format!("Write up to {LONGEST} letters."),
        ),
        _ => Ok(value.into()),
    }
}

pub(super) fn is_period(text: &str) -> bool {
    let text = text.to_lowercase();
    ["today", "tomorrow"].contains(&&*text)
        || text.split_once(' ').is_some_and(|(which, unit)| {
            ["this", "last", "next"].contains(&which)
                && ["week", "month", "quarter", "year"].contains(&unit)
        })
}

/// Whether it is a period that begins after today.
fn is_ahead(text: &str) -> bool {
    let first = text.split(' ').next().unwrap_or_default().to_lowercase();
    is_period(text) && ["tomorrow", "next"].contains(&&*first)
}

pub(super) fn is_day(text: &str) -> bool {
    let shape = text.len() == 10
        && text.bytes().enumerate().all(|(at, byte)| match at {
            4 | 7 => byte == b'-',
            _ => byte.is_ascii_digit(),
        });
    if !shape {
        return false;
    }
    let part = |from: usize, to: usize| text[from..to].parse::<u32>().unwrap_or_default();
    let (year, month, day) = (part(0, 4), part(5, 7), part(8, 10));
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let last = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    };
    year > 0 && (1..=last).contains(&day)
}

/// One condition for each thing that this field can be asked.
fn examples(field: &Value) -> Value {
    let of = |is: &str| match is {
        "empty" | "filled" => String::new(),
        "contains" => " berg".to_owned(),
        "more_than" | "less_than" if field["type"] == "money" => " 18k".to_owned(),
        "more_than" | "less_than" => " 50".to_owned(),
        "before" | "after" => " 2026-12-27".to_owned(),
        "in_last" | "in_next" => " 30 days".to_owned(),
        "more_than_ago" => " 30 days ago".to_owned(),
        "more_than_away" => " 30 days away".to_owned(),
        "during" => " this month".to_owned(),
        _ => match text(&field["options"][0]["name"]) {
            "" => " NAME".to_owned(),
            option => format!(" {option}"),
        },
    };
    let has = all(&field["operators"]).iter().filter_map(|has| {
        let (is, words) = OPERATORS.iter().find(|(is, _)| has == is)?;
        let written = format!("{} {}{}", text(&field["field"]), words[0], of(is));
        Some(json!({ "name": written }))
    });
    has.collect()
}

/// The order that somebody wrote: a field, and `desc` behind it to begin with the last. After a
/// comma comes the next one. A name of a field can have one as well.
pub(super) fn sort(kind: &str, fields: &[Value], given: &str) -> Result<Value, Problem> {
    let whole = by(kind, fields, given);
    if whole.is_ok() || !given.contains(',') {
        return Ok(json!([whole?]));
    }
    let all = given.split(',').map(|one| by(kind, fields, one));
    Ok(Value::Array(all.collect::<Result<_, _>>()?))
}

fn by(kind: &str, fields: &[Value], given: &str) -> Result<Value, Problem> {
    let given = given.trim();
    let mut descending = ["desc", "descending"].into_iter();
    let descending = descending.find_map(|word| before(given, word));
    let mut ascending = ["asc", "ascending"].into_iter();
    let ascending = ascending.find_map(|word| before(given, word));
    let field = descending.or(ascending).unwrap_or(given);
    let (field, rest) =
        named(kind, fields, field).map_err(|problem| problem.with("sort", given.into()))?;
    if !rest.is_empty() {
        let message = "This is no order.";
        let next = format!("Write a field, or {} desc.", text(&field["field"]));
        return Err(Problem::new("usage", message, next).with("sort", given.into()));
    }
    super::paths::only_one(&field).map_err(|problem| problem.with("sort", given.into()))?;
    Ok(json!({ "field": field["field"], "descending": descending.is_some() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outcome::Outcome;

    fn fields() -> Vec<Value> {
        let field = |key: &str, name: &str, operators: &[&str]| json!({ "field": key, "name": name, "operators": operators });
        let chosen = ["is", "is_not", "empty", "filled"];
        let moment = [
            "before",
            "after",
            "in_last",
            "more_than_ago",
            "during",
            "empty",
            "filled",
        ];
        let mut status = field("status", "Status", &chosen);
        status["options"] = json!([{ "id": "o1", "name": "Customer" }]);
        let mut value = field(
            "value",
            "Value",
            &["more_than", "less_than", "empty", "filled"],
        );
        value["type"] = "money".into();
        value["currencies"] = json!(["EUR"]);
        vec![
            status,
            field("owner", "Owner", &chosen),
            field("main_company", "Main company", &chosen),
            field("location", "Location", &["contains", "empty", "filled"]),
            field(
                "employees",
                "Employees",
                &["more_than", "less_than", "empty", "filled"],
            ),
            value,
            field("created_at", "Created", &moment),
            field(
                "due",
                "Due",
                &[&moment[..], &["in_next", "more_than_away"]].concat(),
            ),
            field("own.size", "Size", &chosen),
            field("own.location", "Location", &chosen),
            field("own.a", "Tier", &chosen),
            field("own.b", "Tier", &chosen),
        ]
    }

    fn read(given: &str) -> Result<(String, &'static str, Value), Value> {
        Condition::read("contact", &fields(), given)
            .map(|one| (text(&one.field["field"]).to_owned(), one.is, one.value))
            .map_err(|problem| Outcome::from(problem).output(None))
    }

    #[test]
    fn thousands_in_a_condition_are_exact() {
        let (_, _, value) = read("employees more than 1.005k").unwrap();
        assert_eq!(value, 1005);
    }

    #[test]
    fn a_condition_is_a_field_an_operator_and_a_value() {
        for (given, field, is, value) in [
            ("status is Customer", "status", "is", json!("Customer")),
            ("owner is not felix", "owner", "is_not", json!("felix")),
            (
                " Main Company is \"Berg Studio\" ",
                "main_company",
                "is",
                json!("Berg Studio"),
            ),
            (
                "location contains  Nová Paka",
                "location",
                "contains",
                json!("Nová Paka"),
            ),
            ("location is empty", "location", "empty", Value::Null),
            ("owner is not empty", "owner", "filled", Value::Null),
            ("Size is filled in", "own.size", "filled", Value::Null),
            // Somebody has an option with this name.
            ("size is \"empty\"", "own.size", "is", json!("empty")),
            (
                "size is more than 50",
                "own.size",
                "is",
                json!("more than 50"),
            ),
            (
                "employees more than 50",
                "employees",
                "more_than",
                json!(50),
            ),
            (
                "employees is less than 2.5",
                "employees",
                "less_than",
                json!(2.5),
            ),
            (
                "created_at after 2026-11-30",
                "created_at",
                "after",
                json!("2026-11-30"),
            ),
            (
                "created is before 2028-02-29",
                "created_at",
                "before",
                json!("2028-02-29"),
            ),
            ("due before Today", "due", "before", json!("today")),
            (
                "due is after next month",
                "due",
                "after",
                json!("next month"),
            ),
            (
                "created_at in the last 30 days",
                "created_at",
                "in_last",
                json!(30),
            ),
            (
                "created_at more than 1 day ago",
                "created_at",
                "more_than_ago",
                json!(1),
            ),
            (
                "created_at is this Month",
                "created_at",
                "during",
                json!("this month"),
            ),
            (
                "created during today",
                "created_at",
                "during",
                json!("today"),
            ),
            // As the fields say it.
            ("created_at in_last 7", "created_at", "in_last", json!(7)),
            (
                "created_at more_than_ago 7",
                "created_at",
                "more_than_ago",
                json!(7),
            ),
            (
                "status is_not Customer",
                "status",
                "is_not",
                json!("Customer"),
            ),
            // A field of the team is called like one of ours. The key decides.
            ("Location contains x", "location", "contains", json!("x")),
            ("own.location is X", "own.location", "is", json!("X")),
        ] {
            assert_eq!(read(given), Ok((field.to_owned(), is, value)), "{given}");
        }
    }

    #[test]
    fn money_is_compared_with_one_amount() {
        for (given, is, amount) in [
            ("value is more than €18.5k", "more_than", "18500"),
            ("value less than 1.250,50", "less_than", "1250.50"),
        ] {
            assert_eq!(read(given), Ok(("value".to_owned(), is, json!(amount))));
        }
        for (given, message) in [
            ("value more than 0,125", "Not an amount."),
            ("value more than 600 a month", "Not an amount."),
            ("value more than $5", "Values are compared in EUR."),
        ] {
            assert_eq!(read(given).unwrap_err()["message"], message, "{given}");
        }
    }

    #[test]
    fn a_day_can_lie_ahead_where_the_field_says_so() {
        for (given, is, value) in [
            ("due in the next 30 days", "in_next", json!(30)),
            ("due is in the next 1 day", "in_next", json!(1)),
            ("due in_next 7", "in_next", json!(7)),
            ("due more than 30 days away", "more_than_away", json!(30)),
            ("due is more than 1 day away", "more_than_away", json!(1)),
            ("due more_than_away 7", "more_than_away", json!(7)),
            ("due more than 7 days ago", "more_than_ago", json!(7)),
            ("due is tomorrow", "during", json!("tomorrow")),
            ("due is Next quarter", "during", json!("next quarter")),
            ("due during next year", "during", json!("next year")),
            ("due in next month", "during", json!("next month")),
            ("due is in last Week", "during", json!("last week")),
        ] {
            assert_eq!(read(given), Ok(("due".to_owned(), is, value)), "{given}");
        }
        for given in [
            "created_at in the next 30 days",
            "created_at in_next 30",
            "created_at more than 30 days away",
            "created_at is tomorrow",
            "created_at is \"next week\"",
        ] {
            let never = read(given).unwrap_err();
            let message = "The field created_at has no days ahead.";
            assert_eq!(never["message"], message, "{given}");
            assert_eq!(never["condition"], given);
            let example = json!({ "name": "created_at in the last 30 days" });
            assert_eq!(never["choices"][2], example);
        }
        // This one has no days at all.
        assert_eq!(
            read("employees in the next 30 days").unwrap_err()["message"],
            "This is nothing that the field employees can be asked."
        );
    }

    #[test]
    fn several_values_and_nothing_at_all_can_fit() {
        let read = |given| {
            let read = Condition::read("contact", &fields(), given).unwrap();
            (read.value, read.or_empty)
        };
        assert_eq!(read("location contains x or empty"), (json!("x"), true));
        // What is in quotes is looked for as it is.
        let quoted = read("location contains \"x or empty\"");
        assert_eq!(quoted, (json!("x or empty"), false));
        assert_eq!(read("location is empty"), (Value::Null, false));
        let (value, or_empty) = read("status is Customer or \"Old\" or empty");
        assert!(or_empty);
        assert_eq!(several(&value), Some(vec![json!("Customer"), json!("Old")]));
        assert_eq!(several(&json!("Customer")), None);
        for (given, all) in [
            ("\"In talks\" or \"Old\"", ["In talks", "Old"]),
            ("\"Yes or no\" or Old", ["Yes or no", "Old"]),
            ("Old or 'Yes or no'", ["Old", "Yes or no"]),
        ] {
            let given = format!("status is {given}");
            let value = Condition::read("contact", &fields(), &given).unwrap().value;
            assert_eq!(
                several(&value),
                Some(all.map(Value::from).to_vec()),
                "{given}"
            );
        }
    }

    #[test]
    fn a_condition_that_cannot_be_read_says_what_would_fit() {
        let refused = |given: &str| read(given).unwrap_err();
        for given in ["stat is Customer", "statusis Customer", "", "čas is x"] {
            let unknown = refused(given);
            assert_eq!(unknown["error"], "no_field", "{given}");
            assert_eq!(
                unknown["choices"][0],
                json!({ "name": "status", "about": "Status" })
            );
        }
        for given in ["status contains cust", "status", "status is"] {
            let other = refused(given);
            assert_eq!(other["condition"], given);
            assert_eq!(
                other["choices"],
                json!([
                    { "name": "status is Customer" }, { "name": "status is not Customer" },
                    { "name": "status is empty" }, { "name": "status is filled in" },
                ])
            );
        }
        // The number of days has an operator of its own.
        let dates = refused("created_at more than 50");
        assert_eq!(
            dates["choices"][3],
            json!({ "name": "created_at more than 30 days ago" })
        );
        for given in [
            "created_at after yesterday",
            "created_at after 2027-02-29",
            "created_at after 2026-13-01",
        ] {
            assert_eq!(
                refused(given)["next"],
                "Write a day such as 2026-12-27, or today, or this week.",
                "{given}"
            );
        }
        for given in [
            "created_at in the last 2 weeks",
            "created_at in the last 0 days",
        ] {
            assert_eq!(refused(given)["message"], "This is no number of days.");
        }
        assert_eq!(
            refused("due in the next week")["message"],
            "This is no number of days."
        );
        for (given, next) in [
            (
                "created_at is this decade",
                "Write today, or this or last with week, month, quarter or year.",
            ),
            (
                "due is next decade",
                "Write today, tomorrow, or this, last or next with week, month, quarter or year.",
            ),
        ] {
            let period = refused(given);
            assert_eq!(period["message"], "This is no period.");
            assert_eq!(period["next"], next);
        }
        assert_eq!(
            refused("employees more than many")["next"],
            "Write one such as 50."
        );
        let both = refused("tier is X");
        assert_eq!(both["error"], "ambiguous_name");
        assert_eq!(both["choices"][1]["name"], "own.b");
    }

    #[test]
    fn an_order_can_name_an_own_field_by_id_or_quoted_name() {
        let own = json!({"field":"own.fit","name":"Likely.to buy","id":"a12"});
        for by in ["a12", "\"Likely.to buy\"", "own.fit"] {
            let order = sort("company", std::slice::from_ref(&own), by).unwrap();
            assert_eq!(order[0]["field"], "own.fit");
        }
    }

    #[test]
    fn an_order_is_a_field_and_a_direction() {
        let read = |given| {
            let order = sort("contact", &fields(), given);
            order.map_err(|problem| Outcome::from(problem).output(None))
        };
        let by = |field, descending| json!({ "field": field, "descending": descending });
        let order = |field, descending| Ok(json!([by(field, descending)]));
        assert_eq!(read("status"), order("status", false));
        assert_eq!(read("Main company DESC"), order("main_company", true));
        assert_eq!(read("created_at asc"), order("created_at", false));
        assert_eq!(
            read("status, main_company desc"),
            Ok(json!([by("status", false), by("main_company", true)]))
        );
        assert_eq!(read("status, stat").unwrap_err()["error"], "no_field");
        assert_eq!(read("stat desc").unwrap_err()["error"], "no_field");
        let wrong = read("status upwards").unwrap_err();
        assert_eq!(wrong["next"], "Write a field, or status desc.");
    }
}
