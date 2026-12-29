//! A workspace as large as we promise to be fast in. Everything in it follows from its number, so
//! that it is the same every time, and all of it goes through the API like an import.
mod deals;

use std::cell::RefCell;

use clap::{Arg, ArgMatches, Command, value_parser};
use serde_json::{Map, Value, json};
use snowblocks_cli::{App, Outcome, Problem, note, once};
use snowblocks_server::api::{CreateWorkspace, SaveRecord, Workspace};
use tokio::time::{Duration, sleep};

use super::choices::Choices;
use super::deals::filled;
use super::past::{Own, Past};
use super::people::ADAM;
use super::{Seed, records};
use crate::ours::Ours;

pub(crate) const NAME: &str = "fill";
const LARGE: &str = "Large";
const COMPANIES: u64 = 20_000;
const CONTACTS: u64 = 100_000;
/// The most that one save takes.
const TOGETHER: usize = 500;
/// Between two times that PostgreSQL counts.
const PAUSE: Duration = Duration::from_secs(2);

const FIRST: &[&str] = &[
    "Nora",
    "Jiří",
    "Félix",
    "Zoë",
    "Łukasz",
    "María José",
    "Oscar",
    "Petr",
    "Jana",
    "Kateřina",
    "Ondřej",
    "Šimon",
    "Anna",
    "Eva",
    "Tomáš",
    "Marek",
    "Lucie",
    "Adam",
    "Mia",
    "Olivier",
    "Søren",
    "Ingrid",
    "Björn",
    "Chloé",
    "Hugo",
    "Emma",
    "Liam",
    "Noah",
    "Ava",
    "Sofia",
    "Lars",
    "Freya",
    "Matteo",
    "Giulia",
    "Pedro",
    "Inês",
    "Aoife",
    "Yuki",
    "Wei",
    "Priya",
    "Omar",
    "Olga",
];
const LAST: &[&str] = &[
    "Čapek",
    "Dvořák",
    "Lind",
    "Berg",
    "Holm",
    "Moreau",
    "Żak",
    "Núñez",
    "Novák",
    "Svoboda",
    "Černý",
    "Procházka",
    "Kučera",
    "Veselý",
    "Horák",
    "Němec",
    "Růžička",
    "Beneš",
    "Fiala",
    "Sedláček",
    "Doležal",
    "Kolář",
    "Krejčí",
    "Vaněk",
    "Kříž",
    "Smith",
    "Jones",
    "Taylor",
    "Brown",
    "Wilson",
    "Evans",
    "Walker",
    "Wright",
    "Hughes",
    "Müller",
    "Schmidt",
    "Schneider",
    "Fischer",
    "Weber",
    "Becker",
    "Hoffmann",
    "Koch",
    "Rossi",
    "Russo",
    "Ferrari",
    "Bianchi",
    "García",
    "Martínez",
    "López",
    "Sánchez",
    "Silva",
    "Santos",
    "Pereira",
    "Andersen",
    "Hansen",
    "Nielsen",
    "Johansson",
    "Karlsson",
    "Eriksson",
    "Kowalski",
    "Nowak",
    "Wiśniewski",
    "Tanaka",
    "Suzuki",
    "Chen",
    "Wang",
    "Patel",
    "Singh",
    "Khan",
    "Ivanov",
];
const BEFORE: &[&str] = &[
    "North", "Oat", "Tide", "Bright", "Silver", "River", "Stone", "Green", "Blue", "Iron", "Cloud",
    "Field", "Harbor", "Summit", "Pine", "Cedar", "Amber", "Copper", "Lumen", "Orbit", "Delta",
    "Comet", "Forge", "Grain", "Hazel", "Ivory", "Laurel", "Maple", "Opal", "Raven",
];
const AFTER: &[&str] = &[
    "wind", "well", "field", "bakery", "works", "craft", "port", "bridge", "mill", "house", "gate",
    "lake", "ridge", "way", "point", "yard", "print", "soft", "lab", "press",
];
const LEGAL: &[&str] = &[
    "Studio", "Group", "s.r.o.", "GmbH", "Ltd", "Inc", "Partners", "Systems", "Foods", "a.s.",
];
const PLACES: &[&str] = &[
    "Praha",
    "Brno",
    "Ostrava",
    "Malmö",
    "København",
    "Wien",
    "Berlin",
    "München",
    "Paris",
    "Lyon",
    "Sevilla",
    "Madrid",
    "Porto",
    "London",
    "Leeds",
    "Dublin",
    "Oslo",
    "Bergen",
    "Warszawa",
    "Kraków",
    "Milano",
    "Roma",
    "Zürich",
    "Plzeň",
    "Göteborg",
    "Århus",
];
const TITLES: &[&str] = &[
    "Owner",
    "Adviser",
    "Head of Sales",
    "Sales Manager",
    "Accountant",
    "Engineer",
    "Designer",
    "Buyer",
    "Office Manager",
    "Consultant",
    "Product Manager",
    "Ředitel",
    "Jednatel",
    "Nákupčí",
    "Assistant",
    "Partner",
];

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about(
            "Adds a workspace with 20,000 companies, 100,000 contacts and 25,000 deals of two \
             years, the same every time.",
        )
        .after_help(
            "It belongs to Adam, is called Large and takes a minute or two. To get rid of it, \
             delete the workspace. In an instance that does not use the database of this checkout \
             every deal is from today, and the answer has \"dated\": false.",
        )
        .arg(
            Arg::new("one-in")
                .long("one-in")
                .value_name("NUMBER")
                .value_parser(value_parser!(u64).range(1..=1000))
                .default_value("1")
                .help("Add only one in so many of them"),
        )
}

