//! What an amount of money means that somebody types, such as `1,500 + 600/month for 24 months`,
//! and how it is said again. Nothing here is a float.
//!
//! `amount/examples.json` has the rule as a table. `apps/web/src/lib/amounts.ts` reads an amount in
//! the same way and is tested with the same table, so a line that is added to it counts for both.
use std::fmt;
use std::sync::LazyLock;

use serde_json::{Map, Value, json};

/// An amount has six decimals, so that twelve months of a price for a year are that price again.
const ONE: u128 = 1_000_000;
const CENT: u128 = ONE / 100;
/// The most once, and the most each month.
const MOST: u128 = 999_999_999_999_990_000;
pub const MOST_MONTHS: u16 = 240;
/// So many months an amount has that somebody pays each month and says no more about.
const MONTHS: u16 = 12;

/// Every currency that an amount can be in.
pub static CURRENCIES: LazyLock<Vec<&str>> = LazyLock::new(|| {
    #[expect(clippy::expect_used, reason = "it is part of the program")]
    serde_json::from_str(include_str!("../../../catalog/currencies.json"))
        .expect("the list is valid")
});

/// Why an amount cannot be taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    NotAnAmount,
    TooMuch,
    Months,
}

impl Refused {
    /// The whole sentence for whoever typed it.
    #[must_use]
    pub const fn message(self) -> &'static str {
        match self {
            Self::NotAnAmount => "Not an amount.",
            Self::TooMuch => {
                "This is too much. An amount can be up to 999,999,999,999.99 once and each month."
            }
            Self::Months => "An amount each month is for 1 to 240 months.",
        }
    }
}

/// An exact amount, in millionths.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Amount(u128);

impl Amount {
    /// The exact text that `Display` writes: digits, and up to six more behind a point.
    #[must_use]
    pub fn exact(text: &str) -> Option<Self> {
        let (whole, decimals) = text.split_once('.').unwrap_or((text, "0"));
        let digits = |part: &str| !part.is_empty() && part.bytes().all(|one| one.is_ascii_digit());
        if !digits(whole) || !digits(decimals) || whole.len() > 15 || decimals.len() > 6 {
            return None;
        }
        let whole = whole.parse::<u128>().ok()? * ONE;
        Some(Self(
            whole + format!("{decimals:0<6}").parse::<u128>().ok()?,
        ))
    }

    #[must_use]
    pub const fn is_too_much(self) -> bool {
        self.0 > MOST
    }

    /// Rounded to cents, as the database rounds.
    const fn rounded(self) -> Self {
        Self((self.0 + CENT / 2) / CENT * CENT)
    }

    fn sum(self, other: Self) -> Self {
        Self(self.0.saturating_add(other.0))
    }

    /// Such as `€1,250.50`. Cents show only where there are some.
    #[must_use]
    pub fn said(self, currency: &str) -> String {
        let shown = self.rounded().to_string();
        let (whole, cents) = shown.split_once('.').unwrap_or((&shown, ""));
        let mut said = sign(currency);
        for (at, digit) in whole.chars().enumerate() {
            if at > 0 && (whole.len() - at).is_multiple_of(3) {
                said.push(',');
            }
            said.push(digit);
        }
        if !cents.is_empty() {
            said = format!("{said}.{cents}");
        }
        said
    }
}

/// The exact text. It has no decimals, two or six. Three behind a point would mean thousands to
/// whoever types them, so what is written here means the same wherever it is given back.
impl fmt::Display for Amount {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (whole, rest) = (self.0 / ONE, self.0 % ONE);
        if rest == 0 {
            write!(to, "{whole}")
        } else if rest.is_multiple_of(CENT) {
            write!(to, "{whole}.{:02}", rest / CENT)
        } else {
            write!(to, "{whole}.{rest:06}")
        }
    }
}

/// What stands before an amount in this currency.
fn sign(currency: &str) -> String {
    match currency {
        "EUR" => "€".to_owned(),
        "USD" => "$".to_owned(),
        "GBP" => "£".to_owned(),
        "CZK" => "Kč ".to_owned(),
        "" => String::new(),
        code => format!("{code} "),
    }
}

/// An amount once, one each month, or both.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Money {
    pub once: Option<Amount>,
    /// With the number of months.
    pub monthly: Option<(Amount, u16)>,
    /// None if nobody said it.
    pub currency: Option<String>,
}

