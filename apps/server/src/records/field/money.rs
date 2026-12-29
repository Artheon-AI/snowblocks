//! What a value in money is: an amount once, an amount each month with the number of months, and
//! the currency. It is one value, so whoever changes a part of it changes all of it.
//!
//! Amounts come and go as exact texts, such as `833.333333`. What somebody types is read before it
//! comes here, see `amount.rs` of the actions. `docs/adr/0022-money-and-rates.md` says why.
use serde_json::Value;
use snowblocks_actions::amount::{CURRENCIES, Money};

use super::Read;
use super::value::once;
use crate::records::kind::Invalid;

const TOTAL: &str = "total";

/// The first of `currencies` counts if nobody says one. Any other is read as well, because a record
/// can have one that is no longer offered. `total` is worked out, and can be sent back as it was.
/// More than six decimals are refused, before the database would round them.
pub(super) fn read(value: &Value, currencies: &[String]) -> Result<Option<Read>, Invalid> {
    let mut parts = match value {
        Value::Null => return Ok(None),
        Value::Object(parts) => parts.clone(),
        _ => return Err(Invalid),
    };
    let total = parts.remove(TOTAL).filter(|total| !total.is_null());
    let mut money = Money::from_parts(&parts.into()).ok_or(Invalid)?;
    if money.currency.is_none() {
        money.currency = Some(currencies.first().ok_or(Invalid)?.clone());
    }
    let is_known = |one: &String| CURRENCIES.contains(&&**one);
    if !money.currency.as_ref().is_some_and(is_known) || money.check().is_err() {
        return Err(Invalid);
    }
    let whole = Value::from(money.total().to_string());
    if total.is_some_and(|total| total != whole) {
        return Err(Invalid);
    }
    let mut value = money.parts();
    value[TOTAL] = whole;
    Ok(once(Some(value)))
}

/// Whether a record can say this now. It keeps the currency that it had.
pub(super) fn is_offered(currencies: &[String], before: Option<&Value>, after: &Value) -> bool {
    let currency = &after["currency"];
    currencies.iter().any(|one| currency == one)
        || before.is_some_and(|before| before["currency"] == *currency)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn value(given: &Value) -> Result<Value, Invalid> {
        read(given, &["EUR".to_owned()]).map(|read| read.map(|one| one.value).unwrap_or_default())
    }

    #[test]
    fn a_value_is_exact_or_refused() {
        let year = json!({ "monthly": "833.333333", "months": 12 });
        let whole = json!({ "monthly": "833.333333", "months": 12, "currency": "EUR",
            "total": "10000" });
        assert_eq!(value(&year), Ok(whole.clone()));
        // What an answer says can be sent back.
        assert_eq!(value(&whole), Ok(whole));
        let most =
            json!({ "once": "999999999999.99", "monthly": "999999999999.99", "months": 240 });
        assert_eq!(value(&most).unwrap()["total"], "240999999999997.59");
        assert_eq!(value(&Value::Null), Ok(Value::Null));
        for wrong in [
            json!("18k"),
            json!(18000),
            json!({}),
            json!({ "currency": "EUR" }),
            json!({ "once": 18000 }),
            json!({ "once": "18,000" }),
            json!({ "once": "-1" }),
            json!({ "once": "1.0000005" }),
            json!({ "once": "1000000000000" }),
            json!({ "monthly": "1000000000000", "months": 1 }),
            json!({ "monthly": "600" }),
            json!({ "once": "600", "months": 12 }),
            json!({ "monthly": "600", "months": 0 }),
            json!({ "monthly": "600", "months": 241 }),
            json!({ "once": "600", "currency": "euro" }),
            json!({ "once": "600", "currency": "XYZ" }),
            json!({ "once": "600", "total": "700" }),
            json!({ "once": "600", "rate": "2" }),
        ] {
            assert_eq!(value(&wrong), Err(Invalid), "{wrong}");
        }
    }

    #[test]
    fn a_currency_stays_until_somebody_changes_it() {
        let here = ["EUR".to_owned()];
        let of = |currency: &str| json!({ "once": "600", "currency": currency });
        assert!(is_offered(&here, None, &of("EUR")));
        assert!(!is_offered(&here, None, &of("USD")));
        assert!(!is_offered(&here, Some(&of("EUR")), &of("USD")));
        assert!(is_offered(&here, Some(&of("USD")), &of("USD")));
    }
}
