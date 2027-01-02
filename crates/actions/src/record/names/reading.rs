//! Texts in a command or tool, by the same rule as a cell on the page.
use serde_json::Value;

use crate::outcome::Problem;

pub(in crate::record) fn number(field: &Value, typed: &str) -> Result<Value, Problem> {
    let typed = typed.trim();
    if field["own_type"] == "rating" {
        let lower = typed.to_ascii_lowercase();
        let digit = [" of 5", " stars", " star"]
            .iter()
            .find_map(|end| lower.strip_suffix(end))
            .unwrap_or(typed);
        return match digit.as_bytes() {
            b"0" => Ok(Value::Null),
            [star @ b'1'..=b'5'] => Ok((star - b'0').into()),
            _ => Err(Problem::new(
                "usage",
                "This is no rating.",
                "Write 1 to 5 stars.",
            )),
        };
    }
    read(typed).ok_or_else(|| Problem::new("usage", "This is no number.", "Write one such as 50."))
}

fn read(typed: &str) -> Option<Value> {
    let thousands = typed.strip_suffix(['k', 'K']);
    let digits = thousands.map_or(typed, |s| s.strip_suffix(char::is_whitespace).unwrap_or(s));
    let positive = digits.strip_prefix('-').unwrap_or(digits);
    let (whole, fraction) = positive.split_once('.').unwrap_or((positive, ""));
    let decimal = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
    if !decimal(fraction) {
        return None;
    }
    let mut digits = digits.to_owned();
    if !decimal(whole) {
        let separator = whole.chars().find(|c| !c.is_ascii_digit())?;
        if !matches!(separator, ',' | ' ' | '\u{a0}' | '\u{2009}' | '\u{202f}')
            || positive.ends_with('.')
        {
            return None;
        }
        let (first, rest) = whole.split_once(separator)?;
        if !(1..=3).contains(&first.len())
            || !rest.split(separator).all(|s| s.len() == 3 && decimal(s))
        {
            return None;
        }
        digits.retain(|c| c != separator);
    }
    // Move the decimal point before rounding, so that 1.005k is exactly 1005.
    if thousands.is_some() {
        digits.push_str("e3");
    }
    let value = digits.parse::<f64>().ok()?;
    if value.abs() > 9_007_199_254_740_991.0 {
        return None;
    }
    if value.fract() == 0.0 {
        return format!("{value:.0}").parse::<i64>().ok().map(Value::from);
    }
    Some(value.into())
}