impl Money {
    /// What somebody typed.
    ///
    /// # Errors
    ///
    /// It is no amount, could be read in two ways, or is beyond what can be saved.
    pub fn read(text: &str) -> Result<Self, Refused> {
        let mut read = Reading::default();
        let words = words(text).ok_or(Refused::NotAnAmount)?;
        let mut words = &read.without_currency(words)?[..];
        loop {
            words = read.part(words)?;
            words = match words {
                [] => break,
                [Word::Next, rest @ ..] => rest,
                _ => return Err(Refused::NotAnAmount),
            };
        }
        read.whole()
    }

    /// What somebody gave: a text as they type it, a number, or the parts by their name. An answer
    /// can be given back as it is, so here `total`, `worth` and
    /// `worth_in` say nothing.
    ///
    /// # Errors
    ///
    /// As `read`, also for each amount by itself.
    pub fn given(value: &Value) -> Result<Self, Refused> {
        let not = Refused::NotAnAmount;
        let one = |value: &Value| match value {
            Value::Null => Ok(None),
            // Three decimals of a number are no thousands.
            Value::Number(number) => Amount::exact(&number.to_string()).ok_or(not).map(Some),
            value => match Self::read(value.as_str().ok_or(not)?)? {
                Self {
                    once: Some(once),
                    monthly: None,
                    currency: None,
                } => Ok(Some(once)),
                _ => Err(not),
            },
        };
        let parts = match value {
            Value::String(text) => return Self::read(text),
            Value::Object(parts) => parts,
            number => &Map::from_iter([("once".to_owned(), number.clone())]),
        };
        let known = [
            "once", "monthly", "months", "currency", "total", "worth", "worth_in",
        ];
        if !parts.keys().all(|key| known.contains(&&**key)) {
            return Err(not);
        }
        let part = |key: &str| parts.get(key).unwrap_or(&Value::Null);
        let months = match part("months") {
            Value::Null => None,
            Value::String(text) => Some(text.trim().parse().map_err(|_| not)?),
            months => Some(months.as_u64().ok_or(not)?),
        };
        let months = months.map(|months| u16::try_from(months).unwrap_or(u16::MAX));
        let monthly = one(part("monthly"))?;
        let currency = match part("currency") {
            Value::Null => None,
            typed => Some(currency(&typed.as_str().ok_or(not)?.trim().to_lowercase()).ok_or(not)?),
        };
        let this = Self {
            once: one(part("once"))?,
            monthly: monthly.map(|amount| (amount, months.unwrap_or(MONTHS))),
            currency: currency.map(str::to_owned),
        };
        if this.once.is_none() && monthly.is_none() || monthly.is_none() && months.is_some() {
            return Err(not);
        }
        this.check().map(|()| this)
    }

    /// The parts by their name, as the API has them: each amount as its exact text.
    #[must_use]
    pub fn from_parts(value: &Value) -> Option<Self> {
        let given = value.as_object()?;
        let known = ["once", "monthly", "months", "currency"];
        let amount = |key: &str| match &value[key] {
            Value::Null => Some(None),
            Value::String(text) => Amount::exact(text).map(Some),
            _ => None,
        };
        let months = match &value["months"] {
            Value::Null => None,
            months => Some(u16::try_from(months.as_u64()?).ok()?),
        };
        let currency = match &value["currency"] {
            Value::Null => None,
            currency => Some(currency.as_str()?.to_owned()),
        };
        let monthly = match (amount("monthly")?, months) {
            (Some(amount), Some(months)) => Some((amount, months)),
            (None, None) => None,
            _ => return None,
        };
        let known = given.keys().all(|key| known.contains(&&**key));
        let this = Self {
            once: amount("once")?,
            monthly,
            currency,
        };
        Some(this).filter(|one| known && (one.once.is_some() || one.monthly.is_some()))
    }

    /// The other way round. What it does not say is not there.
    #[must_use]
    pub fn parts(&self) -> Value {
        let mut parts = Map::new();
        if let Some(once) = self.once {
            parts.insert("once".to_owned(), once.to_string().into());
        }
        if let Some((monthly, months)) = self.monthly {
            parts.insert("monthly".to_owned(), monthly.to_string().into());
            parts.insert("months".to_owned(), months.into());
        }
        if let Some(currency) = &self.currency {
            parts.insert("currency".to_owned(), json!(currency));
        }
        parts.into()
    }

