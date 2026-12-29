//! Two years of deals. Each day is one save, or a few, with everything that happened on it, so that
//! the history is in the order of its days.
use std::collections::BTreeMap;

use serde_json::{Value, json};
use snowblocks_cli::{Outcome, note};
use snowblocks_server::api::SaveRecord;

use super::{
    ADAM, CONTACTS, LARGE, Options, TOGETHER, at_work, chance, company_name, pick, record_id,
};
use crate::seed::Seed;
use crate::seed::deals::filled;
use crate::seed::past::Past;
use crate::seed::records::{change, edited, record, save};

pub(super) const DEALS: u64 = 25_000;
const OPEN: u64 = 5_000;
/// The first day of the workspace.
const DAYS: u64 = 730;

/// The stages in their order, and how many of the open deals are in the first, the second and so on.
const STAGES: [u64; 4] = [2_000, 1_400, 1_000, 600];
const WON: usize = 4;
const LOST: usize = 5;

const ABOUT: &[&str] = &[
    "first order",
    "team plan",
    "pilot",
    "second site",
    "yearly contract",
    "renewal",
    "more seats",
    "training",
    "new warehouse",
    "summer season",
    "night shift",
    "online shop",
];

/// What they are worth in euros is typed, so that nobody has to ask a bank.
const RATES: [(&str, &str); 2] = [("GBP", "1.15"), ("USD", "0.9")];

pub(super) struct Filled {
    pub(super) count: u64,
    pub(super) past: Past,
}

pub(super) async fn fill(
    seed: &Seed<'_>,
    mut past: Past,
    options: &Options,
    share: u64,
) -> Result<Filled, Outcome> {
    // Otherwise it would change companies whose numbers were measured before.
    settings(seed, json!({ "won_makes_customer": false })).await?;
    for (currency, rate) in RATES {
        let rate = json!({ "currency": currency, "from": "none", "to": rate });
        settings(seed, json!({ "currency": rate })).await?;
    }
    let (mut days, mut count) = (BTreeMap::<_, Vec<_>>::new(), 0);
    for at in (1..=DEALS).filter(|at| at.is_multiple_of(share)) {
        count += 1;
        for (ago, saved) in deal(at, options, share, &past)? {
            days.entry(ago).or_default().push(saved);
        }
    }
    for (done, (ago, mut all)) in days.into_iter().rev().enumerate() {
        while !all.is_empty() {
            let rest = all.split_off(all.len().min(TOGETHER));
            let mark = save(seed, ADAM, LARGE, std::mem::replace(&mut all, rest)).await?;
            past.was(mark, ago, "12:00")?;
        }
        if done % 200 == 199 {
            note(&format!("{} days of deals\n", done + 1));
        }
    }
    settings(seed, json!({ "won_makes_customer": true })).await?;
    Ok(Filled { count, past })
}

async fn settings(seed: &Seed<'_>, mut change: Value) -> Result<(), Outcome> {
    change["workspace"] = json!(seed.within(ADAM, LARGE).await?);
    seed.call("changeCrmSettings", Some(ADAM), &change).await
}

/// The stages that a deal went through, each with how many days ago it entered it. No two are on
/// the same day, so that each day can be one save.
fn stays(at: u64) -> Vec<(u64, usize)> {
    let mut stages = Vec::new();
    let mut ago;
    if at <= OPEN {
        let mut before = 0;
        let now = STAGES.iter().take_while(|most| {
            before += **most;
            before < at
        });
        let now = now.count();
        stages.extend(0..=now);
        ago = chance(at, 30) % 45;
        // Some were lost before, and somebody opened them again.
        if at.is_multiple_of(25) {
            stages.splice(..1, [0, LOST, 0]);
        }
    } else {
        ago = chance(at, 30) % (DAYS - 100);
        // One in three is won, and the others are lost somewhere on the way.
        if at.is_multiple_of(3) {
            stages.extend([0, 1, 2, 3, WON]);
        } else {
            stages.extend(0..=pick(&[0, 0, 1, 1, 2, 3], chance(at, 31)));
            stages.push(LOST);
        }
        if at.is_multiple_of(50) {
            stages.splice(..1, [0, LOST, 0]);
        }
    }
    let mut stays = Vec::new();
    for (stay, stage) in (32..).zip(stages.into_iter().rev()) {
        stays.push((ago, stage));
        ago += 1 + chance(at, stay) % 16;
    }
    stays.reverse();
    stays
}