pub(crate) async fn run(
    app: &App<'_>,
    ours: &Ours,
    typed: &ArgMatches,
) -> Result<Outcome, Problem> {
    // Only somebody who has the session of Adam gets here, which is that of the seed or one that
    // was signed in from this checkout.
    let mut seed = Seed::new(app, ours, String::new());
    let share = typed.get_one::<u64>("one-in").copied().unwrap_or(1);
    Ok(match fill(&mut seed, share).await {
        Ok(answer) => Outcome::Done(answer),
        Err(outcome) => outcome,
    })
}

async fn fill(seed: &mut Seed<'_>, share: u64) -> Result<Value, Outcome> {
    let actor = seed.actor(ADAM).await?;
    let instance = actor.instance_id.clone();
    let asked = json!({ "actor": actor });
    let there: Value = seed.call("listWorkspaces", Some(ADAM), &asked).await?;
    if there.to_string().contains(&format!("\"name\":\"{LARGE}\"")) {
        return Err(Outcome::NotRun(Problem::new(
            "there_already",
            format!("There is a workspace called {LARGE} already. Nothing was changed."),
            "Use it, or delete it first if it was not finished.",
        )));
    }
    let create = CreateWorkspace {
        actor,
        creation_id: once().map_err(Outcome::NotRun)?,
        name: LARGE.to_owned(),
        first_setup: false,
        time_zone: Some("Europe/Prague".to_owned()),
    };
    let place: Workspace = seed.call("createWorkspace", Some(ADAM), &create).await?;
    let id = place.id.clone();
    let (mut before, mut past) = (Past::of(&place)?, Past::of(&place)?);
    seed.places.insert((ADAM, LARGE), place);
    let options = Options::of(&Choices::read(seed, ADAM, LARGE).await?, COMPANIES / share);
    let started = std::time::Instant::now();
    let open = || Own::open(&seed.ours.checkout, &instance);
    let (mut own, mut other) = (open().await?, open().await?);
    let filling = async {
        let companies = (1..=options.companies).map(|at| ("company", at, company(at, &options)));
        let contacts = (1..=CONTACTS / share).map(|at| ("contact", at, contact(at, &options)));
        // Everybody was there before the first deal.
        save_each(seed, companies, &mut before, deals::DAYS + 1).await?;
        save_each(seed, contacts, &mut before, deals::DAYS).await?;
        note("Everybody is there. Now come the deals.\n");
        // They get their days while the deals come, because that takes a while.
        let deals = deals::fill(seed, &mut past, &options, share);
        let (count, ()) = tokio::try_join!(deals, before.settle(own.as_mut()))?;
        past.settle(own.as_mut()).await?;
        Ok::<_, Outcome>(count)
    };
    let count = tokio::select! {
        count = filling => count?,
        problem = keep_counting(other.as_mut()) => return Err(problem),
    };
    if let Some(own) = &mut other {
        own.count_again().await?;
    }
    Ok(json!({
        "changed": true, "workspace_id": id, "companies": options.companies,
        "contacts": CONTACTS / share, "deals": count, "dated": other.is_some(),
        "seconds": started.elapsed().as_secs(),
    }))
}

