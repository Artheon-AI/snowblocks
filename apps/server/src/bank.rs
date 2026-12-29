//! Asks the European Central Bank what a euro is worth in other currencies. Like the look for a newer
//! version, see `versions.rs`, the request says nothing about this instance or whoever is in it. What
//! becomes of the answer is not known here, see `native_blocks/crm/rates.rs`.
use std::collections::BTreeMap;
use std::time::Duration;

use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};
use snowblocks_actions::amount::CURRENCIES;
use snowblocks_actions::rate::exact;
use thiserror::Error;
use tokio::time::timeout;

use crate::config::ServerConfig;
use crate::records::is_day;

/// Where the bank publishes the rates of its last working day.
pub(crate) const ADDRESS: &str = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
/// How long it has to answer.
const PATIENCE: Duration = Duration::from_secs(10);
/// The real answer has about 2 KB.
const LONGEST: usize = 64 * 1024;

/// Where this server asks. None if whoever runs it turned that off.
#[derive(Clone)]
pub(crate) struct Bank(Option<String>);

/// So many of each currency the bank gives for one euro.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Published {
    /// Such as `2026-12-24`.
    pub(crate) day: String,
    /// Exact texts by the code of the currency.
    pub(crate) rates: BTreeMap<String, String>,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub(crate) enum Refusal {
    #[error("nothing answered")]
    NoAnswer,
    #[error("{0}")]
    NotUnderstood(&'static str),
}

impl Bank {
    pub(crate) fn new(config: &ServerConfig) -> Self {
        Self(config.bank.clone())
    }

    pub(crate) const fn is_asked(&self) -> bool {
        self.0.is_some()
    }

    /// The rates of the last day that it published.
    pub(crate) async fn published(&self) -> Result<Published, Refusal> {
        let address = self.0.as_ref().ok_or(Refusal::NoAnswer)?;
        match timeout(PATIENCE, get(address)).await {
            Ok(text) => read(&text?),
            Err(_) => Err(Refusal::NoAnswer),
        }
    }
}

async fn get(address: &str) -> Result<String, Refusal> {
    let http = reqwest::Client::builder().user_agent("snowblocks").build();
    let http = http.map_err(|_| Refusal::NoAnswer)?;
    let answer = http.get(address).send().await;
    let mut answer = answer
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| Refusal::NoAnswer)?;
    let mut text = Vec::new();
    while let Some(piece) = answer.chunk().await.map_err(|_| Refusal::NoAnswer)? {
        text.extend_from_slice(&piece);
        if text.len() > LONGEST {
            return Err(Refusal::NotUnderstood("the answer is too long"));
        }
    }
    String::from_utf8(text).map_err(|_| Refusal::NotUnderstood("the answer is no text"))
}

/// Take all of it or nothing: whoever writes one thing that makes no sense may be wrong about the
/// others. Only a currency that nobody can choose here is left out.
fn read(text: &str) -> Result<Published, Refusal> {
    let wrong = Refusal::NotUnderstood;
    let mut reader = Reader::from_str(text);
    let (mut day, mut rates, mut open) = (None, BTreeMap::new(), 0_u32);
    loop {
        let (cube, opens) = match reader.read_event() {
            Err(_) => return Err(wrong("the answer is no XML")),
            Ok(Event::Eof) => break,
            Ok(Event::Start(cube)) => (cube, true),
            Ok(Event::Empty(cube)) => (cube, false),
            Ok(Event::End(_)) => {
                open = open.saturating_sub(1);
                continue;
            }
            Ok(_) => continue,
        };
        open += u32::from(opens);
        if let Some(given) = said(&cube, "time")? {
            if !is_day(&given) {
                return Err(wrong("it has a day that is none"));
            }
            if day.replace(given).is_some() {
                return Err(wrong("it has more than one day"));
            }
        }
        match (said(&cube, "currency")?, said(&cube, "rate")?) {
            (None, None) => {}
            (Some(currency), Some(rate)) => {
                let rate = exact(&rate).ok_or(wrong("it has a rate that is none"))?;
                let known = CURRENCIES.contains(&&*currency) && currency != "EUR";
                if known && rates.insert(currency, rate).is_some() {
                    return Err(wrong("it has a currency twice"));
                }
            }
            _ => return Err(wrong("it has a currency without a rate")),
        }
    }
    if open > 0 {
        return Err(wrong("the answer ends too early"));
    }
    match day {
        Some(day) if !rates.is_empty() => Ok(Published { day, rates }),
        _ => Err(wrong("it has no rates")),
    }
}

