//! What one of a currency is worth in another, as an exact text such as `1.153`. Nothing here is a
//! float.

/// So many digits it has at most before the point, and so many behind it.
const MOST: usize = 12;
/// Nobody types more decimals than this, so whoever has more was worked out.
const TYPED: usize = 8;
/// So many digits of one that was worked out say enough to a person.
const SHOWN: usize = 6;

/// The rate that an exact text says, in the one form that is saved: with a point, and without zeros
/// that say nothing. None for zero, for anything below it and for what is no number.
#[must_use]
pub fn exact(text: &str) -> Option<String> {
    let (whole, decimals) = text.split_once('.').unwrap_or((text, "0"));
    let digits = |part: &str| {
        (1..=MOST).contains(&part.len()) && part.bytes().all(|one| one.is_ascii_digit())
    };
    if !digits(whole) || !digits(decimals) {
        return None;
    }
    let (whole, decimals) = (
        whole.trim_start_matches('0'),
        decimals.trim_end_matches('0'),
    );
    match (whole, decimals) {
        ("", "") => None,
        ("", decimals) => Some(format!("0.{decimals}")),
        (whole, "") => Some(whole.to_owned()),
        (whole, decimals) => Some(format!("{whole}.{decimals}")),
    }
}

/// The rate that somebody typed. No rate has thousands, so here a comma is always a decimal one, and
/// not only as in an amount.
#[must_use]
pub fn typed(text: &str) -> Option<String> {
    exact(&text.trim().replacen(',', ".", 1))
}

/// A rate as a person reads it. One that somebody typed is as they typed it, and a longer one, such
/// as one through the euro, has its first six digits.
#[must_use]
pub fn said(exact: &str) -> String {
    let (whole, decimals) = exact.split_once('.').unwrap_or((exact, ""));
    if decimals.len() <= TYPED {
        return exact.to_owned();
    }
    let whole = whole.trim_start_matches('0');
    // Zeros before the first digit are no digits of a small one.
    let zeros = decimals.len() - decimals.trim_start_matches('0').len();
    let kept = if whole.is_empty() {
        (zeros + SHOWN).min(decimals.len())
    } else {
        SHOWN.saturating_sub(whole.len())
    };
    // It has up to 20 decimals, of which more than six do not matter here. So they fit.
    let digits = format!("{whole}{}", &decimals[..kept]);
    let Ok(number) = format!("0{digits}").parse::<u128>() else {
        return exact.to_owned();
    };
    let up = decimals
        .as_bytes()
        .get(kept)
        .is_some_and(|next| *next >= b'5');
    let digits = format!("{:0>1$}", number + u128::from(up), kept + 1);
    let (whole, decimals) = digits.split_at(digits.len() - kept);
    let decimals = decimals.trim_end_matches('0');
    if decimals.is_empty() {
        whole.to_owned()
    } else {
        format!("{whole}.{decimals}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rate_is_exact_or_refused() {
        for (given, rate) in [
            ("1.2", "1.2"),
            ("1.20", "1.2"),
            ("0,92", "0.92"),
            // Three digits behind a sign are no thousands here.
            ("1,153", "1.153"),
            (" 25.4 ", "25.4"),
            ("007", "7"),
            ("0.000000000001", "0.000000000001"),
            ("100", "100"),
        ] {
            assert_eq!(typed(given).as_deref(), Some(rate), "{given}");
        }
        for wrong in [
            "",
            "0",
            "0.00",
            "-1",
            "+1",
            ".5",
            "1.",
            "1,2,3",
            "1.234,5",
            "1e3",
            "NaN",
            "Infinity",
            "daily",
            "1.2 EUR",
            "1.0000000000001",
            "1000000000000000",
        ] {
            assert_eq!(typed(wrong), None, "{wrong}");
        }
        // Only who types it may write a comma.
        assert_eq!(exact("1,2"), None);
    }

    #[test]
    fn a_long_rate_is_said_in_six_digits() {
        for (exact, shown) in [
            ("1.2", "1.2"),
            ("1.23456789", "1.23456789"),
            ("1.149724071123", "1.14972"),
            ("144.223142045373", "144.223"),
            ("0.00005674321098765432", "0.0000567432"),
            ("0.99999961234567890123", "1"),
            ("24.98765432109876543210", "24.9877"),
            ("1234567.12345678901234567890", "1234567"),
        ] {
            assert_eq!(said(exact), shown, "{exact}");
        }
    }
}