    /// Whether it can be saved, as far as its amounts and months go.
    ///
    /// # Errors
    ///
    /// An amount is too large, or there are too many months or none.
    pub fn check(&self) -> Result<(), Refused> {
        let monthly = self.monthly.map(|(amount, _)| amount);
        if self
            .once
            .into_iter()
            .chain(monthly)
            .any(Amount::is_too_much)
        {
            return Err(Refused::TooMuch);
        }
        match self.monthly {
            Some((_, months)) if !(1..=MOST_MONTHS).contains(&months) => Err(Refused::Months),
            _ => Ok(()),
        }
    }

    /// All of it together, rounded to cents only here, as the database does it.
    #[must_use]
    pub fn total(&self) -> Amount {
        let monthly = self
            .monthly
            .map_or(0, |(amount, months)| amount.0.saturating_mul(months.into()));
        self.once.unwrap_or_default().sum(Amount(monthly)).rounded()
    }

    /// What an answer says. None if that is no value in money.
    #[must_use]
    pub fn of(answer: &Value) -> Option<Self> {
        let mut parts = answer.as_object()?.clone();
        for worked_out in ["total", "worth", "worth_in"] {
            parts.remove(worked_out);
        }
        Self::from_parts(&parts.into())
    }

    /// Such as `€600 a month for 12 months, €1,500 one-off`.
    #[must_use]
    pub fn said(&self) -> String {
        let currency = self.currency.as_deref().unwrap_or_default();
        let monthly = self.monthly.map(|(amount, months)| {
            let unit = if months == 1 { "month" } else { "months" };
            format!("{} a month for {months} {unit}", amount.said(currency))
        });
        let once = self
            .once
            .map(|amount| format!("{} one-off", amount.said(currency)));
        let parts: Vec<_> = monthly.into_iter().chain(once).collect();
        parts.join(", ")
    }
}

/// A piece of what somebody typed.
#[derive(Debug, PartialEq)]
enum Word {
    Number(String),
    Text(String),
    /// What stands between two amounts.
    Next,
    Slash,
    /// Before the number of months.
    Times,
}

const SPACES: [char; 4] = [' ', '\u{a0}', '\u{2009}', '\u{202f}'];

/// None if there is something in it that belongs to no amount.
fn words(text: &str) -> Option<Vec<Word>> {
    let text: Vec<char> = text.trim().to_lowercase().chars().collect();
    let digit = |at: usize| text.get(at).is_some_and(char::is_ascii_digit);
    let mut words = Vec::new();
    let mut at = 0;
    while let Some(&letter) = text.get(at) {
        let start = at;
        at += 1;
        words.push(match letter {
            letter if letter.is_ascii_digit() => {
                // A sign or a space belongs to a number that goes on behind it.
                let between = |one: &char| ",.".contains(*one) || SPACES.contains(one);
                while digit(at) || text.get(at).is_some_and(between) && digit(at + 1) {
                    at += 1;
                }
                Word::Number(text[start..at].iter().collect())
            }
            letter if letter.is_alphabetic() => {
                while text
                    .get(at)
                    .is_some_and(|one| one.is_alphabetic() || *one == '-')
                {
                    at += 1;
                }
                let word: String = text[start..at].iter().collect();
                match &*word {
                    "and" | "plus" => Word::Next,
                    "for" | "x" => Word::Times,
                    _ => Word::Text(word),
                }
            }
            '€' | '$' | '£' => Word::Text(letter.to_string()),
            '+' => Word::Next,
            '/' => Word::Slash,
            '×' | '*' => Word::Times,
            // Behind a number it could belong to that.
            ',' if matches!(words.last(), Some(Word::Text(_))) => Word::Next,
            letter if letter.is_whitespace() => continue,
            _ => return None,
        });
    }
    Some(words)
}

/// The currency that this word stands for.
fn currency(word: &str) -> Option<&'static str> {
    let code = match word {
        "€" | "euro" | "euros" => "EUR",
        "$" => "USD",
        "£" => "GBP",
        "kč" => "CZK",
        word => &word.to_uppercase(),
    };
    CURRENCIES.iter().find(|one| **one == code).copied()
}