/// Has PostgreSQL count while everything comes, and ends only with a problem. The server does it as
/// well, but not as often as a table grows here, and until then PostgreSQL reads all of a table
/// that it takes for a small one.
async fn keep_counting(mut own: Option<&mut Own>) -> Outcome {
    loop {
        sleep(PAUSE).await;
        if let Some(own) = &mut own
            && let Err(problem) = own.count_again().await
        {
            return problem;
        }
    }
}

/// Save records of one kind, all of them from one day.
async fn save_each(
    seed: &Seed<'_>,
    all: impl Iterator<Item = (&str, u64, Map<String, Value>)>,
    past: &mut Past,
    ago: i32,
) -> Result<(), Outcome> {
    let mut all = all.map(|(kind, at, fields)| {
        records::record(kind, Some(&record_id(kind, at)), &fields.into())
    });
    let parts = std::iter::from_fn(|| Some(all.by_ref().take(TOGETHER).collect()));
    save(seed, parts, past, ago).await
}

/// Two saves at a time, which is as many as the server lets write in one workspace. So no part can
/// need something of another one. The first that is empty is the end.
async fn save(
    seed: &Seed<'_>,
    parts: impl Iterator<Item = Vec<SaveRecord>>,
    past: &mut Past,
    ago: i32,
) -> Result<(), Outcome> {
    let parts = RefCell::new(parts);
    let some = async || {
        let mut marks = Vec::new();
        loop {
            let next = parts.borrow_mut().next();
            match next {
                Some(next) if !next.is_empty() => {
                    marks.push(records::save(seed, ADAM, LARGE, next).await?);
                }
                _ => return Ok::<_, Outcome>(marks),
            }
        }
    };
    let (one, other) = tokio::try_join!(some(), some())?;
    for mark in one.into_iter().chain(other) {
        past.was(mark, ago, "12:00")?;
    }
    Ok(())
}

/// The IDs of the options that every new workspace has, and how many companies this one has.
struct Options {
    companies: u64,
    company_status: Vec<Value>,
    contact_status: Vec<Value>,
    industry: Vec<Value>,
    source: Vec<Value>,
    stage: Vec<Value>,
    r#type: Vec<Value>,
    lost_because: Vec<Value>,
    role: Vec<Value>,
}

impl Options {
    fn of(choices: &Choices, companies: u64) -> Self {
        Self {
            companies,
            company_status: choices.all("company", "status"),
            contact_status: choices.all("contact", "status"),
            industry: choices.all("company", "industry"),
            source: choices.all("contact", "source"),
            stage: choices.all("deal", "stage"),
            r#type: choices.all("deal", "type"),
            lost_because: choices.all("deal", "lost_because"),
            role: choices.all("deal", "contacts.role"),
        }
    }
}

/// A number that looks like chance and is always the same. `for_what` keeps two of a record apart.
const fn chance(at: u64, for_what: u64) -> u64 {
    let mut mixed = (at << 8 | for_what).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    mixed ^ (mixed >> 31)
}

fn pick<T: Clone>(from: &[T], chance: u64) -> T {
    let most = u64::try_from(from.len()).unwrap_or(1);
    from[usize::try_from(chance % most).unwrap_or_default()].clone()
}

/// Spread like the ones that the app makes, which the order of the tables notices.
fn record_id(kind: &str, at: u64) -> String {
    let which = match kind {
        "company" => 100,
        "contact" => 102,
        _ => 104,
    };
    let (one, two) = (chance(at, which), chance(at, which + 1));
    format!(
        "{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}",
        one >> 32,
        one >> 16 & 0xFFFF,
        one & 0xFFF,
        two >> 48 & 0xFFF,
        two & 0xFFFF_FFFF_FFFF
    )
}

fn domain(at: u64) -> String {
    let (before, after) = (pick(BEFORE, chance(at, 1)), pick(AFTER, chance(at, 2)));
    format!("{}{after}{at}.example", before.to_lowercase())
}

fn company_name(at: u64) -> String {
    let (before, after) = (pick(BEFORE, chance(at, 1)), pick(AFTER, chance(at, 2)));
    format!(
        "{before}{after} {} {}",
        at % 1000,
        pick(LEGAL, chance(at, 3))
    )
}

