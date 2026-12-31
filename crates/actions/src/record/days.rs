//! Days in a command or tool. Only the instance can say which day today is.
use super::condition::is_day;

use crate::outcome::Problem;
use jiff::{ToSpan, civil::Date};

pub(super) fn weekday(text: &str) -> Option<(i8, &str)> {
    let (which, name) = if let Some(name) = text.strip_suffix(" next week") {
        ("next", name)
    } else {
        text.split_once(' ').unwrap_or(("", text))
    };
    if !matches!(which, "" | "this" | "next") || name.len() < 3 {
        return None;
    }
    let names = [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
    ];
    let at = names.iter().position(|day| {
        if which == "this" {
            *day == name
        } else {
            day.starts_with(name)
        }
    })?;
    Some((i8::try_from(at).ok()?, which))
}

fn day(text: &str, today: &str) -> Option<String> {
    if is_day(text) {
        return Some(text.to_owned());
    }
    let today = today.parse::<Date>().ok()?;
    let text = text.trim().to_ascii_lowercase();
    let ahead = match text.as_str() {
        "today" => 0,
        "tomorrow" | "tmr" => 1,
        _ => {
            let (at, which) = weekday(&text)?;
            let by = at - today.weekday().to_monday_zero_offset();
            match which {
                "this" if by < 0 => return None,
                "this" => by,
                "next" => by + 7,
                _ if by <= 0 => by + 7,
                _ => by,
            }
        }
    };
    Some(today.checked_add(ahead.days()).ok()?.to_string())
}

pub(super) fn read(text: &str, today: &str) -> Result<String, Problem> {
    day(text, today).ok_or_else(|| {
        Problem::new(
            "invalid_day",
            "This is no day.",
            "Write a date such as 2027-01-03, today, tomorrow or a weekday such as Friday.",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn weekdays_in_the_app_terminal_and_tools_agree() {
        let cases: Vec<Value> = serde_json::from_str(include_str!("days.json")).unwrap();
        for case in cases {
            let today = case["today"].as_str().unwrap();
            if let Some(at) = case["at"].as_str() {
                let at = at.parse::<jiff::Timestamp>().unwrap();
                assert_eq!(
                    at.in_tz(case["zone"].as_str().unwrap())
                        .unwrap()
                        .date()
                        .to_string(),
                    today
                );
            }
            for (text, expected) in case["examples"].as_object().unwrap() {
                assert_eq!(
                    day(text, today).as_deref(),
                    expected.as_str(),
                    "{text} on {today}"
                );
            }
        }
    }
}
