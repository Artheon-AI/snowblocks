//! The deals of both companies, and who they are with. They are as old as a year of work, so they
//! are saved in the order in which they happened, and `past` then sets the days.
//!
//! `agency.json` and `bakery.json` say what there is. Days count back from today, and days that
//! lie ahead count from today as well, so a deal always looks the same.
mod entries;

use std::cmp::Reverse;
use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use snowblocks_cli::{Outcome, Problem};
use snowblocks_server::api::SaveRecord;

use super::Seed;
use super::agents::Agent;
use super::choices::Choices;
use super::past::{Own, Past};
use super::people::{ADAM, OATFIELD, TIDEWELL, find};
use super::records::{change, edited, id, record, save};
use crate::doctor::AFRESH;

/// What one of another currency is worth in euros, so that nobody has to ask a bank: how many days
/// ago somebody typed it, what was there before, and what since.
const RATES: [(i32, &str, &str, &str); 3] = [
    (400, "GBP", "none", "1.17"),
    (400, "USD", "none", "0.9"),
    // After the ferry crews were won, who keep the one from before.
    (77, "GBP", "1.17", "1.15"),
];

/// What a company has in its CRM.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Book {
    companies: Vec<Company>,
    deals: Vec<Deal>,
    tasks: Vec<entries::Task>,
    notes: Vec<entries::Note>,
    files: Vec<entries::File>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Company {
    name: String,
    website: String,
    description: Option<String>,
    location: Option<String>,
    employees: Option<u32>,
    industry: Option<String>,
    /// What it is from the start. One that something is sold to later becomes a customer then.
    status: String,
    source: Option<String>,
    owner: String,
    /// How many days ago it was added.
    days: i32,
    people: Vec<Person>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Person {
    first_name: String,
    last_name: String,
    job_title: Option<String>,
    emails: Vec<String>,
    /// Another company that they work for, which was added before.
    also: Option<Job>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Job {
    company: String,
    job_title: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Deal {
    name: String,
    company: Option<String>,
    contacts: Vec<Contact>,
    /// Who has it. They also did everything that happened to it.
    owner: String,
    r#type: String,
    source: String,
    value: Option<Worth>,
    /// The first one adds it.
    moves: Vec<Move>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Contact {
    name: String,
    role: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Worth {
    once: Option<u32>,
    monthly: Option<u32>,
    months: Option<u32>,
    currency: String,
}

/// A deal enters a stage, with what somebody said about it then.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Move {
    to: String,
    /// How many days ago, and at what time.
    days: i32,
    at: String,
    /// In how many days, or how many days ago if it is negative.
    expected_close: Option<i32>,
    paused_until: Option<i32>,
    lost_because: Option<String>,
    lost_note: Option<String>,
    try_again_on: Option<i32>,
}

/// Something that one person did at once.
struct Event {
    days: i32,
    at: String,
    person: &'static str,
    does: Does,
}

enum Does {
    Save(Vec<SaveRecord>),
    Research(Value),
    Upload(String, Vec<Value>, bool),
    Rate(&'static str, &'static str, &'static str),
}

pub(super) async fn fill(seed: &Seed<'_>, agent: &Agent) -> Result<(), Outcome> {
    let instance = seed.actor(ADAM).await?.instance_id;
    let Some(mut own) = Own::open(&seed.ours.checkout, &instance).await? else {
        let message = "This instance does not use the disposable database of this checkout.";
        let problem = Problem::new("other_checkout", message, AFRESH);
        return Err(Outcome::Unknown(problem));
    };
    let rates = RATES.map(|(days, currency, from, to)| Event {
        days,
        at: "08:00".to_owned(),
        person: ADAM,
        does: Does::Rate(currency, from, to),
    });
    let agency = include_str!("agency.json");
    happen(
        seed,
        agent,
        &mut own,
        (ADAM, TIDEWELL),
        agency,
        rates.into(),
    )
    .await?;
    let bakery = include_str!("bakery.json");
    happen(
        seed,
        agent,
        &mut own,
        ("oscar", OATFIELD),
        bakery,
        Vec::new(),
    )
    .await
}

/// Do what a book says, and what else happened, one after the other.
async fn happen(
    seed: &Seed<'_>,
    agent: &Agent,
    own: &mut Own,
    (person, workspace): (&'static str, &'static str),
    book: &str,
    mut events: Vec<Event>,
) -> Result<(), Outcome> {
    let book: Book = serde_json::from_str(book).map_err(|error| wrong(&error.to_string()))?;
    let place = seed.places.get(&(person, workspace));
    let mut past = Past::of(place.ok_or_else(|| wrong("The workspace is missing."))?)?;
    let mut owners = BTreeMap::new();
    for (name, at) in seed.places.keys() {
        if *at == workspace {
            owners.insert(*name, seed.actor(name).await?.account_id);
        }
    }
    let mut writer = Writer {
        choices: Choices::read(seed, person, workspace).await?,
        owners,
        ids: BTreeMap::new(),
    };
    for company in &book.companies {
        writer.remember(&company.name, "company", company.days)?;
    }
    for company in &book.companies {
        events.push(writer.company(company)?);
    }
    for deal in &book.deals {
        events.extend(writer.deal(deal, &past)?);
    }
    writer.entries(&book, &past, &mut events)?;
    events
        .sort_by(|one, other| (Reverse(one.days), &one.at).cmp(&(Reverse(other.days), &other.at)));
    for Event {
        days,
        at,
        person,
        does,
    } in events
    {
        let mark = match does {
            Does::Save(records) => save(seed, person, workspace, records).await?,
            Does::Research(mut note) => {
                note["workspace"] = workspace.into();
                agent.call("record_add", note).await?
            }
            Does::Upload(name, about, assisted) => {
                super::files::upload(seed, person, workspace, &name, about, assisted).await?
            }
            Does::Rate(currency, from, to) => {
                let change = json!({
                    "workspace": seed.within(person, workspace).await?,
                    "currency": { "currency": currency, "from": from, "to": to },
                });
                let changed = seed.call::<()>("changeCrmSettings", Some(person), &change);
                changed.await?;
                continue;
            }
        };
        past.was(mark, days, &at)?;
    }
    past.settle(Some(own)).await
}

/// Turns what a book says into what the API takes.
struct Writer {
    choices: Choices,
    /// The accounts of those who work there.
    owners: BTreeMap<&'static str, String>,
    /// The records that another record can name in this workspace.
    ids: BTreeMap<String, Target>,
}

struct Target {
    kind: &'static str,
    id: String,
    days: i32,
}

impl Writer {
    /// A company comes with the people who work there.
    fn company(&mut self, company: &Company) -> Result<Event, Outcome> {
        let its_id = self.known(&company.name)?.clone();
        let source = self.choice("company", "source", company.source.as_deref())?;
        let owner = self.owners.get(&*company.owner).cloned();
        let mut records = vec![record(
            "company",
            Some(&its_id),
            &said(json!({
                "name": company.name, "website": company.website,
                "description": company.description, "location": company.location,
                "employees": company.employees, "source": source, "owner": owner,
                "industry": self.choice("company", "industry", company.industry.as_deref())?,
                "status": self.choice("company", "status", Some(&company.status))?,
            })),
        )];
        for person in &company.people {
            let mut jobs = vec![said(json!({ "id": its_id, "job_title": person.job_title }))];
            if let Some(also) = &person.also {
                let there = self.known(&also.company)?;
                jobs.push(json!({ "id": there, "job_title": also.job_title }));
            }
            let fields = said(json!({
                "first_name": person.first_name, "last_name": person.last_name,
                "emails": person.emails, "companies": jobs, "location": company.location,
                "source": source, "owner": owner,
            }));
            let name = format!("{} {}", person.first_name, person.last_name);
            let new = self.remember(&name, "contact", company.days)?;
            records.push(record("contact", Some(&new), &fields));
        }
        Ok(Event {
            days: company.days,
            at: "08:39".to_owned(),
            person: who(&company.owner)?,
            does: Does::Save(records),
        })
    }

    /// Everything that happened to a deal, each time that it entered a stage.
    fn deal(&mut self, deal: &Deal, past: &Past) -> Result<Vec<Event>, Outcome> {
        let first = deal
            .moves
            .first()
            .ok_or_else(|| wrong("A deal needs a stage."))?;
        let its_id = self.remember(&deal.name, "deal", first.days)?;
        let person = who(&deal.owner)?;
        let mut events = Vec::new();
        let mut before = None;
        for step in &deal.moves {
            let stage = self.choice("deal", "stage", Some(&step.to))?;
            let mut fields = self.said_then(step, past)?;
            let saved = if let Some(before) = before.replace(stage.clone()) {
                let others = fields
                    .into_iter()
                    .map(|(name, says)| change(&name, None, Some(says)));
                let moved = change("stage", before, stage);
                edited(
                    "deal",
                    &its_id,
                    std::iter::once(moved).chain(others).collect(),
                )
            } else {
                fields.extend(self.new_deal(deal)?);
                fields.insert("stage".to_owned(), stage.into());
                record("deal", Some(&its_id), &fields.into())
            };
            events.push(Event {
                days: step.days,
                at: step.at.clone(),
                person,
                does: Does::Save(vec![saved]),
            });
        }
        Ok(events)
    }

    fn new_deal(&self, deal: &Deal) -> Result<Map<String, Value>, Outcome> {
        let mut contacts = Vec::new();
        for contact in &deal.contacts {
            let role = self.choice("deal", "contacts.role", contact.role.as_deref())?;
            contacts.push(said(
                json!({ "id": self.known(&contact.name)?, "role": role }),
            ));
        }
        let company = deal.company.as_ref().map(|name| self.known(name));
        let company = company.transpose()?.map(|id| json!({ "id": id }));
        // An amount is an exact text.
        let amount = |amount: Option<u32>| amount.map(|amount| amount.to_string());
        let value = deal.value.as_ref().map(|value| {
            said(json!({
                "once": amount(value.once), "monthly": amount(value.monthly),
                "months": value.months, "currency": value.currency,
            }))
        });
        Ok(filled(json!({
            "name": deal.name, "company": company, "contacts": contacts, "value": value,
            "owner": self.owners.get(&*deal.owner),
            "type": self.choice("deal", "type", Some(&deal.r#type))?,
            "source": self.choice("deal", "source", Some(&deal.source))?,
        })))
    }

    /// What somebody said when a deal entered a stage. One that ended has the day of that.
    fn said_then(&self, step: &Move, past: &Past) -> Result<Map<String, Value>, Outcome> {
        let ahead = |days: Option<i32>| days.map(|days| past.day(-days)).transpose();
        let ended = ["Won", "Lost"].contains(&&*step.to);
        Ok(filled(json!({
            "expected_close": ahead(step.expected_close)?,
            "paused_until": ahead(step.paused_until)?,
            "closed": ended.then(|| past.day(step.days)).transpose()?,
            "lost_because": self.choice("deal", "lost_because", step.lost_because.as_deref())?,
            "lost_note": step.lost_note,
            "try_again_on": ahead(step.try_again_on)?,
        })))
    }

    fn remember(&mut self, name: &str, kind: &'static str, days: i32) -> Result<String, Outcome> {
        let id = id()?;
        self.ids.insert(
            name.to_owned(),
            Target {
                kind,
                id: id.clone(),
                days,
            },
        );
        Ok(id)
    }

    fn known(&self, name: &str) -> Result<&String, Outcome> {
        Ok(&self.target(name)?.id)
    }

    fn target(&self, name: &str) -> Result<&Target, Outcome> {
        let id = self.ids.get(name);
        id.ok_or_else(|| wrong(&format!("Nobody there is called {name}.")))
    }

    fn choice(
        &self,
        kind: &str,
        field: &str,
        name: Option<&str>,
    ) -> Result<Option<Value>, Outcome> {
        name.map(|name| self.choices.id(kind, field, name))
            .transpose()
    }
}

fn who(name: &str) -> Result<&'static str, Outcome> {
    let person = find(name).map(|person| person.name);
    person.ok_or_else(|| wrong(&format!("The seed knows nobody called {name}.")))
}

/// Leave out what is empty.
pub(super) fn filled(all: Value) -> Map<String, Value> {
    let Value::Object(mut all) = all else {
        return Map::new();
    };
    all.retain(|_, value| !value.is_null());
    all
}

fn said(all: Value) -> Value {
    filled(all).into()
}

pub(super) fn wrong(message: &str) -> Outcome {
    let problem = Problem::new("seed_unfinished", message.to_owned(), "Correct the seed.");
    Outcome::Unknown(problem)
}

#[cfg(test)]
mod tests {
    use jiff::ToSpan;
    use jiff::civil::date;

    use super::Book;

    /// Whoever looks at last month sees something, also on the first of March.
    #[test]
    fn deals_were_won_and_lost_last_month_on_any_day() {
        let book: Book = serde_json::from_str(include_str!("agency.json")).unwrap();
        let ends = |stage: &str| -> Vec<i32> {
            let last = book.deals.iter().filter_map(|deal| deal.moves.last());
            last.filter(|last| last.to == stage)
                .map(|last| last.days)
                .collect()
        };
        let (won, lost) = (ends("Won"), ends("Lost"));
        let days = date(2027, 1, 1).series(1.day());
        for today in days.take(4 * 366) {
            let month = today.first_of_month() - 1.month();
            for ends in [&won, &lost] {
                let mut ends = ends.iter().map(|ago| today - ago.days());
                assert!(
                    ends.any(|end| end.first_of_month() == month),
                    "Nothing ended in the month before {today}"
                );
            }
        }
    }
}