fn company(at: u64, options: &Options) -> Map<String, Value> {
    let after = pick(AFTER, chance(at, 2));
    // Most are prospects, and few are anything else.
    let status = [0, 0, 0, 0, 0, 0, 1, 1, 2, 3][usize::try_from(at % 10).unwrap_or_default()];
    filled(json!({
        "name": company_name(at),
        "website": (!at.is_multiple_of(10)).then(|| format!("https://www.{}", domain(at))),
        "status": options.company_status.get(status),
        "industry": pick(&options.industry, chance(at, 4)),
        "source": at.is_multiple_of(2).then(|| pick(&options.source, chance(at, 5))),
        "description": at.is_multiple_of(2).then(|| format!("{after} for whoever needs one. ").repeat(6)),
        "location": pick(PLACES, chance(at, 6)),
        "employees": (!at.is_multiple_of(3)).then(|| chance(at, 7) % 500),
        "phones": at.is_multiple_of(3).then(|| [format!("+4202{:08}", 10_000_000 + at)]),
    }))
}

/// The company of a contact. One in eight belongs to nobody, and a few have many of the others.
fn at_work(at: u64, companies: u64) -> Option<u64> {
    let share = chance(at, 8) % companies;
    (!at.is_multiple_of(8)).then(|| 1 + share * share / companies)
}

fn contact(at: u64, options: &Options) -> Map<String, Value> {
    let at_work = at_work(at, options.companies);
    let named = !at.is_multiple_of(50);
    let first = pick(FIRST, chance(at, 9));
    let post = match at_work {
        Some(company) if company % 10 > 0 => domain(company),
        _ => "mail.example".to_owned(),
    };
    let address = format!("p{at}.{}@{post}", pick(AFTER, chance(at, 10)));
    let emails = match at % 10 {
        0 if named => None,
        1 | 2 => Some(vec![address, format!("p{at}@home.example")]),
        _ => Some(vec![address]),
    };
    let title = (!at.is_multiple_of(5)).then(|| pick(TITLES, chance(at, 11)));
    let companies =
        at_work.map(|company| json!({ "id": record_id("company", company), "job_title": title }));
    filled(json!({
        "first_name": named.then_some(first),
        "last_name": named.then(|| pick(LAST, chance(at, 12))),
        "emails": emails,
        "phones": (at % 5 < 3).then(|| [format!("+420{}", 601_000_000 + chance(at, 13) % 9_000_000)]),
        "companies": companies.into_iter().collect::<Vec<_>>(),
        "linkedin": at.is_multiple_of(3).then(|| format!("linkedin.com/in/p{at}")),
        "status": pick(&options.contact_status, chance(at, 14)),
        "source": at.is_multiple_of(2).then(|| pick(&options.source, chance(at, 15))),
        "location": (!at.is_multiple_of(3)).then(|| pick(PLACES, chance(at, 16))),
    }))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::deals::DEALS;
    use super::{COMPANIES, CONTACTS, Options, company, contact, record_id};

    /// With options that say which one they are.
    pub(super) fn options() -> Options {
        let of = |name: &str| (0..8).map(|at| format!("{name} {at}").into()).collect();
        Options {
            companies: COMPANIES,
            company_status: of("status"),
            contact_status: of("status"),
            industry: of("industry"),
            source: of("source"),
            stage: of("stage"),
            r#type: of("type"),
            lost_because: of("because"),
            role: of("role"),
        }
    }

    /// What was measured in it can be compared only while these stay the same.
    #[test]
    fn a_record_is_the_same_each_time() {
        let options = options();
        assert_eq!(
            json!([record_id("company", 7), company(7, &options)]),
            json!(["efc19844-8ce3-40a9-8654-6368ea45c2d4", {
                "name": "Laurelpress 7 Studio", "website": "https://www.laurelpress7.example",
                "status": "status 1", "industry": "industry 7", "location": "Ostrava",
                "employees": 133,
            }])
        );
        assert_eq!(
            json!([record_id("contact", 4_711), contact(4_711, &options)]),
            json!(["a5668f6c-621a-4487-8512-22fd13cc11a0", {
                "first_name": "María José", "last_name": "Smith",
                "emails": ["p4711.print@copperhouse5678.example", "p4711@home.example"],
                "phones": ["+420602259415"], "status": "status 0", "location": "Lyon",
                "companies": [{ "id": "78b0a8e6-f57f-4580-8eae-011d10c4d42d", "job_title": "Adviser" }],
            }])
        );
    }

    #[test]
    fn every_record_has_an_id_of_its_own() {
        let companies = (1..=COMPANIES).map(|at| record_id("company", at));
        let contacts = (1..=CONTACTS).map(|at| record_id("contact", at));
        let deals = (1..=DEALS).map(|at| record_id("deal", at));
        let all: HashSet<_> = companies.chain(contacts).chain(deals).collect();
        assert_eq!(all.len(), 145_000);
        assert_eq!(record_id("contact", 1).len(), 36);
    }
}