/// What a number says, by the one rule for a point and a comma. None if it could mean two things.
fn number(typed: &str, thousands: bool) -> Option<Amount> {
    let typed = typed.replace(SPACES, " ");
    let signs: Vec<char> = typed.chars().filter(|one| !one.is_ascii_digit()).collect();
    let (last, others) = signs
        .split_last()
        .map_or((' ', &[][..]), |(last, all)| (*last, all));
    let (whole, behind) = typed.rsplit_once(last).unwrap_or((&typed, ""));
    // The only sign means thousands before three digits, and so does one that is there again.
    let is_decimal = match others {
        [] => behind.len() != 3,
        all => !all.contains(&last),
    };
    let (whole, decimals, grouped) = if last != ' ' && is_decimal {
        (whole, behind, others)
    } else {
        (&*typed, "", &signs[..])
    };
    let fits = match (decimals.len(), grouped) {
        // An exact amount has six of them. With three it could be thousands again.
        (0..=2 | 6, _) => true,
        (_, [',' | '.', ..]) => decimals.len() < 6,
        _ => false,
    };
    let mut groups = whole.split([',', '.', ' ']);
    let first = groups.next()?;
    if !fits
        || grouped.windows(2).any(|two| two[0] != two[1])
        || !grouped.is_empty() && (first.len() > 3 || first.starts_with('0'))
        || groups.any(|group| group.len() != 3)
        // "1.250k" can be 1,250 and 1,250,000.
        || thousands && !grouped.is_empty() && decimals.is_empty()
    {
        return None;
    }
    let whole = whole.replace([',', '.', ' '], "");
    let whole = whole.trim_start_matches('0');
    if whole.len() > 15 {
        return Some(Amount(u128::MAX));
    }
    let amount = Amount::exact(&format!("{whole:0>1}.{decimals:0<1}"))?;
    Some(Amount(amount.0 * if thousands { 1000 } else { 1 }))
}

/// What was read so far.
#[derive(Default)]
struct Reading {
    currency: Option<&'static str>,
    once: Option<Amount>,
    monthly: Option<Amount>,
    yearly: Option<Amount>,
    months: Option<u16>,
}

impl Reading {
    /// A currency can stand anywhere, and only one.
    fn without_currency(&mut self, words: Vec<Word>) -> Result<Vec<Word>, Refused> {
        let mut rest = Vec::new();
        for word in words {
            let said = match &word {
                Word::Text(text) => currency(text),
                _ => None,
            };
            match said {
                None => rest.push(word),
                Some(said) if self.currency.is_none_or(|known| known == said) => {
                    self.currency = Some(said);
                }
                Some(_) => return Err(Refused::NotAnAmount),
            }
        }
        Ok(rest)
    }