/// What is saved of a deal, and how many days ago.
fn deal(
    at: u64,
    options: &Options,
    share: u64,
    past: &Past,
) -> Result<Vec<(i32, SaveRecord)>, Outcome> {
    let id = record_id("deal", at);
    let stays = stays(at);
    let mut before = None;
    let mut all = Vec::new();
    for (step, (ago, stage)) in stays.iter().enumerate() {
        let ago = i32::try_from(*ago).unwrap_or_default();
        let is_last = step + 1 == stays.len();
        let day = |ahead: u64| past.day(-i32::try_from(ahead).unwrap_or_default());
        let paused = is_last && *stage < WON && at % 20 == 7;
        let mut fields = filled(json!({
            "closed": (*stage >= WON).then(|| past.day(ago)).transpose()?,
            "lost_because": (*stage == LOST)
                .then(|| pick(&options.lost_because, chance(at, 40))),
            "lost_note": (*stage == LOST && at.is_multiple_of(4)).then_some("They said so on the phone."),
            "try_again_on": (*stage == LOST && at.is_multiple_of(7))
                .then(|| day(30 + chance(at, 41) % 200))
                .transpose()?,
            "paused_until": paused.then(|| day(1 + chance(at, 42) % 40)).transpose()?,
        }));
        let now = options.stage.get(*stage).cloned();
        let saved = if step == 0 {
            let (last, _) = stays.last().copied().unwrap_or_default();
            // Some of the open ones are late, and the others closed about when somebody thought.
            let (sooner, spread) = if at <= OPEN { (0, 120) } else { (20, 40) };
            let expected = i32::try_from(last + sooner).unwrap_or_default()
                - i32::try_from(chance(at, 43) % spread).unwrap_or_default();
            fields.insert("expected_close".to_owned(), past.day(expected)?.into());
            fields.insert("stage".to_owned(), now.clone().into());
            fields.extend(new(at, options, share));
            record("deal", Some(&id), &fields.into())
        } else {
            let others = fields.into_iter();
            let others = others.map(|(name, says)| change(&name, None, Some(says)));
            let moved = change("stage", before, now.clone());
            edited("deal", &id, std::iter::once(moved).chain(others).collect())
        };
        before = now;
        all.push((ago, saved));
    }
    Ok(all)
}

/// What a deal says from its first day.
fn new(at: u64, options: &Options, share: u64) -> serde_json::Map<String, Value> {
    let first = 1 + chance(at, 50) % (CONTACTS / share);
    let company = at_work(first, options.companies);
    let role = |what| (!at.is_multiple_of(3)).then(|| pick(&options.role, chance(at, what)));
    let mut contacts = vec![json!({ "id": record_id("contact", first), "role": role(51) })];
    let second = 1 + chance(at, 52) % (CONTACTS / share);
    if at.is_multiple_of(4) && second != first {
        contacts.push(json!({ "id": record_id("contact", second), "role": role(53) }));
    }
    let about = pick(ABOUT, chance(at, 54));
    let name = company.map_or_else(|| format!("Deal {at}"), company_name);
    let monthly = (!at.is_multiple_of(4)).then(|| (10 + chance(at, 55) % 190) * 10);
    let once = (at % 4 < 2).then(|| (1 + chance(at, 56) % 200) * 100);
    let currency = pick(
        &[
            "EUR", "EUR", "EUR", "EUR", "EUR", "EUR", "EUR", "GBP", "GBP", "USD",
        ],
        chance(at, 57),
    );
    let value = filled(json!({
        "once": once.map(|amount| amount.to_string()),
        "monthly": monthly.map(|amount| amount.to_string()),
        "months": monthly.map(|_| pick(&[1, 6, 12, 12, 12, 24, 36], chance(at, 58))),
        "currency": currency,
    }));
    filled(json!({
        "name": format!("{name}, {about}"),
        "company": company.map(|at| json!({ "id": record_id("company", at) })),
        "contacts": contacts,
        "type": pick(&options.r#type, chance(at, 59)),
        "source": at.is_multiple_of(2).then(|| pick(&options.source, chance(at, 60))),
        // Some have none yet.
        "value": (!at.is_multiple_of(20)).then_some(value),
    }))
}

#[cfg(test)]
mod tests {
    use super::{DAYS, DEALS, LOST, OPEN, STAGES, WON, stays};

    #[test]
    fn there_are_as_many_deals_in_each_stage_as_it_says() {
        let mut now = [0; 6];
        for at in 1..=DEALS {
            let stays = stays(at);
            now[stays.last().unwrap().1] += 1;
            assert!(stays.is_sorted_by(|one, next| one.0 > next.0), "{stays:?}");
            assert!(stays[0].0 < DAYS, "{stays:?}");
        }
        assert_eq!(now[..4], STAGES);
        assert_eq!(now[WON] + now[LOST], DEALS - OPEN);
    }
}
