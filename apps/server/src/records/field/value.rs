//! What a value of a request says: a text, a number, a day or an ID, and by which key two spellings
//! of one address, number or profile are the same. Nothing here knows a field.
use serde_json::{Value, json};
use url::Host;
use uuid::Uuid;

use super::{LONGEST_NAME, Read};
use crate::accounts::valid_email;
use crate::platform::id;
use crate::records::domains;
use crate::records::kind::Invalid;

/// Up to here every whole number is exact in the page as well.
const MOST_OF_A_NUMBER: f64 = 9_007_199_254_740_991.0;

/// A text without the space around it, on one line. None if it is empty.
pub(in crate::records) fn text(value: &Value, longest: usize) -> Result<Option<&str>, Invalid> {
    let line = |text: &&str| !text.chars().any(char::is_control);
    let text = lines(value, longest)?;
    text.map(|text| Some(text).filter(line).ok_or(Invalid))
        .transpose()
}

/// The same on several lines.
pub(super) fn lines(value: &Value, longest: usize) -> Result<Option<&str>, Invalid> {
    let text = match value {
        Value::Null => return Ok(None),
        value => value.as_str().ok_or(Invalid)?.trim(),
    };
    let strange = |letter: char| letter.is_control() && !['\n', '\t'].contains(&letter);
    if text.chars().any(strange) || text.chars().count() > longest {
        return Err(Invalid);
    }
    Ok(Some(text).filter(|text| !text.is_empty()))
}

pub(super) fn id_or_nothing(value: &Value) -> Result<Option<Uuid>, Invalid> {
    let typed = text(value, LONGEST_NAME)?;
    typed.map(|typed| id(typed).ok_or(Invalid)).transpose()
}

/// A number in the one spelling that the database gives back, so 2.0 is 2.
pub(in crate::records) fn number(value: &Value) -> Result<Option<Value>, Invalid> {
    if value.is_null() {
        return Ok(None);
    }
    let number = value.as_f64().ok_or(Invalid)?;
    if number.abs() > MOST_OF_A_NUMBER {
        return Err(Invalid);
    }
    #[expect(
        clippy::cast_possible_truncation,
        reason = "it is whole and smaller than that"
    )]
    let whole = (number.fract() == 0.0).then_some(number as i64);
    Ok(Some(whole.map_or_else(|| json!(number), Into::into)))
}

pub(in crate::records) fn is_day(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 10 || !text.is_ascii() || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    let digits = |part: &str| part.bytes().all(|byte| byte.is_ascii_digit());
    let part = |from: usize, to: usize| {
        let part = &text[from..to];
        digits(part).then(|| part.parse::<u32>().ok())?
    };
    let (Some(year), Some(month), Some(day)) = (part(0, 4), part(5, 7), part(8, 10)) else {
        return false;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    year > 0 && (1..=days).contains(&day)
}

/// The value of a field that a record has once.
pub(super) fn once(value: Option<impl Into<Value>>) -> Option<Read> {
    value.map(|value| Read {
        key: String::new(),
        value: value.into(),
    })
}

/// How an email address is compared: without capital letters, and with its domain in the one
/// spelling that the network uses. Dots and what follows a `+` do count.
pub(super) fn email_key(written: &str) -> Option<String> {
    let (person, domain) = written.rsplit_once('@')?;
    let Host::Domain(domain) = Host::parse(domain).ok()? else {
        return None;
    };
    let key = format!("{person}@{domain}").to_ascii_lowercase();
    valid_email(&key).then_some(key)
}

/// How a phone number is compared: by its digits, and `00` is the same as `+`.
pub(super) fn phone_key(written: &str) -> Option<String> {
    let between = |letter: char| letter.is_whitespace() || "+-()./".contains(letter);
    if !written
        .chars()
        .all(|letter| letter.is_ascii_digit() || between(letter))
    {
        return None;
    }
    let digits: String = written.chars().filter(char::is_ascii_digit).collect();
    let key = digits.strip_prefix("00").unwrap_or(&digits);
    (3..=20).contains(&key.len()).then(|| key.to_owned())
}

/// How the address of a profile is compared: as `in/nora-lind`, whatever country or language it
/// was opened from.
pub(super) fn profile_key(written: &str, paths: &[&str]) -> Option<String> {
    let page = written.split_once("://").map_or(written, |(_, page)| page);
    let (host, path) = page.split_once('/')?;
    let (key, _) = domains::read(written).filter(|_| !host.is_empty())?;
    if key != "linkedin.com" && !key.ends_with(".linkedin.com") {
        return None;
    }
    let path = path.split(['?', '#']).next()?;
    let mut parts = path.split('/').filter(|part| !part.is_empty());
    let (of, who) = (parts.next()?.to_lowercase(), parts.next()?.to_lowercase());
    paths.contains(&&*of).then(|| format!("{of}/{who}"))
}

/// The record that a link leads to, and what somebody is there.
pub(super) fn link(value: &Value) -> Result<Option<Read>, Invalid> {
    let (to, title) = match value {
        Value::Null => return Ok(None),
        Value::String(_) => (value, None),
        Value::Object(parts) => {
            let known = |part: &String| part == "id" || part == "job_title";
            if !parts.keys().all(known) {
                return Err(Invalid);
            }
            let title = parts.get("job_title").unwrap_or(&Value::Null);
            (parts.get("id").ok_or(Invalid)?, text(title, LONGEST_NAME)?)
        }
        _ => return Err(Invalid),
    };
    let to = to.as_str().and_then(id).ok_or(Invalid)?;
    let mut value = json!({ "id": to });
    if let Some(title) = title {
        value["job_title"] = title.into();
    }
    Ok(Some(Read {
        key: to.to_string(),
        value,
    }))
}

/// The ID in a value that is one, or in a link.
pub(in crate::records) fn id_in(value: &Value) -> Option<Uuid> {
    value.as_str().or_else(|| value["id"].as_str()).and_then(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_and_a_profile_are_the_same_however_they_are_written() {
        for (written, key) in [
            ("+420 777 123 456", "420777123456"),
            ("00420 777-123-456", "420777123456"),
            ("(777) 123.456", "777123456"),
            ("112", "112"),
        ] {
            assert_eq!(phone_key(written).as_deref(), Some(key), "{written}");
        }
        for wrong in ["", "12", "777 123 456 ext. 2", "123456789012345678901"] {
            assert_eq!(phone_key(wrong), None, "{wrong}");
        }
        for written in [
            "https://www.linkedin.com/in/Nora-Lind/",
            "linkedin.com/in/nora-lind",
            "http://cz.linkedin.com/in/nora-lind/en?trk=page",
        ] {
            let key = profile_key(written, &["in"]);
            assert_eq!(key.as_deref(), Some("in/nora-lind"), "{written}");
        }
        for wrong in [
            "nora-lind",
            "linkedin.com/in/",
            "linkedin.com/school/lind",
            "notlinkedin.com/in/nora-lind",
            "linkedin.com.example/in/nora-lind",
        ] {
            assert_eq!(profile_key(wrong, &["in"]), None, "{wrong}");
        }
    }
}