    /// Take one amount with what it says about itself, and give what comes behind it.
    fn part<'a>(&mut self, words: &'a [Word]) -> Result<&'a [Word], Refused> {
        let [Word::Number(typed), rest @ ..] = words else {
            return Err(Refused::NotAnAmount);
        };
        let (thousands, rest) = match rest {
            [Word::Text(k), rest @ ..] if k == "k" => (true, rest),
            rest => (false, rest),
        };
        let amount = number(typed, thousands).ok_or(Refused::NotAnAmount)?;
        let (each, rest) = match rest {
            [Word::Slash, rest @ ..] => (true, rest),
            [Word::Text(each), rest @ ..] if ["per", "a", "each"].contains(&&**each) => {
                (true, rest)
            }
            rest => (false, rest),
        };
        let (to, rest) = match rest {
            [Word::Text(unit), rest @ ..] => match &**unit {
                // By itself it can be a million.
                "m" if !each => return Err(Refused::NotAnAmount),
                "m" | "mo" | "month" | "monthly" => (&mut self.monthly, rest),
                "y" | "year" | "yearly" => (&mut self.yearly, rest),
                "one-off" | "once" | "setup" | "set-up" if !each => (&mut self.once, rest),
                _ => return Err(Refused::NotAnAmount),
            },
            _ if each => return Err(Refused::NotAnAmount),
            rest => (&mut self.once, rest),
        };
        *to = Some(to.unwrap_or_default().sum(amount));
        self.span(rest)
    }

    /// For how long, which one of the amounts says for all.
    fn span<'a>(&mut self, words: &'a [Word]) -> Result<&'a [Word], Refused> {
        let [Word::Times, rest @ ..] = words else {
            return Ok(words);
        };
        let [Word::Number(count), rest @ ..] = rest else {
            return Err(Refused::NotAnAmount);
        };
        let (each, rest) = match rest {
            [Word::Text(unit), rest @ ..] => match &**unit {
                "m" | "month" | "months" => (1, rest),
                "y" | "year" | "years" => (12, rest),
                _ => return Err(Refused::NotAnAmount),
            },
            rest => (1, rest),
        };
        let count = count.parse::<u16>().map_err(|_| Refused::NotAnAmount)?;
        let months = count.saturating_mul(each);
        if self.months.replace(months).is_some_and(|one| one != months) {
            return Err(Refused::NotAnAmount);
        }
        Ok(rest)
    }

    fn whole(self) -> Result<Money, Refused> {
        let yearly = self
            .yearly
            .map(|yearly| Amount(yearly.0.saturating_add(6) / 12));
        let monthly = match (self.monthly, yearly) {
            (Some(one), Some(other)) => Some(one.sum(other)),
            (one, other) => one.or(other),
        };
        // An amount for some months can be all of it, or what is paid in each.
        if monthly.is_none() && self.months.is_some() {
            return Err(Refused::NotAnAmount);
        }
        let money = Money {
            once: self.once,
            monthly: monthly.map(|monthly| (monthly, self.months.unwrap_or(MONTHS))),
            currency: self.currency.map(str::to_owned),
        };
        money.check().map(|()| money)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn examples(part: &str) -> Vec<Value> {
        let all: Value = serde_json::from_str(include_str!("amount/examples.json")).unwrap();
        all[part].as_array().unwrap().clone()
    }

    #[test]
    fn an_amount_means_what_the_examples_say() {
        for one in examples("read") {
            let typed = one["typed"].as_str().unwrap();
            let read = match Money::read(typed) {
                Ok(money) => json!({ "typed": typed, "means": money.parts() }),
                Err(refused) => {
                    let why = match refused {
                        Refused::NotAnAmount => "not_an_amount",
                        Refused::TooMuch => "too_much",
                        Refused::Months => "months",
                    };
                    json!({ "typed": typed, "refused": why })
                }
            };
            assert_eq!(read, one);
        }
    }

    #[test]
    fn a_value_is_said_as_the_examples_say_and_read_again() {
        for one in examples("said") {
            let value = Money::from_parts(&one["value"]).unwrap();
            assert_eq!(value.parts(), one["value"]);
            assert_eq!(value.total().to_string(), one["total"], "{one}");
            assert_eq!(value.said(), one["long"]);
            let mut answer = one["value"].clone();
            answer["total"] = one["total"].clone();
            answer["worth"] = Value::Null;
            assert_eq!(Money::given(&answer), Ok(value.clone()));
            // Whoever gives the exact text back means the same amount.
            for exact in [value.once, value.monthly.map(|(amount, _)| amount)] {
                let Some(exact) = exact else { continue };
                assert_eq!(Money::read(&exact.to_string()).unwrap().once, Some(exact));
            }
        }
    }

    #[test]
    fn a_program_can_give_the_parts() {
        let read = |value: Value| Money::given(&value).map(|money| money.parts());
        assert_eq!(read(json!(18000)), Ok(json!({ "once": "18000" })));
        assert_eq!(read(json!(0.125)), Ok(json!({ "once": "0.125000" })));
        assert_eq!(
            read(json!({ "monthly": "1.5k", "once": 99.5, "currency": "eur" })),
            Ok(json!({ "once": "99.50", "monthly": "1500", "months": 12, "currency": "EUR" }))
        );
        for wrong in [
            json!({}),
            json!({ "once": "600 a month" }),
            json!({ "once": "600", "months": 12 }),
            json!({ "amount": "600" }),
            json!({ "once": "600", "currency": "XYZ" }),
            json!(-5),
            json!(true),
        ] {
            assert_eq!(read(wrong.clone()), Err(Refused::NotAnAmount), "{wrong}");
        }
        let long = json!({ "monthly": 600, "months": 241 });
        assert_eq!(read(long), Err(Refused::Months));
    }
}