/// What an element says under this name.
fn said(of: &BytesStart<'_>, name: &str) -> Result<Option<String>, Refusal> {
    let wrong = |_| Refusal::NotUnderstood("the answer is no XML");
    let found = of.try_get_attribute(name).map_err(wrong)?;
    // No day, currency or rate needs a reference, and with one it is none of them.
    Ok(found.map(|found| found.value.into_owned()))
}

#[cfg(test)]
mod tests {
    use snowblocks_local::ConfigError;

    use super::*;

    #[test]
    fn whoever_runs_the_server_decides_whether_it_asks() {
        let asks = |said: &str| {
            let said = said.to_owned();
            let config =
                ServerConfig::from_vars(|key| (key == "SNOWBLOCKS_RATES").then(|| said.clone()));
            config.map(|config| Bank::new(&config).0)
        };
        let copy = "http://10.0.0.4/rates.xml";
        assert_eq!(asks(copy).unwrap().as_deref(), Some(copy));
        assert_eq!(asks("off").unwrap(), None);
        for wrong in ["", "no", "ftp://10.0.0.4/rates.xml", "10.0.0.4"] {
            assert!(
                matches!(asks(wrong), Err(ConfigError::InvalidRates)),
                "{wrong}"
            );
        }
    }

    /// As the bank writes it.
    fn answer(inside: &str) -> String {
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
	<gesmes:subject>Reference rates</gesmes:subject>
	<gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender>
	<Cube>{inside}</Cube>
</gesmes:Envelope>"#
        )
    }

    #[test]
    fn the_rates_of_a_day_are_read() {
        let published = read(&answer(
            "<Cube time='2026-12-24'><Cube currency='USD' rate='1.1780'/>\
             <Cube currency='GBP' rate='0.87150'/><Cube currency='XQQ' rate='3'/></Cube>",
        ));
        let rates = [("USD", "1.178"), ("GBP", "0.8715")];
        let rates = rates.map(|(currency, rate)| (currency.to_owned(), rate.to_owned()));
        assert_eq!(
            published,
            Ok(Published {
                day: "2026-12-24".to_owned(),
                rates: rates.into(),
            })
        );
    }

    #[test]
    fn an_answer_that_makes_no_sense_is_refused_whole() {
        let day = |inside: &str| answer(&format!("<Cube time='2026-12-24'>{inside}</Cube>"));
        let usd = "<Cube currency='USD' rate='1.178'/>";
        assert!(read(&day(usd)).is_ok());
        let cut = day(usd);
        for wrong in [
            String::new(),
            "Sign in to the network of this hotel".to_owned(),
            "<html><body>Sign in<br></body></html>".to_owned(),
            r#"{ "USD": 1.178 }"#.to_owned(),
            cut[..cut.len() - 30].to_owned(),
            answer(""),
            answer(usd),
            day(""),
            day("<Cube currency='XQQ' rate='3'/>"),
            day(&format!("{usd}<Cube currency='GBP' rate='0'/>")),
            day(&format!("{usd}<Cube currency='GBP' rate='-1'/>")),
            day(&format!("{usd}<Cube currency='GBP' rate='NaN'/>")),
            day(&format!("{usd}<Cube currency='GBP'/>")),
            day(&format!("{usd}{usd}")),
            answer(&format!("<Cube time='2026-02-30'>{usd}</Cube>")),
            answer(&format!(
                "<Cube time='2026-12-24'/><Cube time='2026-12-23'>{usd}</Cube>"
            )),
        ] {
            assert!(
                matches!(read(&wrong), Err(Refusal::NotUnderstood(_))),
                "{wrong}"
            );
        }
    }
}
